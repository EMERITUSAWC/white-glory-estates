import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { PermissionDenied } from "@/lib/rbac/access";
import { submitProperty, type SubmissionInput } from "@/lib/submission/service";
import { possibleDuplicates } from "@/lib/submission/duplicates";
import { changeStatus, createProperty } from "@/lib/property/service";
import { addFakePhoto, makeEmployee } from "./helpers";

// Each test works in its own made-up town, so other tests' rows never match.
const town = () => `Dup${randomUUID().slice(0, 8)}`;
let n = 0;
function phone() {
  n += 1;
  return `020${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`.slice(0, 10);
}
async function submit(over: Partial<SubmissionInput>) {
  n += 1;
  return submitProperty(db, {
    ownerName: "Kofi Boateng", ownerPhone: phone(), ownerEmail: "kofi@example.com", relationship: "owner",
    listingType: "sale", category: "residential", propertyType: "house", region: "Greater Accra", city: "Accra",
    neighbourhood: "Labone", expectedPrice: 2_000_000, currency: "GHS", description: "Three bedroom house with a small garden.", consent: true,
    ...over,
  }, { ip: `10.77.${Math.floor(n / 250)}.${n % 250}` });
}

let admin: { userId: string };
beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
});

describe("possible duplicate submissions", () => {
  it("flags the same owner phone, and never matches itself", async () => {
    const city = town();
    const p = phone();
    const a = await submit({ city, ownerPhone: p });
    const b = await submit({ city: town(), ownerPhone: p, propertyType: "apartment" });
    const hints = await possibleDuplicates(db, admin, a.id);
    expect(hints.map((h) => h.id)).toEqual([b.id]);
    expect(hints[0].reasons).toContain("Same owner phone number");
    expect(hints.some((h) => h.id === a.id)).toBe(false);
  });

  it("flags the same kind of property in the same area, and says when the price is close", async () => {
    const city = town();
    const a = await submit({ city, expectedPrice: 2_000_000 });
    const close = await submit({ city, expectedPrice: 2_200_000 });
    const far = await submit({ city, expectedPrice: 5_000_000 });
    await submit({ city, propertyType: "apartment" }); // different kind: not flagged
    await submit({ city, neighbourhood: "Osu" }); // different neighbourhood: not flagged
    const hints = await possibleDuplicates(db, admin, a.id);
    const byId = new Map(hints.map((h) => [h.id, h]));
    expect([...byId.keys()].sort()).toEqual([close.id, far.id].sort());
    expect(byId.get(close.id)!.reasons).toEqual(["Same kind of property, same area, close price"]);
    expect(byId.get(far.id)!.reasons).toEqual(["Same kind of property in the same area"]);
  });

  it("flags a live listing of the same kind in the same area at a close price", async () => {
    const city = town();
    const p = await createProperty(db, admin, {
      title: `Labone house ${city}`, description: "A bright family house in a quiet street with a garden and easy road access.",
      category: "residential", propertyType: "house", listingType: "sale", priceMinor: 210_000_000, region: "Greater Accra", city, neighbourhood: "Labone",
    });
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    const a = await submit({ city, expectedPrice: 2_000_000 });
    const hints = await possibleDuplicates(db, admin, a.id);
    expect(hints).toEqual([expect.objectContaining({ kind: "property", id: p.id, reasons: ["A listing of the same kind in the same area at a close price"] })]);
    const cheaper = await submit({ city, expectedPrice: 900_000 });
    expect((await possibleDuplicates(db, admin, cheaper.id)).filter((h) => h.kind === "property")).toEqual([]);
  });

  it("needs permission to see submissions", async () => {
    const a = await submit({ city: town() });
    const marketing = { userId: (await makeEmployee("marketing")).id };
    await expect(possibleDuplicates(db, marketing, a.id)).rejects.toBeInstanceOf(PermissionDenied);
  });
});
