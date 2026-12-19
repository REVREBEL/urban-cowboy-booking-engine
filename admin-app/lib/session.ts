/**
 * Server-only request binding for admin identity.
 *
 * Cloudflare Access injects the signed assertion; verification reuses the
 * booking-engine Worker's verifier instead of introducing a second provider.
 * Never import this module from a client component.
 */
import { headers } from "next/headers";
import { verifyAccessJwt } from "../../worker/access.ts";
import { assertionFromHeaders, authEnvFromProcess, sessionFromClaims, sessionFromVerifiedScope, type AdminSession } from "./auth.ts";
import { isLocalPreviewEnabled, previewAdminSession } from "./preview-auth.ts";
import { proxyDashboardRequest } from "./api-proxy.ts";
import { PORTFOLIO_PROPERTIES, type PropertyScope } from "./blueprint-nav.ts";

export * from "./auth.ts";

/** Null means unverified identity; a verified but unscoped session holds no capabilities. */
export async function getAdminSession(): Promise<AdminSession | null> {
  if (isLocalPreviewEnabled()) return previewAdminSession();
  const env = authEnvFromProcess();
  const headerList = await headers();
  const assertion = assertionFromHeaders(headerList);
  const claims = await verifyAccessJwt(assertion, env);
  if (!claims || !assertion) return null;
  const session = sessionFromClaims(claims, env);
  try {
    const response = await proxyDashboardRequest(new Request("https://admin.invalid/api/admin/property-scope"), assertion);
    return sessionFromVerifiedScope(session, response.ok ? await response.json() : null);
  } catch {
    return sessionFromVerifiedScope(session, null);
  }
}

/** Production choices come from the Worker, not from display slugs. */
export async function getAdminPropertyOptions(session: AdminSession): Promise<readonly PropertyScope[]> {
  // Explicit local UI preview only: synthetic fixtures never grant production access.
  if (isLocalPreviewEnabled()) return PORTFOLIO_PROPERTIES;
  return session.propertyOptions ?? [];
}
