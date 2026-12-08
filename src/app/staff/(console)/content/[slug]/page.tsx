import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { CMS_PAGES, isPageSlug } from "@/lib/content/constants";
import { hasPlaceholder, pageEditor } from "@/lib/content/service";
import { Prose } from "@/components/site/Prose";
import { employees } from "@/db/schema";
import { inArray } from "drizzle-orm";
import { EditorForm, PublishForm, UnpublishForm } from "../ContentForms";

export const metadata = { title: "Edit website page", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function EditPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ v?: string; notice?: string; n?: string }> }) {
  const me = await requireStaff("content.manage");
  const { slug } = await params;
  if (!isPageSlug(slug)) notFound();
  const { v, notice, n } = await searchParams;
  const { page, versions, history, live } = await pageEditor(db, slug);
  const latest = versions[0];
  const legal = page.kind === "legal";
  const canPublish = !legal || me.perms.has("legal.publish");
  const ids = [...new Set([...versions.map((x) => x.createdBy), ...history.map((h) => h.actedBy)].filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (ids.length) for (const e of await db.select({ id: employees.userId, name: employees.fullName }).from(employees).where(inArray(employees.userId, ids))) names.set(e.id, e.name);
  const who = (id: string | null) => (id ? names.get(id) ?? "Staff member" : "System");
  const preview = v ? versions.find((x) => x.versionNo === Number(v)) : undefined;
  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/staff/content" className="text-sm underline underline-offset-4">Website pages</Link>
      <h1 className="mt-3 text-4xl">{CMS_PAGES[slug].title}</h1>
      {notice === "live" && /^\d+$/.test(n ?? "") && <p role="status" className="mt-3 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">Version {n} is now live.</p>}
      {notice === "down" && <p role="status" className="mt-3 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">The page is no longer live.</p>}
      <p className="mt-2 text-charcoal-soft">
        {live ? <>Live now: version {live.versionNo}, at <Link className="underline underline-offset-4" href={CMS_PAGES[slug].path}>{CMS_PAGES[slug].path}</Link>.</> : "Not live. Visitors cannot see this page."}
        {legal ? " This is a legal page. A lawyer should read it before it goes live." : ""}
      </p>
      {live && canPublish && <div className="mt-3"><UnpublishForm slug={slug} /></div>}
      {live && !canPublish && <p className="mt-3 text-sm text-charcoal-soft">Only a person allowed to publish legal pages can take this one down.</p>}

      <h2 className="mt-8 text-2xl">Edit</h2>
      <p className="text-sm text-charcoal-soft">The editor starts from the latest saved version, {latest.versionNo}.</p>
      <EditorForm slug={slug} initial={{ title: latest.title, description: latest.description, body: latest.body }} />

      <h2 className="mt-10 text-2xl">Saved versions</h2>
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
        {versions.map((x) => {
          const isLive = live?.versionNo === x.versionNo;
          const blocked = hasPlaceholder(`${x.title}\n${x.description}\n${x.body}`);
          return (
            <li key={x.id} className="p-4 text-sm">
              <p><span className="font-medium">Version {x.versionNo}</span>{isLive ? " (live)" : ""} · {x.createdAt.toISOString().slice(0, 16).replace("T", " ")} · {who(x.createdBy)}{x.changeNote ? ` · ${x.changeNote}` : ""}</p>
              <p className="mt-1 flex gap-4"><Link className="underline underline-offset-4" href={`/staff/content/${slug}?v=${x.versionNo}#preview`}>Preview</Link></p>
              {!isLive && (canPublish ? <PublishForm slug={slug} versionNo={x.versionNo} legal={legal} blocked={blocked} /> : <p className="mt-1 text-charcoal-soft">You can edit this page, but only a person allowed to publish legal pages can put a version live.</p>)}
              {!isLive && blocked && <p className="mt-1 text-charcoal-soft">Still has parts marked [[CONFIRM: ...]]. Fill them in and save a new version.</p>}
            </li>
          );
        })}
      </ul>

      {preview && (
        <section id="preview" className="mt-10">
          <h2 className="text-2xl">Preview of version {preview.versionNo}</h2>
          <div className="mt-3 rounded-lg border border-line bg-white p-6">
            <h3 className="text-4xl text-forest-800">{preview.title}</h3>
            <div className="mt-4 leading-relaxed"><Prose body={preview.body} /></div>
          </div>
        </section>
      )}

      <h2 className="mt-10 text-2xl">Live history</h2>
      {history.length === 0 ? <p className="mt-2 text-sm text-charcoal-soft">This page has never been live.</p> : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white text-sm">
          {history.map((h) => (
            <li key={h.id} className="p-3">{h.createdAt.toISOString().slice(0, 16).replace("T", " ")} · {who(h.actedBy)} · {h.action === "publish" ? `put version ${versions.find((x) => x.id === h.versionId)?.versionNo ?? "?"} live` : "took the page down"}{h.reviewedBy ? ` · checked by ${h.reviewedBy}` : ""}</li>
          ))}
        </ul>
      )}
    </main>
  );
}
