"use client";

import { useActionState, useState } from "react";
import { btn, field, label } from "@/components/ui";
import type { FormState } from "./actions";

export function StatusForm({
  action,
  options,
  agents,
  currentAgent,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  options: { value: string; label: string; closedDeal: boolean; needsReason: boolean }[];
  agents: { userId: string; name: string }[];
  currentAgent: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const [picked, setTo] = useState("");
  // The options change after every status change, so fall back to the first one if the old pick is gone.
  const to = options.some((o) => o.value === picked) ? picked : (options[0]?.value ?? "");
  const opt = options.find((o) => o.value === to);
  if (!options.length) return <p className="text-sm text-charcoal-soft">Your role cannot change this property&apos;s status from here.</p>;
  return (
    <form action={run} key={state?.ok ?? "f"} className="space-y-4" noValidate>
      {state?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-3 py-2 text-sm text-danger">{state.error}</p> : null}
      {state?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-3 py-2 text-sm">{state.ok}</p> : null}
      <label className={label}>Change status to
        <select name="to" value={to} onChange={(e) => setTo(e.target.value)} className={field}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {opt?.closedDeal ? (
        <>
          <label className={label}>Date the deal was completed<input name="transactionDate" type="date" className={field} required /></label>
          <label className={label}>Agent responsible
            <select name="agentUserId" defaultValue={currentAgent} className={field}>
              <option value="">Choose</option>
              {agents.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
            </select>
          </label>
        </>
      ) : null}
      <label className={label}>Note {opt?.needsReason ? "(required)" : "(optional)"}
        <input name="reason" className={field} maxLength={300} />
      </label>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Update status"}</button>
    </form>
  );
}
