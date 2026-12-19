"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { RENT_PERIODS } from "@/lib/property/constants";
import { currencyOptionLabel } from "@/lib/locale";
import { createTenancyAction, endTenancyAction, recordRentAction, renewTenancyAction, voidRentAction, type TenancyState } from "./actions";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/finance/constants";

const msg = (s: TenancyState) =>
  s?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p> : null;
const keyOf = (s: TenancyState) => (s?.ok ? "ok" + s.ok.length : s?.values ? "e" + JSON.stringify(s.values).length : "0");
const PERIOD_WORD: Record<string, string> = { month: "Per month", quarter: "Per quarter", year: "Per year" };

export function NewTenancyForm({ properties, currencies, today }: { properties: { id: string; reference: string; title: string }[]; currencies: string[]; today: string }) {
  const [state, run, pending] = useActionState(createTenancyAction, undefined);
  const v = state?.error ? (state.values ?? {}) : {};
  if (properties.length === 0) return <p className="text-sm text-charcoal-soft">No property is marked rented or leased yet. Mark the property as rented or leased first, then record the tenancy here.</p>;
  return (
    <form action={run} key={keyOf(state)} className="space-y-3" noValidate>
      {msg(state)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${label} sm:col-span-2`}>Property
          <select name="propertyId" defaultValue={v.propertyId || properties[0].id} className={field}>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.reference} {p.title}</option>)}
          </select>
        </label>
        <label className={label}>Tenant&rsquo;s full name<input name="tenantName" defaultValue={v.tenantName} maxLength={100} className={field} required /></label>
        <label className={label}>Tenant&rsquo;s phone<input name="tenantPhone" defaultValue={v.tenantPhone} inputMode="tel" className={field} /></label>
        <label className={label}>Tenant&rsquo;s email<input name="tenantEmail" type="email" defaultValue={v.tenantEmail} className={field} /></label>
        <label className={label}>Months of rent paid up front<input name="advanceMonths" defaultValue={v.advanceMonths || "0"} inputMode="numeric" className={field} /></label>
        <label className={label}>Starts<input name="startDate" type="date" defaultValue={v.startDate || today} className={field} required /></label>
        <label className={label}>Ends<input name="endDate" type="date" defaultValue={v.endDate} className={field} required /></label>
        <label className={label}>Rent<input name="rent" defaultValue={v.rent} inputMode="decimal" className={field} required /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>Currency<select name="currency" defaultValue={v.currency || currencies[0]} className={field}>{currencies.map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}</select></label>
          <label className={label}>Paid<select name="rentPeriod" defaultValue={v.rentPeriod || "month"} className={field}>{RENT_PERIODS.map((p) => <option key={p} value={p}>{PERIOD_WORD[p]}</option>)}</select></label>
        </div>
        <label className={`${label} sm:col-span-2`}>Notes (internal)<textarea name="notes" defaultValue={v.notes} maxLength={1000} rows={2} className={field} /></label>
      </div>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Record tenancy"}</button>
    </form>
  );
}

export function RenewForm({ id, suggestedEnd, currentRent }: { id: string; suggestedEnd: string; currentRent: string }) {
  const [state, run, pending] = useActionState(renewTenancyAction.bind(null, id), undefined);
  const v = state?.error ? (state.values ?? {}) : {};
  if (state?.ok) return msg(state);
  return (
    <form action={run} className="flex flex-wrap items-end gap-2" noValidate>
      {msg(state)}
      <label className="text-xs">New end date<input name="endDate" type="date" defaultValue={v.endDate || suggestedEnd} className={`${field} mt-1`} required /></label>
      <label className="text-xs">New rent<input name="rent" defaultValue={v.rent || currentRent} inputMode="decimal" className={`${field} mt-1 w-32`} required /></label>
      <label className="text-xs">Months paid up front<input name="advanceMonths" defaultValue={v.advanceMonths || "0"} inputMode="numeric" className={`${field} mt-1 w-24`} /></label>
      <button disabled={pending} className={btnQuiet}>{pending ? "Saving" : "Renew"}</button>
    </form>
  );
}

export function EndForm({ id, today }: { id: string; today: string }) {
  const [state, run, pending] = useActionState(endTenancyAction.bind(null, id), undefined);
  const v = state?.error ? (state.values ?? {}) : {};
  if (state?.ok) return msg(state);
  return (
    <form action={run} className="flex flex-wrap items-end gap-2" noValidate>
      {msg(state)}
      <label className="text-xs">Ended on<input name="endedOn" type="date" defaultValue={v.endedOn || today} className={`${field} mt-1`} required /></label>
      <label className="text-xs">Why<input name="reason" defaultValue={v.reason} maxLength={300} placeholder="Tenant moved out" className={`${field} mt-1 w-56`} required /></label>
      <button disabled={pending} className={btnQuiet}>{pending ? "Saving" : "End tenancy"}</button>
    </form>
  );
}

export function RentForm({ id, today, monthlyHint }: { id: string; today: string; monthlyHint: string }) {
  const [state, run, pending] = useActionState(recordRentAction.bind(null, id, today), undefined);
  const v = state?.error ? (state.values ?? {}) : {};
  if (state?.ok) return msg(state);
  return (
    <form action={run} className="flex flex-wrap items-end gap-2" noValidate>
      {msg(state)}
      <label className="text-xs">Rent received<input name="amount" defaultValue={v.amount || monthlyHint} inputMode="decimal" className={`${field} mt-1 w-32`} required /></label>
      <label className="text-xs">Months it pays for<input name="months" defaultValue={v.months || "1"} inputMode="numeric" className={`${field} mt-1 w-20`} required /></label>
      <label className="text-xs">Received on<input name="receivedOn" type="date" defaultValue={v.receivedOn || today} max={today} className={`${field} mt-1`} required /></label>
      <label className="text-xs">Paid by<select name="method" defaultValue={v.method || "mobile_money"} className={`${field} mt-1`}>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}</select></label>
      <label className="text-xs">Reference<input name="reference" defaultValue={v.reference} maxLength={80} className={`${field} mt-1 w-36`} /></label>
      <button disabled={pending} className={btnQuiet}>{pending ? "Saving" : "Record rent"}</button>
    </form>
  );
}

export function VoidRentForm({ paymentId }: { paymentId: string }) {
  const [state, run, pending] = useActionState(voidRentAction.bind(null, paymentId), undefined);
  if (state?.ok) return msg(state);
  return (
    <form action={run} className="inline-flex flex-wrap items-end gap-2" noValidate>
      {msg(state)}
      <input name="reason" maxLength={300} placeholder="Why void it" aria-label="Why void it" className={`${field} mt-0 w-44 py-1 text-xs`} required />
      <button disabled={pending} className="text-xs underline underline-offset-4">{pending ? "Saving" : "Void"}</button>
    </form>
  );
}
