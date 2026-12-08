"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { DOCUMENT_LABELS, DOCUMENT_TYPES, type DocumentType } from "@/lib/documents/constants";
import { removeDocumentAction, uploadDocumentAction } from "./media-actions";

export type DocRow = { id: string; docType: DocumentType; originalName: string; bytes: number; note: string; uploadedAt: string; uploader: string };

const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function DocumentsPanel({ propertyId, docs, canUpload }: { propertyId: string; docs: DocRow[]; canUpload: boolean }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    setDone(null);
    startTransition(async () => {
      const r = await uploadDocumentAction(propertyId, fd);
      if (!r.ok) setError(r.error ?? "That did not work.");
      else {
        setDone("Document saved.");
        formRef.current?.reset();
      }
      router.refresh();
    });
  }

  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      const r = await removeDocumentAction(propertyId, id, reason);
      if (!r.ok) setError(r.error ?? "That did not work.");
      else {
        setRemoving(null);
        setReason("");
      }
      router.refresh();
    });
  }

  return (
    <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="docs-h">
      <h2 id="docs-h" className="text-2xl">Private documents</h2>
      <p className="mt-1 text-sm text-charcoal-soft">Title deeds, IDs and plans. Never shown on the public site. Every time one is opened, it is recorded with your name.</p>

      {error ? <p role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</p> : null}
      {done ? <p role="status" className="mt-3 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{done}</p> : null}

      {docs.length === 0 ? <p className="mt-4 text-sm">No documents on file.</p> : null}
      <ul className="mt-4 divide-y divide-line">
        {docs.map((d) => (
          <li key={d.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="font-medium">{DOCUMENT_LABELS[d.docType]}</span>
                <span className="text-charcoal-soft"> · {d.originalName} · {size(d.bytes)}</span>
              </div>
              <div className="flex gap-2">
                <a href={`/staff/documents/${d.id}/download`} className={btnQuiet}>Open</a>
                {canUpload ? <button type="button" className={btnQuiet} onClick={() => { setRemoving(removing === d.id ? null : d.id); setReason(""); }}>Remove</button> : null}
              </div>
            </div>
            <div className="mt-1 text-xs text-charcoal-soft">Added {d.uploadedAt} by {d.uploader}{d.note ? ` · ${d.note}` : ""}</div>
            {removing === d.id ? (
              <div className="mt-3 space-y-2">
                <label className={label} htmlFor={`why-${d.id}`}>Why is it being removed?</label>
                <input id={`why-${d.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={field} />
                <p className="text-xs text-charcoal-soft">The record and the file are kept. It only disappears from this list.</p>
                <button type="button" disabled={pending || reason.trim().length < 5} className={btn} onClick={() => remove(d.id)}>Remove document</button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {canUpload ? (
        <form ref={formRef} onSubmit={upload} className="mt-5 space-y-3 border-t border-line pt-5">
          <div>
            <label htmlFor="doc-type" className={label}>Kind of document</label>
            <select id="doc-type" name="docType" required defaultValue="" className={field}>
              <option value="" disabled>Choose one</option>
              {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{DOCUMENT_LABELS[t]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="doc-file" className={label}>File</label>
            <input id="doc-file" name="file" type="file" required accept="application/pdf,image/jpeg,image/png" className={field} />
            <p className="mt-1 text-xs text-charcoal-soft">PDF, JPEG or PNG, up to 15 MB.</p>
          </div>
          <div>
            <label htmlFor="doc-note" className={label}>Note (optional)</label>
            <input id="doc-note" name="note" maxLength={500} className={field} />
          </div>
          <button disabled={pending} className={btn}>{pending ? "Saving" : "Save document"}</button>
        </form>
      ) : null}
    </section>
  );
}
