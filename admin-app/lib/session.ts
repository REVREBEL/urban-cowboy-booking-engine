/**
 * Server-only request binding for admin identity.
 *
 * Cloudflare Access injects the signed assertion; verification reuses the
 * booking-engine Worker's verifier instead of introducing a second provider.
 * Never import this module from a client component.
 */
import { headers } from "next/headers";
import { verifyAccessJwt } from "../../worker/access.ts";
import { assertionFromHeaders, authEnvFromProcess, sessionFromClaims, type AdminSession } from "./auth.ts";
import { isLocalPreviewEnabled, previewAdminSession } from "./preview-auth.ts";

export * from "./auth.ts";

/** Returns null for every failure mode. The caller must not inspect the token. */
export async function getAdminSession(): Promise<AdminSession | null> {
  if (isLocalPreviewEnabled()) return previewAdminSession();
  const env = authEnvFromProcess();
  const headerList = await headers();
  const claims = await verifyAccessJwt(assertionFromHeaders(headerList), env);
  return claims ? sessionFromClaims(claims, env) : null;
}

import { proxyDashboardRequest } from "./api-proxy.ts";
import { PORTFOLIO_PROPERTIES, type PropertyScope } from "./blueprint-nav.ts";

/** Production choices come from the Worker, not from display slugs. */
export async function getAdminPropertyOptions(session: AdminSession): Promise<readonly PropertyScope[]> {
  // Explicit local UI preview only: synthetic fixtures never grant production access.
  if (isLocalPreviewEnabled()) return PORTFOLIO_PROPERTIES;
  const assertion = assertionFromHeaders(await headers());
  if (!assertion) return [];
  const response = await proxyDashboardRequest(new Request("https://admin.invalid/api/admin/property-scope"), assertion);
  if (!response.ok) return [];
  try {
    const data = await response.json() as { tenantId?: string; portfolio?: boolean; items?: {id: string; name: string; slug: string}[] };
    if (data.tenantId !== session.tenantId || !Array.isArray(data.items)) return [];
    const portfolio = data.portfolio === true && session.authorizedProperties === "all";
    const locations = data.items.filter(row => typeof row.id === "string" && row.id !== "all" && typeof row.name === "string" &&
      (session.authorizedProperties === "all" || session.authorizedProperties.includes(row.id)));
    return [
      ...(portfolio ? [PORTFOLIO_PROPERTIES[0]] : []),
      ...locations.map(row => ({ id: row.id, name: row.name, shortName: row.name, location: row.slug })),
    ];
  } catch { return []; }
}
