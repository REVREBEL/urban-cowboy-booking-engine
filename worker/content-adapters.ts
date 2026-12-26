// Published D1 read adapter for guest policy language.

import type { Env } from "./mews/_lib.ts";
import type { PolicyLanguage } from "../src/types/policy-language.ts";
import { dbForContent } from "./content-provider.ts";
import { listScopedContentItems, publishedRevisionPayload, type TenantScope } from "./d1.ts";
import { normalizePolicyLanguage, POLICY_LANGUAGE_FIELDS, type PolicySourceItem } from "./policy-language.ts";
import { loadPolicyLanguageOverrides } from "./app-copy.ts";
import { guestScopeFailure, resolveGuestScope } from "./guest-scope.ts";

type Ctx = { request: Request; env: Env; waitUntil: (promise: Promise<unknown>) => void };

const POLICY_ITEM_SLUG = "policy-language";
const CACHE_HEADERS = "public, max-age=60, s-maxage=300";

/**
 * Returns null unless exactly one published policy row matches and its current
 * revision contains complete policy copy. Empty, partial or ambiguous data is
 * unavailable content, not a successful empty response.
 */
export async function loadPolicyLanguageFromD1(
  db: D1Database,
  scope: TenantScope,
): Promise<{ language: PolicyLanguage } | null> {
  const items = await listScopedContentItems(db, scope, "policy");
  const matches = items.filter((row) => row.slug === POLICY_ITEM_SLUG);
  // Without a trusted location, more than one published policy is ambiguous.
  if (matches.length !== 1) return null;
  const payload = await publishedRevisionPayload(db, scope, matches[0].id);
  if (!payload) return null;
  let source: unknown;
  try {
    source = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const language = normalizePolicyLanguage(source as PolicySourceItem);
  const complete = POLICY_LANGUAGE_FIELDS.every((field) => {
    const value = language[field];
    return typeof value === "string" && value.trim().length > 0;
  });
  return complete ? { language: language as PolicyLanguage } : null;
}

/** Guest-facing policy route; missing or incomplete published D1 fails closed. */
export async function policyLanguageRead(ctx: Ctx): Promise<Response> {
  if (!ctx.env.DB) return new Response(JSON.stringify({ error: "d1_not_configured" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  try {
    const scope = await resolveGuestScope(ctx.request, ctx.env);
    const payload = await loadPolicyLanguageFromD1(dbForContent(ctx.env), scope);
    if (!payload) return new Response(JSON.stringify({ error: "d1_content_incomplete" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    const overrides = await loadPolicyLanguageOverrides(dbForContent(ctx.env), scope.tenantId, scope.locationId);
    return new Response(JSON.stringify({ language: { ...payload.language, ...overrides } }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": CACHE_HEADERS, "X-Content-Source": "d1" },
    });
  } catch (error) {
    const scopeFailure = guestScopeFailure(error);
    if (scopeFailure) {
      return new Response(JSON.stringify({ error: scopeFailure.error }), { status: scopeFailure.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    return new Response(JSON.stringify({ error: "d1_read_failed" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
}
