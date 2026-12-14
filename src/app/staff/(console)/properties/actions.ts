"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { assignAgent, changeStatus, createProperty, PropertyError, setFeatured, updateProperty, type PropertyInput } from "@/lib/property/service";
import { PROPERTY_STATUSES, type PropertyStatus } from "@/lib/property/lifecycle";
import { defaultCurrency } from "@/lib/locale";

export type FormState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}

function fail(e: unknown, values?: Record<string, string>): FormState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", values };
  if (e instanceof PropertyError) return { error: e.message, values };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", values };
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => {
  const v = text(f, k);
  return v === "" ? null : Number.isFinite(Number(v)) ? Math.round(Number(v)) : null;
};

/** A map coordinate typed by staff. Empty means none; anything that is not a number is passed on so the check can reject it. */
function coord(f: FormData, key: string): number | null {
  const v = text(f, key).replace(",", ".");
  return v === "" ? null : Number(v);
}

function readProperty(f: FormData): PropertyInput & { agentUserId: string | null } {
  const priceText = text(f, "price").replace(/[,\s]/g, "");
  const price = priceText === "" ? null : Math.round(Number(priceText) * 100);
  return {
    title: text(f, "title"),
    description: text(f, "description"),
    category: text(f, "category") as PropertyInput["category"],
    propertyType: text(f, "propertyType"),
    listingType: text(f, "listingType") as PropertyInput["listingType"],
    priceMinor: price !== null && Number.isFinite(price) ? price : null,
    currency: (text(f, "currency") || defaultCurrency()) as PropertyInput["currency"],
    rentPeriod: (text(f, "rentPeriod") || null) as PropertyInput["rentPeriod"],
    region: text(f, "region") as PropertyInput["region"],
    city: text(f, "city"),
    neighbourhood: text(f, "neighbourhood"),
    addressLine: text(f, "addressLine"),
    latitude: coord(f, "latitude"),
    longitude: coord(f, "longitude"),
    bedrooms: int(f, "bedrooms"),
    bathrooms: int(f, "bathrooms"),
    parkingSpaces: int(f, "parkingSpaces"),
    buildingSizeSqm: int(f, "buildingSizeSqm"),
    landSizeSqm: int(f, "landSizeSqm"),
    furnishing: (text(f, "furnishing") || null) as PropertyInput["furnishing"],
    features: text(f, "features").split(/[\n,]/).map((x) => x.trim()).filter(Boolean),
    landDetails: Object.fromEntries(
      ["plotDimensions", "landUse", "roadAccess", "utilities", "titleType"].map((k) => [k, text(f, k)]).filter(([, v]) => v),
    ),
    agentUserId: text(f, "agentUserId") || null,
  };
}

const raw = (f: FormData) => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

export async function createPropertyAction(_: FormState, f: FormData): Promise<FormState> {
  const a = await actor();
  let id: string;
  try {
    id = (await createProperty(db, a, readProperty(f))).id;
  } catch (e) {
    return fail(e, raw(f));
  }
  revalidatePath("/staff/properties");
  redirect(`/staff/properties/${id}?created=1`);
}

export async function updatePropertyAction(id: string, _: FormState, f: FormData): Promise<FormState> {
  const a = await actor();
  try {
    const { agentUserId, ...rest } = readProperty(f);
    await updateProperty(db, a, id, rest, { expectedVersion: text(f, "version") || undefined });
    if (f.has("agentUserId")) await assignAgent(db, a, id, agentUserId);
  } catch (e) {
    return fail(e, raw(f));
  }
  revalidatePath(`/staff/properties/${id}`);
  return { ok: "Saved.", values: raw(f) };
}

export async function changeStatusAction(id: string, _: FormState, f: FormData): Promise<FormState> {
  const a = await actor();
  const to = text(f, "to") as PropertyStatus;
  if (!PROPERTY_STATUSES.includes(to)) return { error: "Choose a status.", values: raw(f) };
  try {
    await changeStatus(db, a, id, { to, reason: text(f, "reason"), transactionDate: text(f, "transactionDate") || undefined, agentUserId: text(f, "agentUserId") || undefined });
  } catch (e) {
    return fail(e, raw(f));
  }
  revalidatePath("/staff/properties");
  revalidatePath(`/staff/properties/${id}`);
  return { ok: "Status updated.", values: {} };
}

export async function featureAction(id: string, featured: boolean): Promise<void> {
  const a = await actor();
  try {
    await setFeatured(db, a, id, featured);
  } catch (e) {
    console.error(e);
  }
  revalidatePath(`/staff/properties/${id}`);
}
