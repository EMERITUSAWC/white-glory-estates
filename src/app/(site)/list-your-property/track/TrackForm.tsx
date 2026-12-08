"use client";

import { useActionState } from "react";
import { btn, field, label } from "@/components/ui";
import { trackOwnerForm } from "../actions";

const when = (d: Date | string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" });

export function TrackForm({ initialRef }: { initialRef: string }) {
  const [state, run, pending] = useActionState(trackOwnerForm, undefined);
  const r = state?.result;
  return (
    <div>
      <form action={run} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
        <label className={label}>Reference
          <input name="reference" defaultValue={state?.values?.reference ?? initialRef} className={`${field} font-mono`} placeholder="SUB-001001" autoCapitalize="characters" autoComplete="off" required />
        </label>
        <label className={label}>Tracking code
          <input name="code" className={`${field} font-mono`} placeholder="XXXXX-XXXXX" autoCapitalize="characters" autoComplete="off" required />
        </label>
        <button disabled={pending} className={`${btn} h-[46px]`}>{pending ? "Checking" : "Check"}</button>
      </form>
      {state?.error ? <p role="alert" className="mt-5 rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{state.error}</p> : null}
      {r ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6" aria-live="polite">
          <p className="font-mono text-sm text-charcoal-soft">{r.reference} · received {when(r.receivedAt)}</p>
          <h2 className="mt-2 text-3xl text-forest-800">{r.title}</h2>
          <p className="mt-2">{r.body}</p>
          <ol className="mt-6 space-y-2 border-l-2 border-gold pl-4 text-sm">
            {r.steps.map((s, i) => (
              <li key={i}><span className="font-medium">{s.title}</span> <span className="text-charcoal-soft">· {when(s.at)}</span></li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
