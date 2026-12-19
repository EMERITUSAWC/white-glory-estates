"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentCustomerId } from "@/lib/auth/cookies";
import { CustomerError } from "@/lib/customer/service";
import { saveSearch, stopSearch, stopSearchByToken } from "@/lib/customer/alerts";
import { parsePublicFilter } from "@/lib/property/public";
import { t } from "@/lib/i18n";

export type AlertState = { ok?: string; error?: string } | undefined;

/** Saves the search on the page the customer is looking at. `query` is that page's own search address, read the same way the page reads it. */
export async function saveSearchAction(query: string, _: AlertState): Promise<AlertState> {
  const userId = await currentCustomerId();
  if (!userId) return { error: t("alerts.signIn") };
  const raw = Object.fromEntries(new URLSearchParams(query.slice(0, 1000)));
  try {
    await saveSearch(db, userId, parsePublicFilter(raw));
    revalidatePath("/account");
    return { ok: t("alerts.saved") };
  } catch (e) {
    if (e instanceof CustomerError) return { error: e.message };
    console.error(e);
    return { error: "Something went wrong. Nothing was saved." };
  }
}

export async function stopAlertAction(id: string) {
  const userId = await currentCustomerId();
  if (!userId) return;
  await stopSearch(db, userId, id);
  revalidatePath("/account");
}

export async function stopByTokenAction(token: string, _: AlertState): Promise<AlertState> {
  await stopSearchByToken(db, token);
  return { ok: t("alerts.stoppedDone") };
}
