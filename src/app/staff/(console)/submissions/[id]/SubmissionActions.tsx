"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { SUBMISSION_STATUS_LABELS, type SubmissionStatus } from "@/lib/submission/constants";
import { addNoteAction, changeStatusAction, type SubState } from "../actions";

const msg = (s: SubState) =>
  s?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p> : null;

export function SubmissionActions({ id, moves, canReview }: { id: string; moves: SubmissionStatus[]; canReview: boolean }) {
  const [noteState, noteRun, notePending] = useActionState(addNoteAction.bind(null, id), undefined);
  const [moveState, moveRun, movePending] = useActionState(changeStatusAction.bind(null, id), undefined);
  return (
    <div className="space-y-8">
      {moves.length > 0 && (
        <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="move-h">
          <h2 id="move-h" className="text-2xl">Move this submission</h2>
          <form action={moveRun} key={moveState?.value ?? ""} className="mt-3 space-y-3">
            {msg(moveState)}
            <label className={label}>Next step
              <select name="to" className={field} defaultValue="">
                <option value="" disabled>Choose</option>
                {moves.map((m) => <option key={m} value={m}>{m === "accepted" ? "Accept and create a draft property" : m === "declined" ? "Decline" : SUBMISSION_STATUS_LABELS[m]}</option>)}
              </select>
            </label>
            <label className={label}>Note for the record, optional
              <textarea name="note" rows={2} className={field} defaultValue={moveState?.value} />
            </label>
            {moves.includes("declined") && (
              <label className={label}>Reason, needed only when declining
                <input name="reason" className={field} placeholder="For example: owner could not show any ownership papers" />
              </label>
            )}
            <p className="text-xs text-charcoal-soft">Accepting creates a draft property from the owner&rsquo;s details. Nothing is published, and the owner can see only the plain status.</p>
            <button disabled={movePending} className={btn}>{movePending ? "Saving" : "Save"}</button>
          </form>
        </section>
      )}
      {canReview && (
        <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="note-h">
          <h2 id="note-h" className="text-2xl">Add a note</h2>
          <form action={noteRun} key={noteState?.ok ?? noteState?.value ?? "n"} className="mt-3 space-y-3">
            {msg(noteState)}
            <label className="sr-only" htmlFor="note-text">Note</label>
            <textarea id="note-text" name="note" rows={3} className={field} defaultValue={noteState?.value} placeholder="What was said, what was agreed. Owners never see notes." />
            <button disabled={notePending} className={btnQuiet}>{notePending ? "Saving" : "Add note"}</button>
          </form>
        </section>
      )}
    </div>
  );
}
