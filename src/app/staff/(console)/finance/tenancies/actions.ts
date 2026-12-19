"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { PAYMENT_METHODS, parseMoney } from "@/lib/finance/constants";
import { RENT_PERIODS } from "@/lib/property/constants";
import { defaultCurrency, isCurrency, type Currency } from "@/lib/locale";
import { createTenancy, endTenancy, recordRentPayment, renewTenancy, TenancyError, voidRentPayment } from "@/lib/tenancy/service";

export type TenancyState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const values = (f: FormData) => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).slice(0, 1000)])) as Record<string, string>;
const months = (f: FormData) => {
  const raw = text(f, "advanceMonths");
  return raw === "" ? 0 : Number(raw);
};
function fail(e: unknown, v?: Record<string, string>): TenancyState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", values: v };
  if (e instanceof TenancyError) return { error: e.message, values: v };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", values: v };
}
const refresh = () => {
  revalidatePath("/staff/finance/tenancies");
  revalidatePath("/staff/finance");
};

export async function createTenancyAction(_: TenancyState, f: FormData): Promise<TenancyState> {
  const v = values(f);
  const rentMinor = parseMoney(text(f, "rent"));
  if (!rentMinor) return { error: "Enter the rent, for example 3500.", values: v };
  const period = text(f, "rentPeriod");
  if (!RENT_PERIODS.includes(period as never)) return { error: "Say whether the rent is per month, quarter or year.", values: v };
  if (!Number.isInteger(months(f))) return { error: "Enter the months of advance rent as a whole number.", values: v };
  try {
    const t = await createTenancy(db, await actor(), {
      propertyId: text(f, "propertyId"),
      tenantName: text(f, "tenantName"),
      tenantPhone: text(f, "tenantPhone"),
      tenantEmail: text(f, "tenantEmail"),
      startDate: text(f, "startDate"),
      endDate: text(f, "endDate"),
      rentMinor,
      currency: isCurrency(text(f, "currency")) ? (text(f, "currency") as Currency) : defaultCurrency(),
      rentPeriod: period as (typeof RENT_PERIODS)[number],
      advanceMonths: months(f),
      notes: text(f, "notes"),
    });
    refresh();
    return { ok: `Tenancy ${t.reference} recorded.` };
  } catch (e) {
    return fail(e, v);
  }
}

export async function endTenancyAction(id: string, _: TenancyState, f: FormData): Promise<TenancyState> {
  try {
    await endTenancy(db, await actor(), id, { endedOn: text(f, "endedOn"), reason: text(f, "reason") });
    refresh();
    return { ok: "Tenancy ended." };
  } catch (e) {
    return fail(e, values(f));
  }
}

export async function renewTenancyAction(id: string, _: TenancyState, f: FormData): Promise<TenancyState> {
  const rentMinor = parseMoney(text(f, "rent"));
  if (!rentMinor) return { error: "Enter the new rent.", values: values(f) };
  if (!Number.isInteger(months(f))) return { error: "Enter the months of advance rent as a whole number.", values: values(f) };
  try {
    const t = await renewTenancy(db, await actor(), id, { endDate: text(f, "endDate"), rentMinor, advanceMonths: months(f) });
    refresh();
    return { ok: `Renewed as ${t.reference}, running to ${t.endDate}.` };
  } catch (e) {
    return fail(e, values(f));
  }
}

export async function recordRentAction(id: string, today: string, _: TenancyState, f: FormData): Promise<TenancyState> {
  const amountMinor = parseMoney(text(f, "amount"));
  if (!amountMinor) return { error: "Enter the amount received.", values: values(f) };
  const method = text(f, "method");
  if (!PAYMENT_METHODS.includes(method as never)) return { error: "Choose how it was paid.", values: values(f) };
  try {
    await recordRentPayment(db, await actor(), id, { amountMinor, monthsCovered: Number(text(f, "months")), receivedOn: text(f, "receivedOn"), method: method as (typeof PAYMENT_METHODS)[number], reference: text(f, "reference") }, today);
    refresh();
    return { ok: "Rent recorded." };
  } catch (e) {
    return fail(e, values(f));
  }
}

export async function voidRentAction(paymentId: string, _: TenancyState, f: FormData): Promise<TenancyState> {
  try {
    await voidRentPayment(db, await actor(), paymentId, text(f, "reason"));
    refresh();
    return { ok: "Payment voided." };
  } catch (e) {
    return fail(e, values(f));
  }
}
