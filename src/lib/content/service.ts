import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { sitePagePublications, sitePageVersions, sitePages } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/rbac/access";
import { CMS_PAGES, LIMITS, PAGE_SLUGS, PLACEHOLDER_RE, isPageSlug, type PageSlug } from "./constants";
import { STARTERS } from "./templates";

export class ContentError extends Error {}
export type Actor = { userId: string };

const versionInput = z.object({
  title: z.string().trim().min(3, "Give the page a title.").max(LIMITS.title, `Keep the title under ${LIMITS.title} characters.`),
  description: z.string().trim().max(LIMITS.description, `Keep the short description under ${LIMITS.description} characters.`).default(""),
  body: z.string().trim().min(20, "Write the page text.").max(LIMITS.body, "The page text is too long."),
  changeNote: z.string().trim().max(LIMITS.note, `Keep the note under ${LIMITS.note} characters.`).default(""),
});
export type VersionInput = z.input<typeof versionInput>;

export const hasPlaceholder = (text: string) => PLACEHOLDER_RE.test(text);
export const placeholdersIn = (text: string) => [...text.matchAll(new RegExp(PLACEHOLDER_RE.source, "g"))].map((m) => m[0]);

/** Creates any missing page with its starter text as version 1. Safe to call at any time and from many places at once. */
export async function ensurePages(db: Db): Promise<void> {
  const have = await db.select({ slug: sitePages.slug }).from(sitePages);
  const missing = PAGE_SLUGS.filter((s) => !have.some((h) => h.slug === s));
  for (const slug of missing) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"page:" + slug}))`);
      const made = await tx.insert(sitePages).values({ slug, kind: CMS_PAGES[slug].kind }).onConflictDoNothing({ target: sitePages.slug }).returning({ id: sitePages.id });
      if (!made.length) return;
      const s = STARTERS[slug];
      await tx.insert(sitePageVersions).values({ pageId: made[0].id, versionNo: 1, title: s.title, description: s.description, body: s.body, changeNote: "Starter text" });
    });
  }
}

async function pageRow(db: Pick<Db, "select">, slug: string) {
  if (!isPageSlug(slug)) throw new ContentError("There is no such page.");
  const [p] = await db.select().from(sitePages).where(eq(sitePages.slug, slug));
  if (!p) throw new ContentError("There is no such page.");
  return p;
}

/** Saves a new version. It does not change what visitors see. Putting it live is a separate step. */
export async function saveVersion(db: Db, actor: Actor, slug: string, raw: VersionInput) {
  await requirePermission(db, actor, "content.manage", "site_page");
  await ensurePages(db);
  const parsed = versionInput.safeParse(raw);
  if (!parsed.success) throw new ContentError(parsed.error.issues[0]?.message ?? "Some details are not valid.");
  const v = parsed.data;
  const page = await pageRow(db, slug);
  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"page:" + slug}))`);
    const [last] = await tx.select().from(sitePageVersions).where(eq(sitePageVersions.pageId, page.id)).orderBy(desc(sitePageVersions.versionNo)).limit(1);
    if (last && last.title === v.title && last.description === v.description && last.body === v.body) {
      throw new ContentError("Nothing has changed since the last saved version.");
    }
    const [row] = await tx.insert(sitePageVersions).values({ pageId: page.id, versionNo: (last?.versionNo ?? 0) + 1, title: v.title, description: v.description, body: v.body, changeNote: v.changeNote, createdBy: actor.userId }).returning();
    await writeAudit(tx as unknown as Db, { actorUserId: actor.userId, action: "content.version_saved", entityType: "site_page", entityId: page.id, after: { slug, versionNo: row.versionNo, note: v.changeNote } });
    return row;
  });
  return saved;
}

async function currentPublication(db: Pick<Db, "select">, pageId: string) {
  const [p] = await db.select().from(sitePagePublications).where(eq(sitePagePublications.pageId, pageId)).orderBy(desc(sitePagePublications.createdAt), desc(sitePagePublications.id)).limit(1);
  return p ?? null;
}

async function requirePublishRights(db: Db, actor: Actor, kind: string) {
  await requirePermission(db, actor, "content.manage", "site_page");
  if (kind === "legal") await requirePermission(db, actor, "legal.publish", "site_page");
}

/** Puts a saved version live. Legal pages need the name of whoever checked the wording. A page with a [[CONFIRM]] marker cannot go live. */
export async function publishVersion(db: Db, actor: Actor, slug: string, versionNo: number, reviewedBy?: string) {
  await ensurePages(db);
  const page = await pageRow(db, slug);
  await requirePublishRights(db, actor, page.kind);
  const reviewer = (reviewedBy ?? "").trim();
  if (page.kind === "legal" && reviewer.length < 3) throw new ContentError("Enter the name of the lawyer or person who checked this wording.");
  if (reviewer.length > 200) throw new ContentError("Keep the reviewer's name under 200 characters.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"page:" + slug}))`);
    const [ver] = await tx.select().from(sitePageVersions).where(and(eq(sitePageVersions.pageId, page.id), eq(sitePageVersions.versionNo, versionNo)));
    if (!ver) throw new ContentError("That version does not exist.");
    const left = placeholdersIn(`${ver.title}\n${ver.description}\n${ver.body}`);
    if (left.length) throw new ContentError(`This version still has ${left.length} part${left.length === 1 ? "" : "s"} to fill in, such as ${left[0]}. Edit the page first.`);
    const cur = await currentPublication(tx, page.id);
    if (cur?.action === "publish" && cur.versionId === ver.id) throw new ContentError("That version is already live.");
    const [row] = await tx.insert(sitePagePublications).values({ pageId: page.id, versionId: ver.id, action: "publish", reviewedBy: reviewer || null, actedBy: actor.userId }).returning();
    await writeAudit(tx as unknown as Db, { actorUserId: actor.userId, action: "content.published", entityType: "site_page", entityId: page.id, before: cur ? { action: cur.action, versionId: cur.versionId } : null, after: { slug, versionNo, reviewedBy: reviewer || null } });
    return row;
  });
}

export async function unpublishPage(db: Db, actor: Actor, slug: string) {
  await ensurePages(db);
  const page = await pageRow(db, slug);
  await requirePublishRights(db, actor, page.kind);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"page:" + slug}))`);
    const cur = await currentPublication(tx, page.id);
    if (cur?.action !== "publish") throw new ContentError("That page is not live.");
    const [row] = await tx.insert(sitePagePublications).values({ pageId: page.id, action: "unpublish", actedBy: actor.userId }).returning();
    await writeAudit(tx as unknown as Db, { actorUserId: actor.userId, action: "content.unpublished", entityType: "site_page", entityId: page.id, before: { versionId: cur.versionId }, after: { slug } });
    return row;
  });
}

/** What visitors see: the version currently live, or null. */
export async function publishedPage(db: Pick<Db, "select">, slug: PageSlug) {
  const [p] = await db.select().from(sitePages).where(eq(sitePages.slug, slug));
  if (!p) return null;
  const cur = await currentPublication(db, p.id);
  if (cur?.action !== "publish" || !cur.versionId) return null;
  const [v] = await db.select().from(sitePageVersions).where(eq(sitePageVersions.id, cur.versionId));
  return v ? { slug, kind: p.kind, title: v.title, description: v.description, body: v.body, versionNo: v.versionNo, liveSince: cur.createdAt } : null;
}

/** Pages that are live now, for the footer and the sitemap. */
export async function livePages(db: Pick<Db, "select">) {
  const out: { slug: PageSlug; title: string; path: string; liveSince: Date }[] = [];
  for (const slug of PAGE_SLUGS) {
    const p = await publishedPage(db, slug);
    if (p) out.push({ slug, title: CMS_PAGES[slug].title, path: CMS_PAGES[slug].path, liveSince: p.liveSince });
  }
  return out;
}

/** For the staff list: latest version, live version and whether unpublished changes are waiting. */
export async function pageOverview(db: Db) {
  await ensurePages(db);
  const rows = [];
  for (const slug of PAGE_SLUGS) {
    const page = await pageRow(db, slug);
    const [latest] = await db.select().from(sitePageVersions).where(eq(sitePageVersions.pageId, page.id)).orderBy(desc(sitePageVersions.versionNo)).limit(1);
    const live = await publishedPage(db, slug);
    rows.push({ slug, kind: page.kind, name: CMS_PAGES[slug].title, path: CMS_PAGES[slug].path, latest, live, placeholders: placeholdersIn(latest.body).length });
  }
  return rows;
}

export async function pageEditor(db: Db, slug: string) {
  await ensurePages(db);
  const page = await pageRow(db, slug);
  const versions = await db.select().from(sitePageVersions).where(eq(sitePageVersions.pageId, page.id)).orderBy(desc(sitePageVersions.versionNo));
  const history = await db.select().from(sitePagePublications).where(eq(sitePagePublications.pageId, page.id)).orderBy(desc(sitePagePublications.createdAt));
  const live = await publishedPage(db, slug as PageSlug);
  return { page, versions, history, live };
}
