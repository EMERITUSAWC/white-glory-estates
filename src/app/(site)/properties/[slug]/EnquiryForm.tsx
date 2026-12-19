"use client";

import { useActionState, useRef } from "react";
import { CONTACT_METHODS, ENQUIRY_CONSENT_TEXT } from "@/lib/enquiry/constants";
import type { EnquiryFormLabels } from "./labels";
import { btn, field, label } from "@/components/ui";
import { sendEnquiry } from "./actions";
import { TurnstileBox } from "@/components/site/TurnstileBox";

export function EnquiryForm({ propertyReference, closed, prefill, labels: L, turnstileSiteKey }: { propertyReference: string; closed: boolean; prefill?: { name: string; phone: string; email: string }; labels: EnquiryFormLabels; turnstileSiteKey?: string | null }) {
  const [state, run, pending] = useActionState(sendEnquiry, undefined);
  const v: Record<string, string> = state?.values ?? prefill ?? {};
  const k = state?.values ? JSON.stringify(state.values).length : 0;
  const openedAt = useRef(0); // set once when the page opens, so fixing a mistake and resending is not mistaken for a bot

  if (state?.done) {
    return (
      <div role="status" className="rounded-md border border-forest-700/30 bg-forest-100 p-4 text-sm">
        <p className="font-medium text-forest-800">{L.thanks}</p>
        <p className="mt-2">{L.next}{prefill ? ` ${L.follow}` : ""} {L.reference.replace("{reference}", state.done.reference)}</p>
      </div>
    );
  }

  return (
    <form action={run} key={k} className="space-y-3" noValidate>
      {state?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-3 py-2 text-sm text-danger">{state.error}</p> : null}
      <input type="hidden" name="propertyReference" value={propertyReference} />
      <input type="hidden" name="t" defaultValue="" ref={(el) => { if (el) el.value = String(openedAt.current ||= Date.now()); }} />
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className={label}>{L.name}<input name="name" defaultValue={v.name} className={field} autoComplete="name" maxLength={100} required /></label>
      <label className={label}>{L.phone}
        <input name="phone" defaultValue={v.phone} className={field} inputMode="tel" autoComplete="tel" placeholder="024 123 4567" required />
      </label>
      <label className={label}>{L.email}<input name="email" type="email" defaultValue={v.email} className={field} autoComplete="email" /></label>
      <label className={label}>{L.route}
        <select name="preferredContact" defaultValue={v.preferredContact || "phone"} className={field}>
          {CONTACT_METHODS.map((m) => <option key={m} value={m}>{L.contact[m]}</option>)}
        </select>
      </label>
      <label className={label}>{L.message}
        <textarea name="message" defaultValue={v.message} rows={4} maxLength={1500} className={field} placeholder={closed ? L.hintClosed : L.hintLive} />
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="consent" value="yes" defaultChecked={v.consent === "yes"} className="mt-1 h-5 w-5" />
        <span>{ENQUIRY_CONSENT_TEXT}</span>
      </label>
      <TurnstileBox siteKey={turnstileSiteKey} action="enquiry" resetKey={state} />
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? L.sending : closed ? L.similar : L.send}</button>
    </form>
  );
}
