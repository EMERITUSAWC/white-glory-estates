import { describe, expect, it } from "vitest";
import {
  PROPERTY_STATUSES,
  archiveSection,
  canTransition,
  isPubliclyVisible,
  isRemovedFromActiveListings,
  requiredPermission,
  terminalStatusFor,
} from "@/lib/property/lifecycle";

describe("property lifecycle rules", () => {
  it("knows all eleven statuses from the brief", () => {
    expect([...PROPERTY_STATUSES].sort()).toEqual(
      ["archived", "available", "draft", "expired", "pending_approval", "rented", "leased", "reserved", "sold", "under_negotiation", "withdrawn"].sort(),
    );
  });

  it("sale listings can only become Sold, rent only Rented, lease only Leased", () => {
    expect(terminalStatusFor("sale")).toBe("sold");
    expect(terminalStatusFor("rent")).toBe("rented");
    expect(terminalStatusFor("lease")).toBe("leased");
    expect(canTransition("available", "sold", "sale")).toBe(true);
    expect(canTransition("available", "sold", "rent")).toBe(false);
    expect(canTransition("available", "rented", "sale")).toBe(false);
    expect(canTransition("under_negotiation", "leased", "lease")).toBe(true);
  });

  it("does not let a draft jump straight to Sold", () => {
    expect(canTransition("draft", "sold", "sale")).toBe(false);
    expect(canTransition("pending_approval", "sold", "sale")).toBe(false);
  });

  it("allows restoring archived records but not the same status twice", () => {
    expect(canTransition("sold", "available", "sale")).toBe(true);
    expect(canTransition("withdrawn", "draft", "sale")).toBe(true);
    expect(canTransition("available", "available", "sale")).toBe(false);
  });

  it("maps archive statuses to the four archive sections", () => {
    expect(archiveSection("sold")).toBe("sold");
    expect(archiveSection("rented")).toBe("rented");
    expect(archiveSection("leased")).toBe("leased");
    expect(archiveSection("withdrawn")).toBe("withdrawn");
    expect(archiveSection("available")).toBeNull();
  });

  it("removes terminal statuses from active listings but keeps the page public", () => {
    for (const s of ["sold", "rented", "leased", "withdrawn", "archived", "expired"] as const) expect(isRemovedFromActiveListings(s)).toBe(true);
    for (const s of ["available", "reserved", "under_negotiation"] as const) expect(isRemovedFromActiveListings(s)).toBe(false);
    // sold/rented/leased pages stay online with a label (SEO record is kept)
    expect(isPubliclyVisible("sold")).toBe(true);
    expect(isPubliclyVisible("draft")).toBe(false);
    expect(isPubliclyVisible("withdrawn")).toBe(false);
    expect(isPubliclyVisible("pending_approval")).toBe(false);
  });

  it("asks for the right permission per kind of change", () => {
    expect(requiredPermission("draft", "pending_approval")).toBe("property.edit");
    expect(requiredPermission("pending_approval", "available")).toBe("property.publish");
    expect(requiredPermission("available", "draft")).toBe("property.publish");
    expect(requiredPermission("available", "reserved")).toBe("property.edit");
    expect(requiredPermission("available", "sold")).toBe("property.archive");
    expect(requiredPermission("available", "withdrawn")).toBe("property.archive");
    expect(requiredPermission("sold", "available")).toBe("property.restore");
    expect(requiredPermission("archived", "draft")).toBe("property.restore");
  });
});
