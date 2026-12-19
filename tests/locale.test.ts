import { describe, expect, it } from "vitest";
import {
  enabledCurrencies, formatCalendarDate, formatDate, formatMinor, formatMonth, localeSettings, localInputToUtc, timeZoneLabel, utcToLocalInput,
} from "@/lib/locale";
import { formatMoney } from "@/lib/finance/constants";
import { formatPrice } from "@/lib/property/constants";
import { parsePublicFilter } from "@/lib/property/public";

describe("locale settings", () => {
  it("defaults to UK English and Accra time", () => {
    expect(localeSettings({})).toEqual({ locale: "en-GB", timeZone: "Africa/Accra" });
  });
  it("accepts a valid locale and zone and ignores bad ones", () => {
    expect(localeSettings({ APP_LOCALE: "fr-CI", APP_TIME_ZONE: "Africa/Abidjan" })).toEqual({ locale: "fr-CI", timeZone: "Africa/Abidjan" });
    expect(localeSettings({ APP_LOCALE: "not a locale!!", APP_TIME_ZONE: "Mars/Base" })).toEqual({ locale: "en-GB", timeZone: "Africa/Accra" });
  });
  it("names the zone in plain words", () => {
    expect(timeZoneLabel("Africa/Accra")).toBe("Accra time");
    expect(timeZoneLabel("America/New_York")).toBe("New York time");
    expect(timeZoneLabel("UTC")).toBe("UTC");
  });
});

describe("money", () => {
  it("keeps the existing formats exactly", () => {
    expect(formatMoney(120_000_000, "GHS")).toBe("GH₵1,200,000.00");
    expect(formatMoney(5_000, "USD")).toBe("US$50.00");
    expect(formatPrice(150_050, "USD")).toBe("US$1,500.5");
    expect(formatPrice(250_000_000, "GHS")).toBe("GH₵2,500,000");
  });
  it("shows CFA francs with no decimals, still stored in hundredths", () => {
    expect(formatMinor(150_000, "XOF", { locale: "en-GB" })).toBe("CFA1,500");
    expect(formatMinor(150_050, "XOF", { locale: "en-GB", fixed: true })).toBe("CFA1,501");
  });
  it("offers the currencies the agency chose, GHS first by default", () => {
    expect(enabledCurrencies({})).toEqual(["GHS", "USD"]);
    expect(enabledCurrencies({ APP_CURRENCIES: "ngn, usd, NGN, FAKE" })).toEqual(["NGN", "USD"]);
    expect(enabledCurrencies({ APP_CURRENCIES: "FAKE" })).toEqual(["GHS", "USD"]);
  });
  it("shows an unknown currency by its code rather than guessing", () => {
    expect(formatMinor(1_000, "ABC", { locale: "en-GB" })).toBe("ABC 10");
  });
});

describe("dates", () => {
  const instant = new Date("2026-12-14T23:30:00Z");
  it("formats in the agency zone", () => {
    expect(formatDate(instant, "long", { locale: "en-GB", timeZone: "Africa/Accra" })).toBe("14 December 2026");
    expect(formatDate(instant, "long", { locale: "en-GB", timeZone: "Africa/Nairobi" })).toBe("15 December 2026");
  });
  it("keeps calendar dates and months on the same day everywhere", () => {
    expect(formatCalendarDate("2026-12-14", "long", "en-GB")).toBe("14 December 2026");
    expect(formatMonth("2026-12", "en-GB")).toBe("December 2026");
  });
});

describe("typed times to UTC", () => {
  it("reads datetime-local values as clock time in the zone", () => {
    expect(localInputToUtc("2026-12-14T16:30", "Africa/Accra")?.toISOString()).toBe("2026-12-14T16:30:00.000Z");
    expect(localInputToUtc("2026-12-14T16:30", "Africa/Lagos")?.toISOString()).toBe("2026-12-14T15:30:00.000Z");
    expect(localInputToUtc("2026-12-14T16:30", "Africa/Nairobi")?.toISOString()).toBe("2026-12-14T13:30:00.000Z");
    expect(localInputToUtc("2026-07-01T09:00", "Europe/London")?.toISOString()).toBe("2026-07-01T08:00:00.000Z");
  });
  it("handles clock changes: the earlier time in an overlap, forward across a gap", () => {
    expect(localInputToUtc("2026-10-25T01:30", "Europe/London")?.toISOString()).toBe("2026-10-25T00:30:00.000Z");
    expect(localInputToUtc("2027-03-28T01:30", "Europe/London")?.toISOString()).toBe("2027-03-28T01:30:00.000Z");
  });
  it("refuses impossible or badly shaped values", () => {
    expect(localInputToUtc("2026-02-30T10:00", "Africa/Accra")).toBeNull();
    expect(localInputToUtc("2026-12-14 16:30", "Africa/Accra")).toBeNull();
    expect(localInputToUtc("", "Africa/Accra")).toBeNull();
  });
  it("round-trips back to the form value", () => {
    for (const tz of ["Africa/Accra", "Africa/Lagos", "Africa/Nairobi", "Europe/London", "America/New_York"]) {
      const t = localInputToUtc("2026-12-14T16:30", tz)!;
      expect(utcToLocalInput(t, tz)).toBe("2026-12-14T16:30");
    }
  });
});

describe("search by currency", () => {
  it("accepts any stored currency in the address, in any case, and ignores others", () => {
    expect(parsePublicFilter({ currency: "ngn" }).currency).toBe("NGN");
    expect(parsePublicFilter({ currency: "XOF" }).currency).toBe("XOF");
    expect(parsePublicFilter({ currency: "BTC" }).currency).toBeUndefined();
  });
});
