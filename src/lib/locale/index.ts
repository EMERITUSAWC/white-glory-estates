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

/**
 * Every currency the database can store. Amounts are always kept as hundredths of the main unit
 * (pesewas, cents, kobo), whatever the currency, and never converted into each other.
 * Which of these the agency offers is APP_CURRENCIES (see enabledCurrencies).
 */
export const CURRENCIES = ["GHS", "USD", "GBP", "EUR", "NGN", "KES", "ZAR", "XOF"] as const;
export type Currency = (typeof CURRENCIES)[number];

/** `shownDigits` is how many decimals people expect to see; storage is always hundredths. */
export type CurrencyInfo = { code: string; symbol: string; name: string; plural: string; shownDigits: number };

export const CURRENCY_INFO: Record<Currency, CurrencyInfo> = {
  GHS: { code: "GHS", symbol: "GH₵", name: "Ghana cedi", plural: "Ghana cedis", shownDigits: 2 },
  USD: { code: "USD", symbol: "US$", name: "US dollar", plural: "US dollars", shownDigits: 2 },
  GBP: { code: "GBP", symbol: "£", name: "Pound sterling", plural: "Pounds sterling", shownDigits: 2 },
  EUR: { code: "EUR", symbol: "€", name: "Euro", plural: "Euros", shownDigits: 2 },
  NGN: { code: "NGN", symbol: "₦", name: "Nigerian naira", plural: "Nigerian naira", shownDigits: 2 },
  KES: { code: "KES", symbol: "KSh", name: "Kenyan shilling", plural: "Kenyan shillings", shownDigits: 2 },
  ZAR: { code: "ZAR", symbol: "R", name: "South African rand", plural: "South African rand", shownDigits: 2 },
  XOF: { code: "XOF", symbol: "CFA", name: "West African CFA franc", plural: "West African CFA francs", shownDigits: 0 },
};

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);
}

export function currencyInfo(code: string): CurrencyInfo {
  return isCurrency(code) ? CURRENCY_INFO[code] : { code, symbol: `${code} `, name: code, plural: code, shownDigits: 2 };
}

/**
 * The currencies the agency offers, from APP_CURRENCIES ("GHS,USD" by default). The first is the default.
 * Unknown codes are ignored, and if nothing valid is left the default list is used.
 */
export function enabledCurrencies(env: Env = processEnv()): Currency[] {
  const list = (env.APP_CURRENCIES ?? "").split(",").map((c) => c.trim().toUpperCase()).filter(isCurrency);
  const unique = [...new Set(list)];
  return unique.length ? unique : ["GHS", "USD"];
}

export const defaultCurrency = (env: Env = processEnv()): Currency => enabledCurrencies(env)[0];

/** The offered currencies, plus the record's own if it is no longer offered, so editing an older record never changes its currency. */
export function currenciesFor(current: string | null | undefined, env: Env = processEnv()): Currency[] {
  const list = enabledCurrencies(env);
  return isCurrency(current) && !list.includes(current) ? [...list, current] : list;
}

/** "GH₵ (Ghana cedis)", for currency pickers. */
export const currencyOptionLabel = (c: string) => `${currencyInfo(c).symbol.trim()} (${currencyInfo(c).plural})`;

/**
 * Formats stored hundredths with the currency's own symbol.
 * `fixed` shows every decimal people expect (finance pages); otherwise trailing zeros are dropped (listings).
 */
export function formatMinor(minor: number, currency: string, opts: { fixed?: boolean; locale?: string } = {}): string {
  const info = currencyInfo(currency);
  const major = minor / 100;
  const text = major.toLocaleString(opts.locale ?? localeSettings().locale, {
    minimumFractionDigits: opts.fixed ? info.shownDigits : 0,
    maximumFractionDigits: info.shownDigits,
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
