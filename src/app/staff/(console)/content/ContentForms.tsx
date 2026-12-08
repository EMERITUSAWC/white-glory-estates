"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { publishAction, saveVersionAction, unpublishAction, type ContentState } from "./actions";

const msg = (s: ContentState) =>
  s?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p> : null;

export function EditorForm({ slug, initial }: { slug: string; initial: { title: string; description: string; body: string } }) {
  const [state, run, pending] = useActionState(saveVersionAction.bind(null, slug), undefined);
  const v = state?.values ?? { ...initial, changeNote: "" };
  return (
    <form action={run} key={state?.ok ? `ok${v.body.length}${v.title}` : state?.error ? `e${v.body.length}` : "0"} className="mt-4 space-y-4" noValidate>
      {msg(state)}
      <label className={label}>Page title<input name="title" defaultValue={v.title} maxLength={120} className={field} required /></label>
      <label className={label}>Short description for search results (optional)<input name="description" defaultValue={v.description} maxLength={300} className={field} /></label>
      <label className={label}>Page text
        <textarea name="body" defaultValue={v.body} rows={22} maxLength={30000} className={`${field} font-mono text-sm leading-relaxed`} required />
      </label>
      <p className="text-sm text-charcoal-soft">
        Formatting: <code>## Heading</code>, <code>### Smaller heading</code>, <code>- list item</code>, <code>1. numbered item</code>, <code>**bold**</code>, <code>*italic*</code>, <code>[link text](https://example.com)</code>. Links to this site start with a single slash, for example <code>(/contact)</code>. A part written as <code>[[CONFIRM: ...]]</code> still has to be filled in, and the page cannot go live until none are left.
      </p>
      <label className={label}>What did you change? (optional)<input name="changeNote" defaultValue="" maxLength={300} className={field} /></label>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Save as a new version"}</button>
    </form>
  );
}

export function PublishForm({ slug, versionNo, legal, blocked }: { slug: string; versionNo: number; legal: boolean; blocked: boolean }) {
  const [state, run, pending] = useActionState(publishAction.bind(null, slug, versionNo), undefined);
  return (
    <form action={run} className="mt-2 flex flex-wrap items-end gap-2" noValidate>
      {legal && <label className="text-sm">Checked by (name of the lawyer or reviewer)<input name="reviewedBy" maxLength={200} className={`${field} mt-1 w-72`} /></label>}
      <button disabled={pending || blocked} className={btnQuiet} title={blocked ? "Fill in the [[CONFIRM]] parts first" : undefined}>{pending ? "Working" : `Put version ${versionNo} live`}</button>
      {msg(state)}
    </form>
  );
}

export function UnpublishForm({ slug }: { slug: string }) {
  const [state, run, pending] = useActionState(unpublishAction.bind(null, slug), undefined);
  return (
    <form action={run} className="flex items-center gap-3">
      <button disabled={pending} className={btnQuiet}>{pending ? "Working" : "Take this page down"}</button>
      {msg(state)}
    </form>
  );
}
