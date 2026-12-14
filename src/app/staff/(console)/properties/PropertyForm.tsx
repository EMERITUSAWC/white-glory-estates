"use client";

import { useActionState, useState } from "react";
import { CATEGORIES, FURNISHING, PROPERTY_TYPES, REGIONS, RENT_PERIODS } from "@/lib/property/constants";
import { currencyOptionLabel } from "@/lib/locale";
import { LISTING_TYPES } from "@/lib/property/lifecycle";
import { btn, field, label } from "@/components/ui";
import type { FormState } from "./actions";

const pretty = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export function PropertyForm({
  action,
  initial,
  agents,
  submitLabel,
  currencies,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  initial: Record<string, string>;
  agents: { userId: string; name: string }[];
  submitLabel: string;
  currencies: string[];
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const v = { ...initial, ...(state?.values ?? {}) };
  const [category, setCategory] = useState(v.category || "residential");
  const [listing, setListing] = useState(v.listingType || "sale");
  const types = PROPERTY_TYPES[category as keyof typeof PROPERTY_TYPES] ?? [];
  // Re-key the fields when the server sends values back, so the form shows what was typed instead of resetting.
  const k = state?.values ? JSON.stringify(state.values).length : 0;

  return (
    <form action={run} key={k} className="space-y-8" noValidate>
      {/* The version the page was opened with. Taken from the page, not the last answer, so a successful save moves it on. */}
      {initial.version ? <input type="hidden" name="version" value={initial.version} readOnly /> : null}
      {state?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{state.error}</p> : null}
      {state?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{state.ok}</p> : null}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-2xl font-display">The property</legend>
        <label className={`${label} sm:col-span-2`}>Title
          <input name="title" defaultValue={v.title} className={field} maxLength={140} required />
        </label>
        <label className={label}>Category
          <select name="category" value={category} onChange={(e) => setCategory(e.target.value)} className={field}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{pretty(c)}</option>)}
          </select>
        </label>
        <label className={label}>Property type
          <select name="propertyType" defaultValue={types.some((t) => t.value === v.propertyType) ? v.propertyType : types[0]?.value} key={category} className={field}>
            {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label className={label}>For
          <select name="listingType" value={listing} onChange={(e) => setListing(e.target.value)} className={field}>
            {LISTING_TYPES.map((t) => <option key={t} value={t}>{t === "sale" ? "Sale" : t === "rent" ? "Rent" : "Lease"}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className={label}>Asking price
            <input name="price" inputMode="decimal" defaultValue={v.price} className={field} placeholder="e.g. 2500000" />
          </label>
          <label className={label}>Currency
            <select name="currency" defaultValue={v.currency || currencies[0]} className={field}>{currencies.map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}</select>
          </label>
        </div>
        {listing !== "sale" ? (
          <label className={label}>Rent is paid per
            <select name="rentPeriod" defaultValue={v.rentPeriod} className={field}>
              <option value="">Choose</option>
              {RENT_PERIODS.map((p) => <option key={p} value={p}>{pretty(p)}</option>)}
            </select>
          </label>
        ) : null}
        <label className={`${label} sm:col-span-2`}>Description
          <textarea name="description" defaultValue={v.description} rows={6} className={field} />
          <span className="mt-1 block text-xs text-charcoal-soft">At least 30 characters before it can be published.</span>
        </label>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-2xl font-display">Location</legend>
        <label className={label}>Region
          <select name="region" defaultValue={v.region} className={field}>
            <option value="">Choose</option>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className={label}>City or town<input name="city" defaultValue={v.city} className={field} /></label>
        <label className={label}>Neighbourhood<input name="neighbourhood" defaultValue={v.neighbourhood} className={field} /></label>
        <label className={label}>Street or landmark
          <input name="addressLine" defaultValue={v.addressLine} className={field} />
          <span className="mt-1 block text-xs text-charcoal-soft">Internal. It is not shown on the public site.</span>
        </label>
        <label className={label}>Latitude
          <input name="latitude" defaultValue={v.latitude} inputMode="decimal" placeholder="5.6037" className={field} />
        </label>
        <label className={label}>Longitude
          <input name="longitude" defaultValue={v.longitude} inputMode="decimal" placeholder="-0.1870" className={field} />
          <span className="mt-1 block text-xs text-charcoal-soft">Optional. The public map shows only the area, to about 1 km, never the exact spot.</span>
        </label>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 text-2xl font-display">Specifications</legend>
        {category !== "land" ? (
          <>
            <label className={label}>Bedrooms<input name="bedrooms" type="number" min={0} defaultValue={v.bedrooms} className={field} /></label>
            <label className={label}>Bathrooms<input name="bathrooms" type="number" min={0} defaultValue={v.bathrooms} className={field} /></label>
            <label className={label}>Parking spaces<input name="parkingSpaces" type="number" min={0} defaultValue={v.parkingSpaces} className={field} /></label>
            <label className={label}>Building size (sq m)<input name="buildingSizeSqm" type="number" min={0} defaultValue={v.buildingSizeSqm} className={field} /></label>
            <label className={label}>Furnishing
              <select name="furnishing" defaultValue={v.furnishing} className={field}>
                <option value="">Not stated</option>
                {FURNISHING.map((f) => <option key={f} value={f}>{pretty(f)}</option>)}
              </select>
            </label>
          </>
        ) : null}
        <label className={label}>Land size (sq m)<input name="landSizeSqm" type="number" min={0} defaultValue={v.landSizeSqm} className={field} /></label>
        <label className={`${label} sm:col-span-3`}>Features
          <input name="features" defaultValue={v.features} className={field} placeholder="Separate with commas, e.g. Borehole, Security fence, Generator house" />
        </label>
      </fieldset>

      {category === "land" ? (
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-2xl font-display">Land details</legend>
          <label className={label}>Plot dimensions<input name="plotDimensions" defaultValue={v.plotDimensions} className={field} placeholder="e.g. 70 ft by 100 ft" /></label>
          <label className={label}>Land use<input name="landUse" defaultValue={v.landUse} className={field} /></label>
          <label className={label}>Road access<input name="roadAccess" defaultValue={v.roadAccess} className={field} /></label>
          <label className={label}>Utilities available<input name="utilities" defaultValue={v.utilities} className={field} /></label>
          <label className={label}>Type of title or tenure, as stated by the owner<input name="titleType" defaultValue={v.titleType} className={field} /></label>
          <p className="self-end text-xs text-charcoal-soft">This is what the owner says. It is not a verification. Verification is recorded separately by the Property Verification team.</p>
        </fieldset>
      ) : null}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-2xl font-display">Agent</legend>
        <label className={label}>Responsible agent
          <select name="agentUserId" defaultValue={v.agentUserId} className={field}>
            <option value="">Not assigned</option>
            {agents.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
          </select>
        </label>
      </fieldset>

      <button disabled={pending} className={btn}>{pending ? "Saving" : submitLabel}</button>
    </form>
  );
}
