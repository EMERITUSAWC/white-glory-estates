"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { CATEGORIES, PROPERTY_TYPES, REGIONS, RENT_PERIODS } from "@/lib/property/constants";
import { currencyOptionLabel } from "@/lib/locale";
import { LISTING_TYPES } from "@/lib/property/lifecycle";
import { CONSENT_TEXT, RELATIONSHIPS, RELATIONSHIP_LABELS } from "@/lib/submission/constants";
import { btn, field, label } from "@/components/ui";
import { submitOwnerForm } from "./actions";

const pretty = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export function OwnerForm({ currencies }: { currencies: string[] }) {
  const [state, run, pending] = useActionState(submitOwnerForm, undefined);
  const v = state?.values ?? {};
  const [category, setCategory] = useState(v.category || "residential");
  const [listing, setListing] = useState(v.listingType || "sale");
  const types = PROPERTY_TYPES[category as keyof typeof PROPERTY_TYPES] ?? [];
  const k = state?.values ? JSON.stringify(state.values).length : 0;
  const top = useRef<HTMLDivElement>(null);
  const openedAt = useRef(0); // set once when the page opens, so fixing a mistake and resending is not mistaken for a bot

  useEffect(() => {
    if (state?.done || state?.error) top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [state]);

  if (state?.done) {
    return (
      <div ref={top} role="status" className="rounded-lg border border-forest-700/30 bg-forest-100 p-6 sm:p-8">
        <h2 className="text-3xl text-forest-800">We have your details</h2>
        <p className="mt-3">A member of our team will contact you. Please keep these two things. {state.done.emailed ? "We have also emailed them to you, but we cannot show the code on this page again." : "We cannot show the code to you again."}</p>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-md border border-line bg-white p-4">
            <dt className="text-sm text-charcoal-soft">Reference</dt>
            <dd className="mt-1 font-mono text-2xl tracking-wide">{state.done.reference}</dd>
          </div>
          <div className="rounded-md border border-line bg-white p-4">
            <dt className="text-sm text-charcoal-soft">Tracking code</dt>
            <dd className="mt-1 font-mono text-2xl tracking-wide">{state.done.accessCode}</dd>
          </div>
        </dl>
        <p className="mt-5 text-sm">Write them down or take a screenshot. You can see where your submission stands at any time.</p>
        <p className="mt-4"><Link className={btn} href={`/list-your-property/track?ref=${state.done.reference}`}>Track my submission</Link></p>
      </div>
    );
  }

  return (
    <form action={run} key={k} className="space-y-10" noValidate>
      <div ref={top} />
      {state?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{state.error}</p> : null}
      <input type="hidden" name="t" defaultValue="" ref={(el) => { if (el) el.value = String(openedAt.current ||= Date.now()); }} />
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-display text-3xl">About you</legend>
        <label className={label}>Full name<input name="ownerName" defaultValue={v.ownerName} className={field} autoComplete="name" maxLength={100} required /></label>
        <label className={label}>Phone number
          <input name="ownerPhone" defaultValue={v.ownerPhone} className={field} inputMode="tel" autoComplete="tel" placeholder="024 123 4567" required />
          <span className="mt-1 block text-xs text-charcoal-soft">We will call or message you on this number.</span>
        </label>
        <label className={label}>Email, if you have one<input name="ownerEmail" type="email" defaultValue={v.ownerEmail} className={field} autoComplete="email" /></label>
        <label className={label}>Your connection to the property
          <select name="relationship" defaultValue={v.relationship || "owner"} className={field}>
            {RELATIONSHIPS.map((r) => <option key={r} value={r}>{RELATIONSHIP_LABELS[r]}</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-display text-3xl">The property</legend>
        <label className={label}>What do you want to do?
          <select name="listingType" value={listing} onChange={(e) => setListing(e.target.value)} className={field}>
            {LISTING_TYPES.map((t) => <option key={t} value={t}>{t === "sale" ? "Sell it" : t === "rent" ? "Rent it out" : "Lease it"}</option>)}
          </select>
        </label>
        <label className={label}>Kind of property
          <select name="category" value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{pretty(c)}</option>)}
          </select>
        </label>
        <label className={label}>Type
          <select name="propertyType" key={category} defaultValue={types.some((t) => t.value === v.propertyType) ? v.propertyType : types[0]?.value} className={field}>
            {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className={label}>Price you have in mind
            <input name="expectedPrice" inputMode="decimal" defaultValue={v.expectedPrice} className={field} placeholder="Optional" />
          </label>
          <label className={label}>Currency
            <select name="currency" defaultValue={v.currency || currencies[0]} className={field}>{currencies.map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}</select>
          </label>
        </div>
        {listing === "rent" ? (
          <label className={label}>Rent is paid per
            <select name="rentPeriod" defaultValue={v.rentPeriod} className={field}>
              <option value="">Choose</option>
              {RENT_PERIODS.map((p) => <option key={p} value={p}>{pretty(p)}</option>)}
            </select>
          </label>
        ) : null}
        <label className={label}>Region
          <select name="region" defaultValue={v.region} className={field} required>
            <option value="">Choose</option>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className={label}>Town or city<input name="city" defaultValue={v.city} className={field} maxLength={80} required /></label>
        <label className={label}>Neighbourhood or area<input name="neighbourhood" defaultValue={v.neighbourhood} className={field} maxLength={80} /></label>
        <label className={`${label} sm:col-span-2`}>Tell us about it
          <textarea name="description" defaultValue={v.description} rows={5} maxLength={2000} className={field} placeholder="Number of bedrooms, size of the plot, condition, anything that matters. Please do not write the exact street address or any codes." />
        </label>
      </fieldset>

      <fieldset>
        <legend className="mb-2 font-display text-3xl">Your agreement</legend>
        <div className="rounded-md border border-line bg-ivory-deep p-5 text-sm">
          <p className="font-medium">What we do with your details</p>
          <p className="mt-2 text-charcoal-soft">We keep your name, phone number, email and the property details you give here. Our team uses them to assess the property and to contact you. They are seen only by the staff who need them, and they are not shown on the website. Nothing is published without your agreement. To see, correct or remove your details, contact us using the details at the bottom of this page.</p>
        </div>
        <label className="mt-4 flex items-start gap-3 text-sm">
          <input type="checkbox" name="consent" value="yes" defaultChecked={v.consent === "yes"} className="mt-1 h-5 w-5" />
          <span>{CONSENT_TEXT}</span>
        </label>
      </fieldset>

      <p className="text-sm text-charcoal-soft">You do not need to send documents now. If we take the property on, our team will tell you which documents to bring or send.</p>
      <button disabled={pending} className={btn}>{pending ? "Sending" : "Send my details"}</button>
    </form>
  );
}
