"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { CHECKER_LABELS, CHECKER_TYPES, STEP_HELP, STEP_LABELS, type FactStep } from "@/lib/verification/constants";
import { recordDecisionAction, recordFactAction, type VerState } from "./verification-actions";

export type StepView = {
  step: FactStep;
  status: "none" | "done" | "issue" | "reset";
  when?: string;
  by?: string;
  note?: string;
  detail?: string;
};
export type DecisionView = { result: "approved" | "rejected" | "more_work"; when: string; by: string; note: string; selfApproved: boolean; stands: boolean } | null;
export type HistoryView = { id: string; text: string; when: string; by: string; note: string }[];

const STATUS_TEXT = { none: "Not recorded", done: "Done", issue: "Problem found", reset: "Taken back" } as const;
const DECISION_TEXT = { approved: "Approved", rejected: "Rejected", more_work: "More work needed" } as const;

function Msg({ s, step }: { s: VerState; step: string }) {
  if (!s || s.step !== step) return null;
  return s.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-3 py-2 text-sm text-danger">{s.error}</p> : s.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-3 py-2 text-sm">{s.ok}</p> : null;
}

function FactForm({ propertyId, v }: { propertyId: string; v: StepView }) {
  const [state, run, pending] = useActionState(recordFactAction.bind(null, propertyId, v.step), undefined);
  const val = state?.values ?? {};
  const key = state?.ok ? "ok" : JSON.stringify(state?.values ?? {}).length;
  const needsDate = v.step === "inspected" || v.step === "independent_check";
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm underline underline-offset-4">Record something for this step</summary>
      <form action={run} key={key} className="mt-3 space-y-3">
        <Msg s={state} step={v.step} />
        <label className={label}>What are you recording?
          <select name="result" defaultValue={val.result ?? "completed"} className={field}>
            <option value="completed">This step has been done</option>
            <option value="issue_found">A problem was found</option>
            {v.status === "done" ? <option value="reset">Take back an earlier record</option> : null}
          </select>
        </label>
        {needsDate ? (
          <label className={label}>{v.step === "inspected" ? "Date of the inspection" : "Date of the independent check"}
            <input type="date" name="eventDate" defaultValue={val.eventDate} max={new Date().toISOString().slice(0, 10)} className={field} />
          </label>
        ) : null}
        {v.step === "independent_check" ? (
          <>
            <label className={label}>Who did the check?
              <select name="checkerType" defaultValue={val.checkerType ?? ""} className={field}>
                <option value="">Choose</option>
                {CHECKER_TYPES.map((c) => <option key={c} value={c}>{CHECKER_LABELS[c]}</option>)}
              </select>
            </label>
            <label className={label}>Name of the lawyer, surveyor or registry office<input name="checkerName" defaultValue={val.checkerName} className={field} /></label>
            <label className={label}>Their reference, if any<input name="checkerRef" defaultValue={val.checkerRef} className={field} /></label>
            <p className="text-xs text-charcoal-soft">Names and references stay internal. The website shows only the kind of professional and the date.</p>
          </>
        ) : null}
        <label className={label}>{v.step === "documents_received" ? "Note, optional" : "What was done and what was found"}
          <textarea name="note" rows={3} defaultValue={val.note} className={field} />
        </label>
        <button disabled={pending} className={btnQuiet}>{pending ? "Saving" : "Save record"}</button>
      </form>
    </details>
  );
}

export function VerificationPanel({
  propertyId, steps, decision, gaps, history, canReview, canDecide,
}: { propertyId: string; steps: StepView[]; decision: DecisionView; gaps: string[]; history: HistoryView; canReview: boolean; canDecide: boolean }) {
  const [dState, dRun, dPending] = useActionState(recordDecisionAction.bind(null, propertyId), undefined);
  const dVal = dState?.values ?? {};
  return (
    <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="ver-h">
      <h2 id="ver-h" className="text-2xl">Verification</h2>
      <p className="mt-1 text-sm text-charcoal-soft">Four separate facts. Uploading a document proves none of them. The public page shows only what is recorded here as done.</p>

      <ul className="mt-4 divide-y divide-line">
        {steps.map((s) => (
          <li key={s.step} className="py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-medium">{STEP_LABELS[s.step]}</h3>
              <span className={`rounded px-2 py-0.5 text-xs font-medium ${s.status === "done" ? "bg-forest-800 text-ivory" : s.status === "issue" ? "bg-gold text-forest-950" : "bg-forest-100"}`}>{STATUS_TEXT[s.status]}</span>
            </div>
            <p className="mt-1 text-sm text-charcoal-soft">{STEP_HELP[s.step]}</p>
            {s.status !== "none" ? (
              <p className="mt-2 text-sm">{s.when} by {s.by}{s.detail ? ` · ${s.detail}` : ""}{s.note ? <span className="mt-1 block whitespace-pre-line text-charcoal-soft">{s.note}</span> : null}</p>
            ) : null}
            {canReview ? <FactForm propertyId={propertyId} v={s} /> : null}
          </li>
        ))}
      </ul>

      <div className="mt-2 border-t border-line pt-4">
        <h3 className="text-lg font-medium">Verification decision</h3>
        {decision ? (
          <p className="mt-2 text-sm">
            <span className="font-medium">{DECISION_TEXT[decision.result]}</span> on {decision.when} by {decision.by}
            {decision.selfApproved ? ", signed off by the same person who did the checks (Super Administrator)" : ""}.
            {decision.result === "approved" && !decision.stands ? <span className="mt-1 block rounded bg-gold/30 px-2 py-1">This approval no longer stands, because a check was recorded after it. It needs a fresh decision.</span> : null}
            {decision.note ? <span className="mt-1 block whitespace-pre-line text-charcoal-soft">{decision.note}</span> : null}
          </p>
        ) : <p className="mt-2 text-sm">No decision yet.</p>}
        {gaps.length > 0 ? <p className="mt-2 text-sm text-charcoal-soft">Before it can be approved: {gaps.join(", ")}.</p> : null}
        {canDecide ? (
          <form action={dRun} key={dState?.ok ? "ok" : JSON.stringify(dState?.values ?? {}).length} className="mt-3 space-y-3">
            <Msg s={dState} step="decision" />
            <label className={label}>Your decision
              <select name="result" defaultValue={dVal.result ?? ""} className={field}>
                <option value="" disabled>Choose</option>
                <option value="approved">Approve: the checks are on record and I am satisfied</option>
                <option value="more_work">Ask for more work</option>
                <option value="rejected">Reject: do not publish this property</option>
              </select>
            </label>
            <label className={label}>Reason<textarea name="note" rows={3} defaultValue={dVal.note} className={field} /></label>
            <p className="text-xs text-charcoal-soft">You cannot approve checks you recorded yourself, unless you are a Super Administrator. A rejection blocks publishing until a senior reviewer decides again.</p>
            <button disabled={dPending} className={btn}>{dPending ? "Saving" : "Record decision"}</button>
          </form>
        ) : null}
      </div>

      {history.length > 0 ? (
        <details className="mt-5 border-t border-line pt-4">
          <summary className="cursor-pointer text-sm underline underline-offset-4">Full history ({history.length})</summary>
          <ol className="mt-3 space-y-2 text-sm">
            {history.map((h) => (
              <li key={h.id}><span className="font-medium">{h.text}</span> <span className="text-charcoal-soft">· {h.when} · {h.by}</span>{h.note ? <span className="block whitespace-pre-line text-charcoal-soft">{h.note}</span> : null}</li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
