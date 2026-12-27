import type { Localized } from "../types/mews";
import { getLang, LOCALE } from "./lang.ts";

const locale = () => LOCALE[getLang()];

export function loc(value: Localized | null | undefined, fallback = ""): string {
  if (!value) return fallback;
  const order =
    getLang() === "en"
      ? ["en-US", "en-GB", "en", "fr-FR", "fr"]
      : ["fr-FR", "fr", "en-US", "en-GB", "en"];
  for (const k of order) {
    const v = value[k];
    if (v) return v;
  }
  return Object.values(value)[0] || fallback;
}

const regionCache = new Map<string, Intl.DisplayNames>();
export function regionName(code: string): string {
  const loc = locale();
  let dn = regionCache.get(loc);
  if (!dn) {
    dn = new Intl.DisplayNames([loc], { type: "region" });
    regionCache.set(loc, dn);
  }
  try {
    return dn.of(code) ?? code;
  } catch {
    return code;
  }
}

// Currency formatters cached by locale + ISO currency + decimals.
const numCache = new Map<string, Intl.NumberFormat>();
const moneyFmt = (currency: string, decimals: number, localeOverride?: string) => {
  const code = (currency || "USD").toUpperCase();

  const formatLocale = localeOverride ?? (code === "USD" ? "en-US" : locale());
  const key = `${formatLocale}:${code}:${decimals}`;
  let f = numCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(formatLocale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    numCache.set(key, f);
  }
  return f;
};

// Generic ISO-4217 formatter. Default decimal behavior preserves the existing UI:
// whole values omit cents, fractional values show two.
export function money(
  value: number | null | undefined,
  currency: string,
  opts?: { decimals?: 0 | 2; locale?: string },
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const d = opts?.decimals ?? (Number.isInteger(value) ? 0 : 2);
  try {
    return moneyFmt(currency, d, opts?.locale).format(value);
  } catch {
    return `${currency} ${value.toFixed(d)}`;
  }
}

export function eur(value: number | null | undefined, opts?: { decimals?: 0 | 2 }): string {
  return money(value, "EUR", opts);
}

export function toUtc(date: string): string {
  if (!date) return date;
  return /T/.test(date) ? date : `${date}T00:00:00Z`;
}

const propertyUtcCache = new Map<string, Intl.DateTimeFormat>();
const getPropertyUtcFormatter = (timeZone: string) => {
  let f = propertyUtcCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    propertyUtcCache.set(timeZone, f);
  }
  return f;
};
export function toPropertyUtc(date: string, timeZone = "America/New_York"): string {
  if (!date || /T/.test(date)) return date;
  const guess = Date.parse(`${date}T00:00:00Z`);
  const parts = getPropertyUtcFormatter(timeZone).formatToParts(new Date(guess));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const representedAsUtc = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
  return new Date(guess - (representedAsUtc - guess)).toISOString();
}

export function nights(start: string, end: string): number {
  const a = Date.parse(toUtc(start));
  const b = Date.parse(toUtc(end));
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

const dateCache = new Map<string, Intl.DateTimeFormat>();
const dateFmtFor = (
  opts: Intl.DateTimeFormatOptions,
  tag: string,
  localeOverride?: string,
) => {
  const formatLocale = localeOverride ?? locale();
  const key = `${formatLocale}:${tag}`;
  let f = dateCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(formatLocale, { ...opts, timeZone: "UTC" });
    dateCache.set(key, f);
  }
  return f;
};

export function fmtDate(date: string, opts?: { locale?: string }): string {
  const t = Date.parse(toUtc(date));
  return Number.isNaN(t)
    ? date
    : dateFmtFor(
      { day: "numeric", month: "short", year: "numeric" },
      "short",
      opts?.locale,
    ).format(new Date(t));
}

export function fmtMonthDay(date: string, opts?: { locale?: string }): string {
  const t = Date.parse(toUtc(date));
  return Number.isNaN(t)
    ? date
    : dateFmtFor(
      { day: "numeric", month: "short" },
      "month-day",
      opts?.locale,
    ).format(new Date(t));
}

export function fmtDateLong(date: string, opts?: { locale?: string }): string {
  const t = Date.parse(toUtc(date));
  return Number.isNaN(t)
    ? date
    : dateFmtFor(
      { weekday: "long", day: "numeric", month: "long" },
      "long",
      opts?.locale,
    ).format(new Date(t));
}

export function imgUrl(baseUrl: string | undefined, imageId: string | null | undefined, width = 900): string | null {
  if (!imageId) return null;
  if (/^(?:https?:)?\/\//i.test(imageId) || /^(?:data|blob):/i.test(imageId)) {
    return imageId;
  }
  if (!baseUrl) return null;
  return `${baseUrl}/${imageId}?width=${width}`;
}

// yyyy-mm-dd du jour (en UTC) + ajout de N jours — pour les valeurs par défaut du sélecteur.
export function isoDay(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
