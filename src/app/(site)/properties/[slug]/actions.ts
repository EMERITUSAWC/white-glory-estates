"use server";

import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { properties } from "@/db/schema";
import { currentCustomerId } from "@/lib/auth/cookies";
import { EnquiryError, submitEnquiry } from "@/lib/enquiry/service";
import { checkHuman, TURNSTILE_FIELD } from "@/lib/security/turnstile";

export type EnquiryFormState = { error?: string; values?: Record<string, string>; done?: { reference: string } } | undefined;

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const TOO_QUICK = "Please take a moment to check your details, then send the form again.";

async function ip() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

export async function sendEnquiry(_: EnquiryFormState, f: FormData): Promise<EnquiryFormState> {
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (typeof v === "string" && !["website", "t", TURNSTILE_FIELD].includes(k)) values[k] = v.slice(0, 2100);

  const started = Number(text(f, "t"));
  if (text(f, "website") !== "" || !Number.isFinite(started) || Date.now() - started < 4000) return { error: TOO_QUICK, values };
  const human = await checkHuman(f, await ip(), "enquiry");
  if (human) return { error: human, values };

  try {
    // The page only knows the public reference, so the property is found from it. The service then checks it is publicly visible.
    const [p] = await db.select({ id: properties.id }).from(properties).where(eq(properties.reference, text(f, "propertyReference").toUpperCase().slice(0, 30)));
    if (!p) return { error: "This property is no longer available to enquire about.", values };
    const r = await submitEnquiry(
      db,
      {
        propertyId: p.id,
        name: text(f, "name"),
        phone: text(f, "phone"),
        email: text(f, "email"),
        message: text(f, "message"),
        preferredContact: text(f, "preferredContact") as "phone",
        consent: f.get("consent") === "yes" ? true : (false as unknown as true),
      },
      { ip: await ip(), customerUserId: await currentCustomerId() },
    );
    return { done: { reference: r.reference } };
  } catch (e) {
    if (e instanceof EnquiryError) return { error: e.message, values };
    console.error(e);
    return { error: "Something went wrong and nothing was sent. Please try again in a moment.", values };
  }
}
