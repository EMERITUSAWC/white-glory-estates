"use client";

import { useActionState } from "react";
import { btn, field, label } from "@/components/ui";
import { CONTACT_LABELS, CONTACT_METHODS, SOURCE_LABELS, STAFF_SOURCES } from "@/lib/enquiry/constants";
import { createEnquiryAction } from "../actions";

export function NewEnquiryForm() {
  const [state, run, pending] = useActionState(createEnquiryAction, undefined);
  const v = state?.values ?? {};
  return (
    <form action={run} key={state?.values ? JSON.stringify(state.values).length : 0} className="mt-6 space-y-4" noValidate>
      {state?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{state.error}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>How did they reach us?
          <select name="source" defaultValue={v.source || "phone"} className={field}>
            {STAFF_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
          </select>
        </label>
        <label className={label}>Property reference, if they named one
          <input name="propertyReference" defaultValue={v.propertyReference} className={field} placeholder="For example WG-1001" maxLength={20} />
        </label>
        <label className={label}>Name<input name="name" defaultValue={v.name} className={field} maxLength={100} required /></label>
        <label className={label}>Phone number<input name="phone" defaultValue={v.phone} className={field} inputMode="tel" placeholder="024 123 4567" /></label>
        <label className={label}>Email<input name="email" type="email" defaultValue={v.email} className={field} /></label>
        <label className={label}>Best way to reach them
          <select name="preferredContact" defaultValue={v.preferredContact || "phone"} className={field}>
            {CONTACT_METHODS.map((m) => <option key={m} value={m}>{CONTACT_LABELS[m]}</option>)}
          </select>
        </label>
      </div>
      <label className={label}>What they asked
        <textarea name="message" defaultValue={v.message} rows={4} maxLength={1500} className={field} />
      </label>
      <p className="text-sm text-charcoal-soft">It will be assigned to the property&rsquo;s agent, or to you if the property has none.</p>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Save enquiry"}</button>
    </form>
  );
}
