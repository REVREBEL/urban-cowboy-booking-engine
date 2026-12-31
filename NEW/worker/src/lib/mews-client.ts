import type { Env } from "../types/env.ts";
import type { PropertyBinding } from "./guest-scope.ts";

export const AGE_FALLBACK = {
  adult: "5485e2f3-4034-4ca1-8a8f-ade30114c61f",
  child: "fece4b6b-39fa-4ccd-9909-afba0092eeb1",
} as const;

export interface PropertyWithOccupancy extends PropertyBinding {
  adultAgeCategoryId: string;
  childAgeCategoryId: string | null;
  infantAgeCategoryId: string | null;
}

const TIMEOUT_MS = 12_000;

export function hasMewsConfig(env: Env): boolean {
  return Boolean(
    env.MEWS_BASE_URL?.trim() &&
      env.MEWS_CLIENT?.trim() &&
      env.MEWS_HOTEL_ID?.trim() &&
      env.MEWS_CONFIG_ID?.trim(),
  );
}

export function isStudioReferer(request: Request): boolean {
  const referer = request.headers.get("Referer");
  if (!referer) return false;
  try {
    return ["/booking/studio", "/booking/studio/"].includes(new URL(referer).pathname);
  } catch {
    return false;
  }
}

export function propertyWithOccupancy(
  env: Env,
  binding: PropertyBinding,
): PropertyWithOccupancy {
  return {
    ...binding,
    adultAgeCategoryId: env.MEWS_ADULT_AGE_CATEGORY_ID?.trim() || AGE_FALLBACK.adult,
    childAgeCategoryId: env.MEWS_CHILD_AGE_CATEGORY_ID?.trim() || AGE_FALLBACK.child,
    infantAgeCategoryId: null,
  };
}

export function occupancyForProperty(
  prop: PropertyWithOccupancy,
  adults: number,
  children = 0,
  infants = 0,
): Array<{ AgeCategoryId: string; PersonCount: number }> {
  const out: Array<{ AgeCategoryId: string; PersonCount: number }> = [];
  if (adults > 0) out.push({ AgeCategoryId: prop.adultAgeCategoryId, PersonCount: adults });
  if (children > 0 && prop.childAgeCategoryId) {
    out.push({ AgeCategoryId: prop.childAgeCategoryId, PersonCount: children });
  }
  if (infants > 0 && prop.infantAgeCategoryId) {
    out.push({ AgeCategoryId: prop.infantAgeCategoryId, PersonCount: infants });
  }
  return out;
}

const workerDateUtcFmtCache = new Map<string, Intl.DateTimeFormat>();
function getWorkerDateUtcFmt(timeZone: string): Intl.DateTimeFormat {
  let fmt = workerDateUtcFmtCache.get(timeZone);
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
    workerDateUtcFmtCache.set(timeZone, fmt);
  }
  return fmt;
}

/** Convert a property-local calendar date to its UTC midnight, including DST. */
export function propertyDateUtc(date: string, timeZone = "America/New_York"): string {
  const guess = Date.parse(`${date}T00:00:00Z`);
  const parts = getWorkerDateUtcFmt(timeZone).formatToParts(new Date(guess));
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

export async function mews(
  env: Env,
  path: string,
  body: Record<string, unknown>,
  opts: { cacheControl?: string } = {},
): Promise<Response> {
  if (!hasMewsConfig(env)) {
    return new Response(JSON.stringify({ error: "mews_not_configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${env.MEWS_BASE_URL!.replace(/\/$/, "")}/api/distributor/v1/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Client: env.MEWS_CLIENT, ...body }),
      signal: ctrl.signal,
    });
    const text = await r.text();
    return new Response(text, {
      status: r.ok ? 200 : r.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": opts.cacheControl ?? "no-store",
      },
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError"
      ? "mews_timeout"
      : "mews_unreachable";
    return new Response(JSON.stringify({ error: reason }), {
      status: 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } finally {
    clearTimeout(to);
  }
}

export async function mewsJson<T = unknown>(
  env: Env,
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: T | null }> {
  if (!hasMewsConfig(env)) {
    return { ok: false, status: 503, data: null };
  }
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${env.MEWS_BASE_URL!.replace(/\/$/, "")}/api/distributor/v1/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Client: env.MEWS_CLIENT, ...body }),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    return { ok: r.ok, status: r.status, data: data as T };
  } catch {
    return { ok: false, status: 502, data: null };
  } finally {
    clearTimeout(to);
  }
}
