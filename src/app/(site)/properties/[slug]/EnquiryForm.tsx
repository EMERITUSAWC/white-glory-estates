"use client";

import { useActionState, useRef } from "react";
import { CONTACT_LABELS, CONTACT_METHODS, ENQUIRY_CONSENT_TEXT } from "@/lib/enquiry/constants";
import { btn, field, label } from "@/components/ui";
import { sendEnquiry } from "./actions";

export function EnquiryForm({ propertyReference, closed, prefill }: { propertyReference: string; closed: boolean; prefill?: { name: string; phone: string; email: string } }) {
  const [state, run, pending] = useActionState(sendEnquiry, undefined);
  const v: Record<string, string> = state?.values ?? prefill ?? {};
  const k = state?.values ? JSON.stringify(state.values).length : 0;
  const openedAt = useRef(0); // set once when the page opens, so fixing a mistake and resending is not mistaken for a bot

  if (state?.done) {
    return (
      <div role="status" className="rounded-md border border-forest-700/30 bg-forest-100 p-4 text-sm">
        <p className="font-medium text-forest-800">Thank you. We have your enquiry.</p>
        <p className="mt-2">Someone from our team will contact you.{prefill ? " You can follow it in your account." : ""} Your reference is <span className="font-mono">{state.done.reference}</span>. Please quote it if you call us.</p>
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
      <label className={label}>Your name<input name="name" defaultValue={v.name} className={field} autoComplete="name" maxLength={100} required /></label>
      <label className={label}>Phone number
        <input name="phone" defaultValue={v.phone} className={field} inputMode="tel" autoComplete="tel" placeholder="024 123 4567" required />
      </label>
      <label className={label}>Email, if you have one<input name="email" type="email" defaultValue={v.email} className={field} autoComplete="email" /></label>
      <label className={label}>How should we reach you?
        <select name="preferredContact" defaultValue={v.preferredContact || "phone"} className={field}>
          {CONTACT_METHODS.map((m) => <option key={m} value={m}>{CONTACT_LABELS[m]}</option>)}
        </select>
      </label>
      <label className={label}>Your message
        <textarea name="message" defaultValue={v.message} rows={4} maxLength={1500} className={field} placeholder={closed ? "Tell us what you are looking for and we will suggest similar properties." : "Ask a question or tell us when you would like to view. Please do not write bank or card details."} />
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="consent" value="yes" defaultChecked={v.consent === "yes"} className="mt-1 h-5 w-5" />
        <span>{ENQUIRY_CONSENT_TEXT}</span>
      </label>
      <button disabled={pending} className={`${btn} w-full py-3 text-base`}>{pending ? "Sending" : closed ? "Ask about similar properties" : "Send enquiry"}</button>
    </form>
  );
}
