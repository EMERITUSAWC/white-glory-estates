/**
 * One place for language, time zone and money formatting.
 *
 * Times are always stored in UTC. They are shown, and typed in forms, in the agency's time zone
 * (APP_TIME_ZONE, default Africa/Accra). Money is stored as whole minor units (pesewas, cents)
 * and is never converted between currencies.
 */

export const DEFAULT_LOCALE = "en-GB";
export const DEFAULT_TIME_ZONE = "Africa/Accra";

type Env = Record<string, string | undefined>;

function validLocale(v: string | undefined): string | null {
  if (!v) return null;
  try {
    return Intl.getCanonicalLocales(v)[0] ?? null;
  } catch {
    return null;
  }
}

function validTimeZone(v: string | undefined): string | null {
  if (!v) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return v;
  } catch {
    return null;
  }
}

const processEnv = (): Env => (typeof process !== "undefined" && process.env ? process.env : {});
let cache: { key: string; value: { locale: string; timeZone: string } } | null = null;

/** The agency's locale and time zone. A bad value in the environment falls back to the default rather than breaking pages. */
export function localeSettings(env: Env = processEnv()) {
  const key = `${env.APP_LOCALE ?? ""}|${env.APP_TIME_ZONE ?? ""}`;
  if (cache?.key === key) return cache.value;
  const value = {
    locale: validLocale(env.APP_LOCALE) ?? DEFAULT_LOCALE,
    timeZone: validTimeZone(env.APP_TIME_ZONE) ?? DEFAULT_TIME_ZONE,
  };
  cache = { key, value };
  return value;
}

/** "Africa/Accra" becomes "Accra time", "America/New_York" becomes "New York time". */
export function timeZoneLabel(timeZone = localeSettings().timeZone): string {
  if (timeZone === "UTC" || timeZone === "Etc/UTC") return "UTC";
  const city = timeZone.split("/").pop() ?? timeZone;
  return `${city.replace(/_/g, " ")} time`;
}

// ---------------------------------------------------------------- currencies

export type CurrencyInfo = { code: string; symbol: string; name: string; minorDigits: number };

/**
 * Display details for each currency. Adding one here does not let it be stored:
 * the database `currency` type and CURRENCIES in property/constants.ts decide that.
 */
export const CURRENCY_INFO: Record<string, CurrencyInfo> = {
  GHS: { code: "GHS", symbol: "GH₵", name: "Ghana cedi", minorDigits: 2 },
  USD: { code: "USD", symbol: "US$", name: "US dollar", minorDigits: 2 },
  GBP: { code: "GBP", symbol: "£", name: "Pound sterling", minorDigits: 2 },
  EUR: { code: "EUR", symbol: "€", name: "Euro", minorDigits: 2 },
  NGN: { code: "NGN", symbol: "₦", name: "Nigerian naira", minorDigits: 2 },
  KES: { code: "KES", symbol: "KSh", name: "Kenyan shilling", minorDigits: 2 },
  ZAR: { code: "ZAR", symbol: "R", name: "South African rand", minorDigits: 2 },
  XOF: { code: "XOF", symbol: "CFA", name: "West African CFA franc", minorDigits: 0 },
};

export function currencyInfo(code: string): CurrencyInfo {
  return CURRENCY_INFO[code] ?? { code, symbol: `${code} `, name: code, minorDigits: 2 };
}

/**
 * Formats whole minor units with the currency's own symbol.
 * `fixed` shows every minor digit (finance pages); otherwise trailing zeros are dropped (listings).
 */
export function formatMinor(minor: number, currency: string, opts: { fixed?: boolean; locale?: string } = {}): string {
  const info = currencyInfo(currency);
  const major = minor / 10 ** info.minorDigits;
  const text = major.toLocaleString(opts.locale ?? localeSettings().locale, {
    minimumFractionDigits: opts.fixed ? info.minorDigits : 0,
    maximumFractionDigits: info.minorDigits,
  });
  return `${info.symbol}${text}`;
}

// ---------------------------------------------------------------- numbers and dates

export function formatNumber(n: number, locale = localeSettings().locale): string {
  return n.toLocaleString(locale);
}

const DATE_STYLES = {
  /** 14 December 2026 */
  long: { day: "numeric", month: "long", year: "numeric" },
  /** 14 Dec 2026 */
  short: { day: "numeric", month: "short", year: "numeric" },
  /** 14 Dec 2026, 16:30 */
  shortTime: { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" },
  /** 14 Dec, 16:30 */
  dayTime: { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
  /** Mon 14 Dec, 16:30 */
  weekdayTime: { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
  /** Mon 14 Dec 2026, 16:30 */
  weekdayYearTime: { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" },
  /** 14 Dec 2026, 16:30 (locale's own medium style) */
  medium: { dateStyle: "medium", timeStyle: "short" },
  /** December 2026 */
  month: { month: "long", year: "numeric" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type DateStyle = keyof typeof DATE_STYLES;

/** Formats an instant in the agency's time zone. */
export function formatDate(d: Date | string, style: DateStyle = "long", opts: { timeZone?: string; locale?: string } = {}): string {
  const s = localeSettings();
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString(opts.locale ?? s.locale, { ...DATE_STYLES[style], timeZone: opts.timeZone ?? s.timeZone });
}

/**
 * Formats a calendar date with no time ("2026-12-14"). It is the same day everywhere,
 * so it is shown at midday UTC to stay on that day in every time zone.
 */
export function formatCalendarDate(ymd: string, style: "long" | "short" = "long", locale = localeSettings().locale): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString(locale, { ...DATE_STYLES[style], timeZone: "UTC" });
}

/** "2026-12" becomes "December 2026". */
export function formatMonth(ym: string, locale = localeSettings().locale): string {
  return new Date(`${ym}-01T12:00:00Z`).toLocaleDateString(locale, { ...DATE_STYLES.month, timeZone: "UTC" });
}

// ---------------------------------------------------------------- time zone arithmetic

/** Milliseconds the zone is ahead of UTC at that instant (Accra 0, Lagos +3,600,000). */
export function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  const whole = instant.getTime() - (instant.getTime() % 1000);
  return asUtc - whole;
}

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Turns a time typed into a datetime-local box ("2026-12-14T16:30"), read as wall-clock time
 * in the agency's zone, into the UTC instant to store. Returns null for anything else.
 * In a daylight-saving gap the time is moved forward by the gap; in an overlap the earlier time is used.
 */
export function localInputToUtc(value: string, timeZone = localeSettings().timeZone): Date | null {
  const m = LOCAL_INPUT.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || check.getUTCHours() !== h || check.getUTCMinutes() !== mi) return null;
  const DAY = 86_400_000;
  const before = wall - zoneOffsetMs(new Date(wall - DAY), timeZone);
  const after = wall - zoneOffsetMs(new Date(wall + DAY), timeZone);
  const fits = (t: number) => utcToLocalInput(new Date(t), timeZone) === value;
  const valid = [before, after].filter(fits);
  // Overlap: both fit, take the earlier. Gap: neither fits, use the offset from before the change, which lands after the gap.
  return new Date(valid.length ? Math.min(...valid) : before);
}

/** The reverse: a UTC instant as "YYYY-MM-DDTHH:mm" in the agency's zone, for filling a datetime-local box. */
export function utcToLocalInput(instant: Date, timeZone = localeSettings().timeZone): string {
  const shifted = new Date(instant.getTime() + zoneOffsetMs(instant, timeZone));
  return shifted.toISOString().slice(0, 16);
}
