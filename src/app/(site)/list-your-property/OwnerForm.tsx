"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { CATEGORIES, PROPERTY_TYPES, REGIONS, RENT_PERIODS } from "@/lib/property/constants";
import { currencyOptionLabel } from "@/lib/locale";
import { LISTING_TYPES } from "@/lib/property/lifecycle";
import { CONSENT_TEXT, RELATIONSHIPS, RELATIONSHIP_LABELS } from "@/lib/submission/constants";
import type { OwnerFormLabels } from "./labels";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";
import { btn, field, label } from "@/components/ui";
import { submitOwnerForm } from "./actions";
import { TurnstileBox } from "@/components/site/TurnstileBox";

const pretty = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export function OwnerForm({ currencies, labels: L, turnstileSiteKey }: { currencies: string[]; labels: OwnerFormLabels; turnstileSiteKey?: string | null }) {
  const [state, run, pending] = useActionState(submitOwnerForm, undefined);
  const tr = useT();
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
        <h2 className="text-3xl text-forest-800">{L.doneTitle}</h2>
        <p className="mt-3">{L.doneLead} {state.done.emailed ? L.doneEmailed : L.doneNotEmailed}</p>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-md border border-line bg-white p-4">
            <dt className="text-sm text-charcoal-soft">{L.reference}</dt>
            <dd className="mt-1 font-mono text-2xl tracking-wide">{state.done.reference}</dd>
          </div>
          <div className="rounded-md border border-line bg-white p-4">
            <dt className="text-sm text-charcoal-soft">{L.code}</dt>
            <dd className="mt-1 font-mono text-2xl tracking-wide">{state.done.accessCode}</dd>
          </div>
        </dl>
        <p className="mt-5 text-sm">{L.keep}</p>
        <p className="mt-4"><Link className={btn} href={`/list-your-property/track?ref=${state.done.reference}`}>{L.track}</Link></p>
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
        <legend className="mb-2 font-display text-3xl">{L.aboutYou}</legend>
        <label className={label}>{L.fullName}<input name="ownerName" defaultValue={v.ownerName} className={field} autoComplete="name" maxLength={100} required /></label>
        <label className={label}>{L.phone}
          <input name="ownerPhone" defaultValue={v.ownerPhone} className={field} inputMode="tel" autoComplete="tel" placeholder="024 123 4567" required />
          <span className="mt-1 block text-xs text-charcoal-soft">{L.phoneHint}</span>
        </label>
        <label className={label}>{L.email}<input name="ownerEmail" type="email" defaultValue={v.ownerEmail} className={field} autoComplete="email" /></label>
        <label className={label}>{L.connection}
          <select name="relationship" defaultValue={v.relationship || "owner"} className={field}>
            {RELATIONSHIPS.map((r) => <option key={r} value={r}>{L.relationships[r] ?? RELATIONSHIP_LABELS[r]}</option>)}
          </select>
        </label>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-display text-3xl">{L.property}</legend>
        <label className={label}>{L.want}
          <select name="listingType" value={listing} onChange={(e) => setListing(e.target.value)} className={field}>
            {LISTING_TYPES.map((t) => <option key={t} value={t}>{t === "sale" ? L.sell : t === "rent" ? L.rentOut : L.leaseIt}</option>)}
          </select>
        </label>
        <label className={label}>{L.kind}
          <select name="category" value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{L.categories[c] ?? pretty(c)}</option>)}
          </select>
        </label>
        <label className={label}>{L.type}
          <select name="propertyType" key={category} defaultValue={types.some((t) => t.value === v.propertyType) ? v.propertyType : types[0]?.value} className={field}>
            {types.map((pt) => <option key={pt.value} value={pt.value}>{tr(`type.${pt.value}` as MessageKey)}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className={label}>{L.price}
            <input name="expectedPrice" inputMode="decimal" defaultValue={v.expectedPrice} className={field} placeholder={L.optional} />
          </label>
          <label className={label}>{L.currency}
            <select name="currency" defaultValue={v.currency || currencies[0]} className={field}>{currencies.map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}</select>
          </label>
        </div>
        {listing === "rent" ? (
          <label className={label}>{L.rentPer}
            <select name="rentPeriod" defaultValue={v.rentPeriod} className={field}>
              <option value="">{L.choose}</option>
              {RENT_PERIODS.map((p) => <option key={p} value={p}>{L[p as "month" | "quarter" | "year"] ?? pretty(p)}</option>)}
            </select>
          </label>
        ) : null}
        <label className={label}>{L.region}
          <select name="region" defaultValue={v.region} className={field} required>
            <option value="">{L.choose}</option>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className={label}>{L.city}<input name="city" defaultValue={v.city} className={field} maxLength={80} required /></label>
        <label className={label}>{L.area}<input name="neighbourhood" defaultValue={v.neighbourhood} className={field} maxLength={80} /></label>
        <label className={`${label} sm:col-span-2`}>{L.tell}
          <textarea name="description" defaultValue={v.description} rows={5} maxLength={2000} className={field} placeholder={L.tellHint} />
        </label>
      </fieldset>

      <fieldset>
        <legend className="mb-2 font-display text-3xl">{L.agreement}</legend>
        {L.showLegalNote ? <p className="mb-3 text-sm text-charcoal-soft">{L.legalNote}</p> : null}
        <div className="rounded-md border border-line bg-ivory-deep p-5 text-sm">
          <p className="font-medium">What we do with your details</p>
          <p className="mt-2 text-charcoal-soft">We keep your name, phone number, email and the property details you give here. Our team uses them to assess the property and to contact you. They are seen only by the staff who need them, and they are not shown on the website. Nothing is published without your agreement. To see, correct or remove your details, contact us using the details at the bottom of this page.</p>
        </div>
        <label className="mt-4 flex items-start gap-3 text-sm">
          <input type="checkbox" name="consent" value="yes" defaultChecked={v.consent === "yes"} className="mt-1 h-5 w-5" />
          <span>{CONSENT_TEXT}</span>
        </label>
      </fieldset>

      <p className="text-sm text-charcoal-soft">{L.noDocs}</p>
      <TurnstileBox siteKey={turnstileSiteKey} action="list_property" resetKey={state} />
      <button disabled={pending} className={btn}>{pending ? L.sending : L.send}</button>
    </form>
  );
}
