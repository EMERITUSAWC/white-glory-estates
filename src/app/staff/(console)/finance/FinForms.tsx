"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { EXPENSE_CATEGORIES, EXPENSE_LABELS, PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "@/lib/finance/constants";
import { recordDealAction, recordExpenseAction, recordPaymentAction, recordPayoutAction, voidAction, type FinState } from "./actions";
import { currencyOptionLabel } from "@/lib/locale";

const msg = (s: FinState) =>
  s?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p> : null;
const keyOf = (s: FinState) => (s?.ok ? "ok" + (s.values ? JSON.stringify(s.values).length : 0) : s?.values ? "e" + JSON.stringify(s.values).length : "0");

export type StaffOption = { userId: string; name: string };

export function DealForm({ property, staff, defaultAgent, defaultDate, defaultValue, currency, kindWord }: { property: { id: string; reference: string; title: string }; staff: StaffOption[]; defaultAgent: string | null; defaultDate: string; defaultValue: string; currency: string; kindWord: string }) {
  const [state, run, pending] = useActionState(recordDealAction, undefined);
  const v = state?.values ?? {};
  return (
    <form action={run} key={keyOf(state)} className="mt-6 space-y-5" noValidate>
      {msg(state)}
      <input type="hidden" name="propertyId" value={property.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Client (the {kindWord === "sale" ? "buyer" : "tenant"}) full name<input name="clientName" defaultValue={v.clientName} maxLength={100} className={field} required /></label>
        <label className={label}>Deal date<input name="dealDate" type="date" defaultValue={v.dealDate || defaultDate} className={field} required /></label>
        <label className={label}>{kindWord === "sale" ? "Sale price" : "Rent agreed"} ({currency})<input name="value" defaultValue={v.value || defaultValue} inputMode="decimal" className={field} required /></label>
        <label className={label}>Commission is
          <select name="basis" defaultValue={v.basis || "percent"} className={field}>
            <option value="percent">A percentage of the value</option>
            <option value="fixed">A fixed amount</option>
          </select>
        </label>
        <label className={label}>Rate, if a percentage (for example 5)<input name="rate" defaultValue={v.rate} inputMode="decimal" className={field} /></label>
        <label className={label}>Amount, if fixed ({currency})<input name="fixed" defaultValue={v.fixed} inputMode="decimal" className={field} /></label>
      </div>
      <fieldset className="rounded-md border border-line bg-white p-4">
        <legend className="px-1 text-sm font-medium">Who shares the commission? The shares must add up to 100%.</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {staff.map((s) => (
            <label key={s.userId} className="flex items-center justify-between gap-3 text-sm">
              <span>{s.name}</span>
              <span className="flex items-center gap-1"><input name={`split_${s.userId}`} defaultValue={v[`split_${s.userId}`] ?? (defaultAgent === s.userId ? "100" : "")} inputMode="decimal" className="w-20 rounded-md border border-line px-2 py-1.5 text-right" aria-label={`Share for ${s.name}, percent`} />%</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className={label}>Notes (optional)<textarea name="notes" defaultValue={v.notes} rows={3} maxLength={1000} className={field} /></label>
      <p className="text-sm text-charcoal-soft">This is for {property.reference}, {property.title}. Money is recorded separately as it is received.</p>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Record deal"}</button>
    </form>
  );
}

export function PaymentForm({ dealId, today }: { dealId: string; today: string }) {
  const [state, run, pending] = useActionState(recordPaymentAction.bind(null, dealId), undefined);
  const v = state?.values ?? {};
  return (
    <form action={run} key={keyOf(state)} className="space-y-3" noValidate>
      {msg(state)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Amount received<input name="amount" defaultValue={v.amount} inputMode="decimal" className={field} required /></label>
        <label className={label}>Date received<input name="date" type="date" defaultValue={v.date || today} className={field} required /></label>
        <label className={label}>How<select name="method" defaultValue={v.method || "bank_transfer"} className={field}>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}</select></label>
        <label className={label}>Receipt or transfer reference<input name="reference" defaultValue={v.reference} maxLength={80} className={field} /></label>
      </div>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Record payment"}</button>
    </form>
  );
}

export function PayoutForm({ dealId, today, people }: { dealId: string; today: string; people: StaffOption[] }) {
  const [state, run, pending] = useActionState(recordPayoutAction.bind(null, dealId), undefined);
  const v = state?.values ?? {};
  return (
    <form action={run} key={keyOf(state)} className="space-y-3" noValidate>
      {msg(state)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Pay to<select name="userId" defaultValue={v.userId} className={field}>{people.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}</select></label>
        <label className={label}>Amount<input name="amount" defaultValue={v.amount} inputMode="decimal" className={field} required /></label>
        <label className={label}>Date paid<input name="date" type="date" defaultValue={v.date || today} className={field} required /></label>
        <label className={label}>How<select name="method" defaultValue={v.method || "mobile_money"} className={field}>{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}</select></label>
        <label className={`${label} sm:col-span-2`}>Reference<input name="reference" defaultValue={v.reference} maxLength={80} className={field} /></label>
      </div>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Record payout"}</button>
    </form>
  );
}

export function VoidForm({ kind, id, dealId, what }: { kind: "deal" | "payment" | "payout" | "expense"; id: string; dealId: string | null; what: string }) {
  const [state, run, pending] = useActionState(voidAction.bind(null, kind, id, dealId), undefined);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer underline underline-offset-4">Void {what}</summary>
      <form action={run} key={keyOf(state)} className="mt-2 space-y-2" noValidate>
        {msg(state)}
        <label className={label}>Why is it being voided?<input name="reason" defaultValue={state?.values?.reason} maxLength={500} className={field} required /></label>
        <p className="text-xs text-charcoal-soft">The record stays on file, marked voided, with this reason.</p>
        <button disabled={pending} className={`${btnQuiet} border-danger/50 text-danger`}>{pending ? "Voiding" : `Void ${what}`}</button>
      </form>
    </details>
  );
}

export function ExpenseForm({ today, currencies }: { today: string; currencies: string[] }) {
  const [state, run, pending] = useActionState(recordExpenseAction, undefined);
  const v = state?.values ?? {};
  return (
    <form action={run} key={keyOf(state)} className="space-y-3" noValidate>
      {msg(state)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Category<select name="category" defaultValue={v.category || "marketing"} className={field}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_LABELS[c]}</option>)}</select></label>
        <label className={label}>Date<input name="date" type="date" defaultValue={v.date || today} className={field} required /></label>
        <label className={label}>Amount<input name="amount" defaultValue={state?.error ? v.amount : ""} inputMode="decimal" className={field} required /></label>
        <label className={label}>Currency<select name="currency" defaultValue={v.currency || currencies[0]} className={field}>{currencies.map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}</select></label>
        <label className={`${label} sm:col-span-2`}>What it was for<input name="description" defaultValue={state?.error ? v.description : ""} maxLength={300} className={field} required /></label>
      </div>
      <button disabled={pending} className={btn}>{pending ? "Saving" : "Record expense"}</button>
    </form>
  );
}
