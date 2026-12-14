"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, parseMoney, parsePercentToBp } from "@/lib/finance/constants";
import { FinanceError, recordDeal, recordExpense, recordPayment, recordPayout, voidDeal, voidExpense, voidPayment, voidPayout } from "@/lib/finance/service";
import { defaultCurrency, isCurrency, type Currency } from "@/lib/locale";

export type FinState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function fail(e: unknown, values?: Record<string, string>): FinState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", values };
  if (e instanceof FinanceError) return { error: e.message, values };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", values };
}
const values = (f: FormData) => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v).slice(0, 600)])) as Record<string, string>;
const refresh = (dealId?: string) => {
  revalidatePath("/staff/finance");
  revalidatePath("/staff/finance/deals");
  revalidatePath("/staff/finance/expenses");
  revalidatePath("/staff/my-commissions");
  if (dealId) revalidatePath(`/staff/finance/deals/${dealId}`);
};

export async function recordDealAction(_: FinState, f: FormData): Promise<FinState> {
  const v = values(f);
  const valueMinor = parseMoney(text(f, "value"));
  if (!valueMinor) return { error: "Enter the value of the deal, for example 850000.", values: v };
  const basis = text(f, "basis") === "fixed" ? "fixed" : "percent";
  const rateBp = basis === "percent" ? parsePercentToBp(text(f, "rate")) : null;
  const fixedMinor = basis === "fixed" ? parseMoney(text(f, "fixed")) : null;
  if (basis === "percent" && !rateBp) return { error: "Enter the commission rate as a percentage, for example 5.", values: v };
  if (basis === "fixed" && !fixedMinor) return { error: "Enter the commission amount, for example 12000.", values: v };
  const splits: { userId: string; shareBp: number }[] = [];
  for (const [k, raw] of f.entries()) {
    if (!k.startsWith("split_") || typeof raw !== "string" || raw.trim() === "") continue;
    const bp = parsePercentToBp(raw);
    if (!bp) return { error: "Each share must be a percentage between 0.01 and 100.", values: v };
    splits.push({ userId: k.slice(6), shareBp: bp });
  }
  let id: string;
  try {
    ({ id } = await recordDeal(db, await actor(), { propertyId: text(f, "propertyId"), enquiryId: text(f, "enquiryId") || null, clientName: text(f, "clientName"), valueMinor, dealDate: text(f, "dealDate"), basis, rateBp, fixedMinor, splits, notes: text(f, "notes") }));
  } catch (e) {
    return fail(e, v);
  }
  refresh();
  redirect(`/staff/finance/deals/${id}`);
}

export async function recordPaymentAction(dealId: string, _: FinState, f: FormData): Promise<FinState> {
  const v = values(f);
  const amountMinor = parseMoney(text(f, "amount"));
  if (!amountMinor) return { error: "Enter the amount received, for example 5000.", values: v };
  const method = text(f, "method");
  if (!PAYMENT_METHODS.includes(method as never)) return { error: "Choose how it was paid.", values: v };
  try {
    await recordPayment(db, await actor(), { dealId, amountMinor, receivedOn: text(f, "date"), method: method as never, reference: text(f, "reference") });
    refresh(dealId);
    return { ok: "Payment recorded." };
  } catch (e) {
    return fail(e, v);
  }
}

export async function recordPayoutAction(dealId: string, _: FinState, f: FormData): Promise<FinState> {
  const v = values(f);
  const amountMinor = parseMoney(text(f, "amount"));
  if (!amountMinor) return { error: "Enter the amount paid out, for example 3000.", values: v };
  const method = text(f, "method");
  if (!PAYMENT_METHODS.includes(method as never)) return { error: "Choose how it was paid.", values: v };
  try {
    await recordPayout(db, await actor(), { dealId, userId: text(f, "userId"), amountMinor, paidOn: text(f, "date"), method: method as never, reference: text(f, "reference") });
    refresh(dealId);
    return { ok: "Payout recorded." };
  } catch (e) {
    return fail(e, v);
  }
}

export async function voidAction(kind: "deal" | "payment" | "payout" | "expense", id: string, dealId: string | null, _: FinState, f: FormData): Promise<FinState> {
  const why = text(f, "reason");
  try {
    const a = await actor();
    if (kind === "deal") await voidDeal(db, a, id, why);
    else if (kind === "payment") await voidPayment(db, a, id, why);
    else if (kind === "payout") await voidPayout(db, a, id, why);
    else await voidExpense(db, a, id, why);
    refresh(dealId ?? undefined);
    return { ok: "Voided. The record is kept with your reason." };
  } catch (e) {
    return fail(e, { reason: why });
  }
}

export async function recordExpenseAction(_: FinState, f: FormData): Promise<FinState> {
  const v = values(f);
  const amountMinor = parseMoney(text(f, "amount"));
  if (!amountMinor) return { error: "Enter the amount, for example 250.", values: v };
  const category = text(f, "category");
  if (!EXPENSE_CATEGORIES.includes(category as never)) return { error: "Choose a category.", values: v };
  try {
    await recordExpense(db, await actor(), { category: category as never, amountMinor, currency: isCurrency(text(f, "currency")) ? (text(f, "currency") as Currency) : defaultCurrency(), spentOn: text(f, "date"), description: text(f, "description"), propertyId: null });
    refresh();
    return { ok: "Expense recorded.", values: { date: v.date, category: v.category, currency: v.currency } };
  } catch (e) {
    return fail(e, v);
  }
}
