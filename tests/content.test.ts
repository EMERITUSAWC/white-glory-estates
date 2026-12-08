import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, sitePagePublications, sitePageVersions, sitePages } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { ContentError, ensurePages, hasPlaceholder, livePages, pageEditor, pageOverview, publishVersion, publishedPage, saveVersion, unpublishPage } from "@/lib/content/service";
import { PAGE_SLUGS } from "@/lib/content/constants";
import { STARTERS } from "@/lib/content/templates";
import { parseBody, parseInline, safeHref } from "@/lib/content/markdown";
import { makeEmployee } from "./helpers";

async function refused(p: PromiseLike<unknown>, re: RegExp) {
  let msg = "";
  try { await p; } catch (e) { const x = e as { message?: string; cause?: { message?: string } }; msg = `${x.message ?? ""} ${x.cause?.message ?? ""}`; }
  expect(msg).toMatch(re);
}

let admin: { userId: string }, gm: { userId: string }, marketing: { userId: string }, sales: { userId: string };
const GOOD = "We list homes across Ghana. Our own team checks every property before it appears.";

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  gm = { userId: (await makeEmployee("general_management")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
  await ensurePages(db);
});

describe("starter pages", () => {
  it("creates the four pages once, each with version 1, and never goes live by itself", async () => {
    await ensurePages(db);
    await ensurePages(db);
    const pages = await db.select().from(sitePages);
    expect(pages.map((p) => p.slug).sort()).toEqual([...PAGE_SLUGS].sort());
    for (const slug of PAGE_SLUGS) {
      expect(await publishedPage(db, slug)).toBeNull();
      const { versions } = await pageEditor(db, slug);
      expect(versions).toHaveLength(1);
    }
    expect(await livePages(db)).toEqual([]);
  });
  it("starter text has unfinished markers, so it cannot be published as it stands", async () => {
    for (const slug of PAGE_SLUGS) expect(hasPlaceholder(STARTERS[slug].body)).toBe(true);
    await refused(publishVersion(db, admin, "about", 1), /still has \d+ part/);
    await refused(publishVersion(db, admin, "privacy", 1, "Counsel & Co"), /still has \d+ part/);
  });
  it("overview reports parts still to fill in", async () => {
    const rows = await pageOverview(db);
    expect(rows.find((r) => r.slug === "about")!.placeholders).toBeGreaterThan(0);
  });
});

describe("saving versions", () => {
  it("each save is a new numbered version and does not change what visitors see", async () => {
    const v2 = await saveVersion(db, marketing, "about", { title: "About us", description: "Who we are", body: GOOD, changeNote: "Plain text" });
    expect(v2.versionNo).toBe(2);
    expect(await publishedPage(db, "about")).toBeNull();
    const v3 = await saveVersion(db, marketing, "about", { title: "About us", description: "Who we are", body: GOOD + " We are based in Accra.", changeNote: "" });
    expect(v3.versionNo).toBe(3);
  });
  it("refuses a save with nothing changed, an empty body and a missing title", async () => {
    await refused(saveVersion(db, marketing, "about", { title: "About us", description: "Who we are", body: GOOD + " We are based in Accra." }), /Nothing has changed/);
    await refused(saveVersion(db, marketing, "about", { title: "About us", body: "short" }), /Write the page text/);
    await refused(saveVersion(db, marketing, "about", { title: "", body: GOOD }), /title/);
  });
  it("refuses a page that is not one of the four, and roles without content.manage", async () => {
    await refused(saveVersion(db, marketing, "admin", { title: "Admin page", body: GOOD }), /no such page/);
    await expect(saveVersion(db, sales, "about", { title: "About us", body: GOOD + " Sales edit." })).rejects.toBeInstanceOf(PermissionDenied);
  });
  it("two saves at once get different version numbers", async () => {
    const [a, b] = await Promise.all([
      saveVersion(db, admin, "contact", { title: "Contact us", body: GOOD + " Version A, no marker." }),
      saveVersion(db, admin, "contact", { title: "Contact us", body: GOOD + " Version B, no marker." }),
    ]);
    expect(new Set([a.versionNo, b.versionNo]).size).toBe(2);
  });
  it("writes an audit entry for a save", async () => {
    const rows = await db.select().from(auditLog).where(eq(auditLog.action, "content.version_saved"));
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe("publishing", () => {
  it("an info page goes live, shows the live version and appears in the live list", async () => {
    await publishVersion(db, marketing, "about", 3);
    const p = await publishedPage(db, "about");
    expect(p?.versionNo).toBe(3);
    expect(p?.body).toContain("Accra");
    expect((await livePages(db)).map((x) => x.slug)).toContain("about");
    await refused(publishVersion(db, marketing, "about", 3), /already live/);
  });
  it("saving a newer version does not change the live page, and an old version can be put back", async () => {
    await saveVersion(db, marketing, "about", { title: "About us", description: "Who we are", body: GOOD + " A fourth draft." });
    expect((await publishedPage(db, "about"))?.versionNo).toBe(3);
    await publishVersion(db, marketing, "about", 2);
    expect((await publishedPage(db, "about"))?.versionNo).toBe(2);
  });
  it("refuses a version that does not exist", async () => {
    await refused(publishVersion(db, marketing, "about", 99), /does not exist/);
  });
  it("a legal page needs legal.publish and a named reviewer", async () => {
    await saveVersion(db, marketing, "terms", { title: "Terms of use", description: "", body: GOOD + " These terms are final, no marker." });
    const { versions } = await pageEditor(db, "terms");
    const n = versions[0].versionNo;
    await expect(publishVersion(db, marketing, "terms", n, "Counsel & Co")).rejects.toBeInstanceOf(PermissionDenied);
    await refused(publishVersion(db, gm, "terms", n), /name of the lawyer/);
    await refused(publishVersion(db, gm, "terms", n, "  "), /name of the lawyer/);
    await publishVersion(db, gm, "terms", n, "Counsel & Co, Accra");
    const [pub] = await db.select().from(sitePagePublications).where(eq(sitePagePublications.action, "publish")).orderBy(sitePagePublications.createdAt);
    expect(pub).toBeTruthy();
    expect((await pageEditor(db, "terms")).history[0].reviewedBy).toBe("Counsel & Co, Accra");
    await expect(unpublishPage(db, marketing, "terms")).rejects.toBeInstanceOf(PermissionDenied);
  });
  it("a page can be taken down and visitors then see nothing", async () => {
    await unpublishPage(db, gm, "terms");
    expect(await publishedPage(db, "terms")).toBeNull();
    await refused(unpublishPage(db, gm, "terms"), /not live/);
    expect((await livePages(db)).map((x) => x.slug)).not.toContain("terms");
  });
  it("publish and take-down are audited", async () => {
    const a = await db.select().from(auditLog).where(eq(auditLog.action, "content.published"));
    const b = await db.select().from(auditLog).where(eq(auditLog.action, "content.unpublished"));
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
  });
});

describe("permanence", () => {
  it("pages, versions and publication history cannot be edited or deleted", async () => {
    const [v] = await db.select().from(sitePageVersions);
    await refused(db.update(sitePageVersions).set({ body: "changed" }).where(eq(sitePageVersions.id, v.id)), /permanent/);
    await refused(db.delete(sitePageVersions).where(eq(sitePageVersions.id, v.id)), /permanent/);
    const [p] = await db.select().from(sitePagePublications);
    await refused(db.delete(sitePagePublications).where(eq(sitePagePublications.id, p.id)), /permanent/);
    await refused(db.update(sitePages).set({ slug: "x" }).where(eq(sitePages.id, v.pageId)), /permanent/);
  });
  it("a publication must point at a version of the same page", async () => {
    const [about] = await db.select().from(sitePages).where(eq(sitePages.slug, "about"));
    const { versions } = await pageEditor(db, "contact");
    await refused(db.insert(sitePagePublications).values({ pageId: about.id, versionId: versions[0].id, action: "publish", actedBy: admin.userId }), /foreign key|violates/);
  });
});

describe("page text format", () => {
  it("draws headings, lists, bold, italic and links", () => {
    const b = parseBody("## Heading\n\nSome **bold** and *italic* text with a [link](https://example.com).\n\n- one\n- two\n\n1. first\n2. second");
    expect(b.map((x) => x.t)).toEqual(["h2", "p", "ul", "ol"]);
  });
  it("only allows safe links", () => {
    expect(safeHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeHref("/contact")).toBe("/contact");
    expect(safeHref("mailto:hello@example.com")).toBe("mailto:hello@example.com");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html;base64,AAA")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("http://example.com")).toBeNull();
    const inl = parseInline("[click](javascript:alert(1))");
    expect(inl.some((n) => n.t === "link")).toBe(false);
    expect(inl[0]).toEqual({ t: "text", v: "click" });
  });
  it("keeps raw tags as plain text, never as markup", () => {
    const b = parseBody("<script>alert(1)</script> and <b>bold</b>");
    expect(JSON.stringify(b)).toContain("<script>");
    expect(b[0].t).toBe("p");
  });
  it("does not hang on odd input", () => {
    const evil = "*".repeat(5000) + "[".repeat(5000) + "**".repeat(3000);
    const t = Date.now();
    parseBody(evil);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
