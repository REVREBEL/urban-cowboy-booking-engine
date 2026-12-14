// COW-39 same-shaped D1 read adapters for guest-facing CMS routes.
//
// Webflow remains the source of truth and the default. Each route has its own
// flag so one adapter can roll back alone. Shadow mode never serves D1: it
// compares the two published views and keeps the Webflow response. D1 mode
// falls back to Webflow when the published row is missing or unreadable.

import type { Env } from "./mews/_lib.ts";
import type { PolicyLanguage } from "../src/types/policy-language.ts";
import { dbForContent } from "./content-provider.ts";
import { listScopedContentItems, publishedRevisionPayload, type TenantScope } from "./d1.ts";
import { routeContentSource } from "./content-source.ts";
import { diffParity } from "./shadow-read.ts";
import { normalizePolicyLanguage, POLICY_LANGUAGE_FIELDS, type PolicySourceItem } from "./policy-language.ts";
import { latestParityReport, recordParityReport } from "./published-snapshots.ts";
import { onRequestGet as webflowPolicyLanguage } from "./webflow/policy-language.ts";
import { loadPolicyLanguageOverrides, resolvePropertyLocationId } from "./app-copy.ts";

type Ctx = { request: Request; env: Env; waitUntil: (promise: Promise<unknown>) => void };

const POLICY_ITEM_SLUG = "policy-language";
const CACHE_HEADERS = "public, max-age=60, s-maxage=300";

/**
 * Request scope with canonical property resolution: an explicit ?location=
 * (D1 id) wins; otherwise ?property=<mewsKey> resolves through the Worker
 * property binding to the verified D1 location, independent of whether the
 * active content source is Webflow or D1. Unmapped properties stay tenant-wide.
 */
async function resolvedScope(ctx: Ctx): Promise<TenantScope> {
  const scope = scopeFor(ctx.request, ctx.env);
  if (scope.locationId) return scope;
  const property = new URL(ctx.request.url).searchParams.get("property")?.trim();
  if (!property) return scope;
  try {
    const locationId = await resolvePropertyLocationId(dbForContent(ctx.env), ctx.env, scope.tenantId, property);
    return locationId ? { ...scope, locationId } : scope;
  } catch {
    return scope;
  }
}

function scopeFor(request: Request, env: Env): TenantScope {
  return {
    tenantId: env.TENANT_ID?.trim() || "urban-cowboy",
    locationId: new URL(request.url).searchParams.get("location") || undefined,
  };
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  const next = new Response(response.body, response);
  for (const [key, value] of Object.entries(headers)) next.headers.set(key, value);
  return next;
}

/**
 * Returns null unless exactly one published policy row matches and its current
 * revision contains complete policy copy. Empty, partial or ambiguous data is
 * not valid D1 content: callers must fall back to Webflow rather than serving
 * missing cancellation/deposit terms.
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

function parityItems(language: Partial<PolicyLanguage>) {
  return POLICY_LANGUAGE_FIELDS.map((field) => {
    const value = language[field] ?? null;
    return { id: field, slug: value, name: value, published: Boolean(value) };
  });
}

export function policyLanguageParity(
  webflow: Partial<PolicyLanguage>,
  d1: Partial<PolicyLanguage>,
) {
  return diffParity("policyLanguage", parityItems(webflow), parityItems(d1));
}

/**
 * Overlay Wordsmith tenant/property text overrides on guest policy copy.
 * Only actual overrides are applied, so existing Webflow wording stays in
 * place until an editor changes it. Any failure returns the base response.
 */
async function withPolicyOverrides(response: Response, ctx: Ctx): Promise<Response> {
  if (!response.ok) return response;
  try {
    const scope = await resolvedScope(ctx);
    const overrides = await loadPolicyLanguageOverrides(dbForContent(ctx.env), scope.tenantId, scope.locationId);
    if (!Object.keys(overrides).length) return response;
    const body = (await response.clone().json().catch(() => null)) as { language?: Partial<PolicyLanguage> } | null;
    if (!body || typeof body !== "object") return response;
    const language = { ...(body.language ?? {}), ...overrides };
    const headers = new Headers(response.headers);
    headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify({ ...body, language }), { status: response.status, headers });
  } catch {
    return response;
  }
}

/** Guest-facing policy route with per-route flag, shadow parity and safe fallback. */
export async function policyLanguageRead(ctx: Ctx): Promise<Response> {
  const source = routeContentSource(ctx.env, "policyLanguage");

  if (source === "webflow") {
    return withPolicyOverrides(await webflowPolicyLanguage({ env: ctx.env }), ctx);
  }

  if (source === "shadow") {
    const webflowResponse = await webflowPolicyLanguage({ env: ctx.env });
    const webflow = (await webflowResponse.clone().json().catch(() => ({}))) as {
      language?: Partial<PolicyLanguage>;
    };
    ctx.waitUntil((async () => {
      try {
        const db = dbForContent(ctx.env);
        const scope = await resolvedScope(ctx);
        const d1 = await loadPolicyLanguageFromD1(db, scope);
        const summary = policyLanguageParity(webflow.language ?? {}, d1?.language ?? {});
        // Persist only changes. Shadow runs on guest requests, so writing on
        // every request would grow parity_reports without bound.
        const latest = await latestParityReport(db, scope, "policyLanguage");
        if (!latest || JSON.stringify(latest.summary) !== JSON.stringify(summary)) {
          await recordParityReport(db, scope, "policyLanguage", null, summary);
          console.info("[content-migration] policyLanguage parity", JSON.stringify(summary));
        }
      } catch (error) {
        console.warn("[content-migration] policyLanguage shadow read failed", error instanceof Error ? error.message : "unknown");
      }
    })());
    return withPolicyOverrides(withHeaders(webflowResponse, { "X-Content-Source": "shadow-webflow" }), ctx);
  }

  // d1 mode: published D1 data only, with Webflow as a safe fallback.
  try {
    const payload = await loadPolicyLanguageFromD1(dbForContent(ctx.env), await resolvedScope(ctx));
    if (payload) {
      return withPolicyOverrides(new Response(JSON.stringify({ language: payload.language }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": CACHE_HEADERS,
          "X-Content-Source": "d1",
        },
      }), ctx);
    }
  } catch (error) {
    console.warn("[content-migration] D1 policy-language read failed", error instanceof Error ? error.message : "unknown");
  }
  const fallback = await webflowPolicyLanguage({ env: ctx.env });
  return withPolicyOverrides(withHeaders(fallback, { "X-Content-Source": "webflow-fallback", "Cache-Control": "no-store" }), ctx);
}
