"use server";

import { headers } from "next/headers";
import { db } from "@/db/client";
import { SubmissionError, submitProperty, trackSubmission, type SubmissionInput } from "@/lib/submission/service";
import { channelLive } from "@/lib/notify/providers";
import { defaultCurrency } from "@/lib/locale";
import { formatDate } from "@/lib/locale";
import { checkHuman, TURNSTILE_FIELD } from "@/lib/security/turnstile";

export type OwnerFormState =
  | { error?: string; values?: Record<string, string>; done?: { reference: string; accessCode: string; emailed: boolean } }
  | undefined;

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function ip() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

const TOO_QUICK = "Please take a moment to check your details, then send the form again.";

export async function submitOwnerForm(_: OwnerFormState, f: FormData): Promise<OwnerFormState> {
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (typeof v === "string" && !["website", "t", TURNSTILE_FIELD].includes(k)) values[k] = v.slice(0, 2100);

  // Two quiet traps for scripts: a field people cannot see, and a form that was sent faster than a person could fill it.
  const started = Number(text(f, "t"));
  if (text(f, "website") !== "" || !Number.isFinite(started) || Date.now() - started < 4000) return { error: TOO_QUICK, values };
  const human = await checkHuman(f, await ip(), "list_property");
  if (human) return { error: human, values };

  const price = text(f, "expectedPrice").replace(/[,\s]/g, "");
  const input = {
    ownerName: text(f, "ownerName"),
    ownerPhone: text(f, "ownerPhone"),
    ownerEmail: text(f, "ownerEmail"),
    relationship: text(f, "relationship"),
    listingType: text(f, "listingType"),
    category: text(f, "category"),
    propertyType: text(f, "propertyType"),
    region: text(f, "region"),
    city: text(f, "city"),
    neighbourhood: text(f, "neighbourhood"),
    expectedPrice: price === "" ? null : Number(price),
    currency: text(f, "currency") || defaultCurrency(),
    rentPeriod: text(f, "rentPeriod") || null,
    description: text(f, "description"),
    consent: f.get("consent") === "yes",
  } as unknown as SubmissionInput;
  if (price !== "" && !Number.isFinite(Number(price))) return { error: "Enter the price as a number, for example 850000.", values };

  try {
    const r = await submitProperty(db, input, { ip: await ip() });
    return { done: { reference: r.reference, accessCode: r.accessCode, emailed: text(f, "ownerEmail") !== "" && channelLive("email") } };
  } catch (e) {
    if (e instanceof SubmissionError) return { error: e.message, values };
    console.error(e);
    return { error: "Something went wrong and nothing was sent. Please try again in a moment.", values };
  }
}

type Tracked = Awaited<ReturnType<typeof trackSubmission>>;
export type TrackState =
  | { error?: string; values?: { reference: string }; result?: Omit<Tracked, "steps"> & { receivedText: string; steps: (Tracked["steps"][number] & { atText: string })[] } }
  | undefined;

export async function trackOwnerForm(_: TrackState, f: FormData): Promise<TrackState> {
  const reference = text(f, "reference").slice(0, 30);
  try {
    const r = await trackSubmission(db, reference, text(f, "code").slice(0, 30), { ip: await ip() });
    // Dates are written out here, in the agency's time zone, because the form runs in the browser.
    return { result: { ...r, receivedText: formatDate(r.receivedAt, "long"), steps: r.steps.map((s) => ({ ...s, atText: formatDate(s.at, "long") })) }, values: { reference } };
  } catch (e) {
    if (e instanceof SubmissionError) return { error: e.message, values: { reference } };
    console.error(e);
    return { error: "Something went wrong. Please try again in a moment.", values: { reference } };
  }
}
