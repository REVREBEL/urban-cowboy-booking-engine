/**
 * Server-only request binding for admin identity.
 *
 * Cloudflare Access injects the signed assertion; verification reuses the
 * booking-engine Worker's verifier instead of introducing a second provider.
 * Never import this module from a client component.
 */
import { cache } from "react";
async function requestHeaders(): Promise<Headers> {
  const { headers } = await import("next/headers");
  return headers();
}
import { verifyAccessJwt } from "../../worker/access.ts";
import { assertionFromHeaders, authEnvFromProcess, sessionFromClaims, sessionFromVerifiedScope, type AdminSession } from "./auth.ts";
import { isLocalPreviewEnabled, previewAdminSession } from "./preview-auth.ts";
import { proxyDashboardRequest } from "./api-proxy.ts";
import { PORTFOLIO_PROPERTIES, type PropertyScope } from "./blueprint-nav.ts";

export * from "./auth.ts";

/** Short-lived cache and in-flight deduplication to absorb concurrent dashboard API proxy bursts without doubling Worker round trips. */
const SCOPE_CACHE_TTL_MS = 15_000;
interface CachedScope {
  session: AdminSession;
  expiresAt: number;
}
const verifiedScopeCache = new Map<string, CachedScope>();
const inFlightScopeRequests = new Map<string, Promise<AdminSession>>();

export function clearSessionCache(): void {
  verifiedScopeCache.clear();
  inFlightScopeRequests.clear();
}

async function fetchVerifiedScope(session: AdminSession, assertion: string): Promise<AdminSession> {
  const now = Date.now();
  const cached = verifiedScopeCache.get(assertion);
  if (cached && cached.expiresAt > now) {
    return cached.session;
  }
  const inFlight = inFlightScopeRequests.get(assertion);
  if (inFlight) {
    return inFlight;
  }
  const fetchPromise = (async () => {
    try {
      const response = await proxyDashboardRequest(
        new Request("https://admin.invalid/api/admin/property-scope"),
        assertion,
      );
      const hydrated = sessionFromVerifiedScope(session, response.ok ? await response.json() : null);
      verifiedScopeCache.set(assertion, {
        session: hydrated,
        expiresAt: Date.now() + SCOPE_CACHE_TTL_MS,
      });
      if (verifiedScopeCache.size > 200) {
        const current = Date.now();
        for (const [key, entry] of verifiedScopeCache.entries()) {
          if (entry.expiresAt <= current) verifiedScopeCache.delete(key);
        }
      }
      return hydrated;
    } catch {
      return sessionFromVerifiedScope(session, null);
    } finally {
      inFlightScopeRequests.delete(assertion);
    }
  })();
  inFlightScopeRequests.set(assertion, fetchPromise);
  return fetchPromise;
}

async function resolveAdminSession(headerList?: Headers): Promise<AdminSession | null> {
  if (isLocalPreviewEnabled()) return previewAdminSession();
  const env = authEnvFromProcess();
  const resolvedHeaders = headerList ?? (await requestHeaders());
  const assertion = assertionFromHeaders(resolvedHeaders);
  const claims = await verifyAccessJwt(assertion, env);
  if (!claims || !assertion) return null;
  const session = sessionFromClaims(claims, env);
  return fetchVerifiedScope(session, assertion);
}

/**
 * Null means unverified identity; a verified but unscoped session holds no capabilities.
 * React cache memoizes the hydrated session across the layout and page within a render.
 */
export const getAdminSession = cache(resolveAdminSession);

/** Production choices come from the Worker, not from display slugs. */
export async function getAdminPropertyOptions(session: AdminSession): Promise<readonly PropertyScope[]> {
  // Explicit local UI preview only: synthetic fixtures never grant production access.
  if (isLocalPreviewEnabled()) return PORTFOLIO_PROPERTIES;
  return session.propertyOptions ?? [];
}
