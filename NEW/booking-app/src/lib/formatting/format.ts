export function toUtc(date: string): string {
  if (!date) return date;
  return /T/.test(date) ? date : `${date}T00:00:00Z`;
}

const propertyUtcFmtCache = new Map<string, Intl.DateTimeFormat>();
function getPropertyUtcFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = propertyUtcFmtCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    propertyUtcFmtCache.set(timeZone, fmt);
  }
  return fmt;
}

/** Converts a property-local YYYY-MM-DD date to its UTC midnight ISO timestamp (DST-aware). */
export function toPropertyUtc(date: string, timeZone = "America/New_York"): string {
  if (!date || /T/.test(date)) return date;
  const guess = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(guess)) return date;
  const parts = getPropertyUtcFormatter(timeZone).formatToParts(new Date(guess));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const representedAsUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  return new Date(guess - (representedAsUtc - guess)).toISOString();
}

export function nights(start: string, end: string): number {
  const a = Date.parse(toUtc(start));
  const b = Date.parse(toUtc(end));
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function fmtDate(value: string): string {
  if (!value) return "";
  const date = new Date(toUtc(value));
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function money(
  amount: number | null | undefined,
  currency = "USD",
  opts: { decimals?: number } = {},
): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  const decimals = opts.decimals ?? 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(decimals)}`;
  }
}

export function loc(map: Record<string, string> | null | undefined, fallback = ""): string {
  if (!map || typeof map !== "object") return fallback;
  return (
    map["en-US"] ??
    map["en-GB"] ??
    map.en ??
    Object.values(map).find((value) => typeof value === "string" && value.trim().length > 0) ??
    fallback
  );
}

export function imgUrl(
  baseUrl: string | null | undefined,
  imageId: string | null | undefined,
  width = 1200,
): string | null {
  if (!imageId || typeof imageId !== "string") return null;
  const trimmed = imageId.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (!baseUrl) return null;
  const base = baseUrl.replace(/\/$/, "");
  return `${base}/image/${encodeURIComponent(trimmed)}/${width}x0`;
}
