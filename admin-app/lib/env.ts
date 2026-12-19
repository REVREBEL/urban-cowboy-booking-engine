/**
 * Server-only runtime configuration for the admin app.
 *
 * String bindings are exposed on process.env by Workers with nodejs_compat and
 * a compatibility date >= 2025-04-01 (see admin-app/cloudflare.config.ts).
 * Never import this module from a client component: values are read at runtime
 * on the edge, not inlined into the browser bundle.
 */
import { isLocalPreviewEnabled } from "./preview-auth.ts";

export interface AdminRuntimeConfig {
  /** Origin of the shared booking-engine Worker APIs; empty means same-origin. */
  apiBaseUrl: string;
  /** Deadline applied to admin API requests by the client in W1.4. */
  requestTimeoutMs: number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
export const BOOKING_API_ORIGIN = "https://book.urbancowboy.revrebel.io";
export const LOCAL_BOOKING_API_ORIGIN = "http://localhost:8787";
const TRUSTED_API_ORIGINS = new Set([BOOKING_API_ORIGIN, LOCAL_BOOKING_API_ORIGIN]);

export function getAdminRuntimeConfig(): AdminRuntimeConfig {
  const rawBase = process.env.API_BASE_URL?.trim() ?? "";
  let apiBaseUrl = "";
  if (rawBase) {
    let parsed: URL;
    try {
      parsed = new URL(rawBase);
    } catch {
      throw new Error("API_BASE_URL must be an absolute http(s) origin or empty for same-origin requests");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("API_BASE_URL must use http or https");
    }
    if (parsed.username || parsed.password) {
      throw new Error("API_BASE_URL must not contain credentials");
    }
    if (parsed.search || parsed.hash) {
      throw new Error("API_BASE_URL must not contain a query string or fragment");
    }
    if (!/^\/+$/.test(parsed.pathname)) {
      throw new Error("API_BASE_URL must be an origin without a path");
    }
    // A numeric loopback URL is equivalent only in explicitly opted-in local development.
    const origin = parsed.origin === "http://127.0.0.1:8787" && isLocalPreviewEnabled()
      ? LOCAL_BOOKING_API_ORIGIN
      : parsed.origin;
    if (!TRUSTED_API_ORIGINS.has(origin)) {
      throw new Error("API_BASE_URL is not an approved booking API origin");
    }
    apiBaseUrl = origin;
  }

  const rawTimeout = process.env.API_REQUEST_TIMEOUT_MS?.trim();
  const requestTimeoutMs =
    rawTimeout === undefined || rawTimeout === ""
      ? DEFAULT_TIMEOUT_MS
      : Number(rawTimeout);
  if (
    !Number.isInteger(requestTimeoutMs) ||
    requestTimeoutMs < 1_000 ||
    requestTimeoutMs > 60_000
  ) {
    throw new Error("API_REQUEST_TIMEOUT_MS must be an integer between 1000 and 60000");
  }

  return { apiBaseUrl, requestTimeoutMs };
}
