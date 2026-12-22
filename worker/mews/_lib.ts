// Helper partagé du Worker.
// Toute requête Mews passe par ici : le `Client` et les IDs établissement sont injectés
// côté serveur (jamais exposés au front), avec un timeout dur.

export interface Env {
  // Binding Static Assets : sert le front buildé (dist/) + fallback SPA.
  ASSETS: Fetcher;
  // D1 database: owns editorial content, settings, revisions, media IDs,
  // merchandising, guest recovery state and reporting read models.
  DB?: D1Database;
  // Preferred shared calendar snapshot store. The calendar engine falls back to
  // the Worker Cache API when this KV binding has not been provisioned yet.
  CALENDAR_CACHE?: KVNamespace;
  MEWS_BASE_URL: string;
  MEWS_APP_BASE_URL: string;
  MEWS_CLIENT: string;
  MEWS_HOTEL_ID: string;
  MEWS_CONFIG_ID: string;
  MEWS_ADULT_AGE_CATEGORY_ID?: string;
  MEWS_CHILD_AGE_CATEGORY_ID?: string;
  WEBFLOW_CMS_API_TOKEN?: string;
  WEBFLOW_SITE_ID?: string;
  WEBFLOW_RATE_CARD_COLLECTION_ID?: string;
  WEBFLOW_CONTENT_SETTINGS_COLLECTION_ID?: string;
  WEBFLOW_POLICY_LANGUAGE_ITEM_ID?: string;
  WEBFLOW_ADD_ON_COLLECTION_ID?: string;
  WEBFLOW_ROOM_TYPE_COLLECTION_ID?: string;
  WEBFLOW_LOCATION_COLLECTION_ID?: string;
  WEBFLOW_BUILDING_COLLECTION_ID?: string;
  WEBFLOW_AMENITY_COLLECTION_ID?: string;
  WEBFLOW_PHOTO_HOTSPOT_COLLECTION_ID?: string;
  WEBFLOW_LOCATION_ITEM_ID?: string;
  // Webflow Cloud Key Value Store binding for slow-changing CMS overlays.
  // Optional in local/dev; production should bind this as WEBFLOW_CONTENT_CACHE.
  WEBFLOW_CONTENT_CACHE?: KVNamespace;
  // ★ UNIQUE endpoint de suivi → n8n → Supabase : reçoit TOUS les events du funnel
  // (chaque étape + paiement initié/validé). C'est LE endpoint du back-office.
  WEBHOOK_EVENTS?: string;
  // COW-68 per-route flag for the five property settings.
  CONTENT_SOURCE_SITE_SETTINGS?: string;
  // Cloudflare Access configuration for verified private-route principals.
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ADMIN_EMAILS?: string;
  ADMIN_GROUPS?: string;
  PORTFOLIO_ADMIN_EMAILS?: string;
  PORTFOLIO_ADMIN_GROUPS?: string;
  PROPERTY_GRANTS?: string;
  // Fixed tenant scope for private analytics/recovery routes.
  TENANT_ID?: string;
  // Legacy shared secret. Kept bound for backward compatibility only; no
  // authorization decision reads it now that Access JWT verification is in place.
  ADMIN_TOKEN?: string;
  // COW-32 cutover flag: webflow (default) | shadow | d1.
  CONTENT_SOURCE?: string;
  // COW-82 guest hotspot flag: webflow (default) | d1. Draft/pending pins are
  // never served; only published, approved and non-deleted mappings are read.
  PHOTO_HOTSPOT_SOURCE?: string;
  // Per-route overrides for the CMS read migration (COW-39). Blank means use
  // CONTENT_SOURCE, which defaults to webflow until each route is verified.
  CONTENT_SOURCE_POLICY_LANGUAGE?: string;
  // COW-104 per-route flag for the guest add-ons adapter.
  CONTENT_SOURCE_ADD_ONS?: string;
  // COW-106 guest room-gallery overlay: webflow (default) | d1.
  CONTENT_SOURCE_ROOM_GALLERIES?: string;
  // COW-150 per-route flags for the locations and buildings D1 adapters.
  CONTENT_SOURCE_LOCATIONS?: string;
  CONTENT_SOURCE_BUILDINGS?: string;
  // COW-164 Messaging and Booking Recovery secret bindings.
  // Provision via `wrangler secret put RECOVERY_ENCRYPTION_SECRET` and
  // `wrangler secret put RECOVERY_HMAC_SECRET` (>= 32 high-entropy characters,
  // independent values). Optional `RECOVERY_ENCRYPTION_KEYS_JSON` and
  // `RECOVERY_HMAC_KEYS_JSON` map key versions (e.g. `{"v1":"...","v2":"..."}`)
  // for zero-downtime key rotation alongside `RECOVERY_ENCRYPTION_KEY_VERSION`
  // and `RECOVERY_HMAC_KEY_VERSION`.
  RECOVERY_ENCRYPTION_SECRET?: string;
  RECOVERY_ENCRYPTION_KEY_VERSION?: string;
  RECOVERY_ENCRYPTION_KEYS_JSON?: string;
  RECOVERY_HMAC_SECRET?: string;
  RECOVERY_HMAC_KEY_VERSION?: string;
  RECOVERY_HMAC_KEYS_JSON?: string;
  // Optional outbound email dispatch webhook/provider endpoint and bearer token.
  RECOVERY_EMAIL_PROVIDER_URL?: string;
  RECOVERY_EMAIL_PROVIDER_TOKEN?: string;
  // COW-186 Squarespace Products API v2 (admin image uploads only; guests
  // never call Squarespace). Provision the key via
  // `wrangler secret put SQUARESPACE_API_KEY`. An unset key makes the upload
  // endpoint fail closed with 503 squarespace_not_configured.
  SQUARESPACE_API_KEY?: string;
  // Optional override for the Products API v2 base URL (defaults to
  // https://api.squarespace.com) and the per-request status-poll budget in
  // milliseconds (default 5000, clamped 500-25000).
  SQUARESPACE_API_BASE_URL?: string;
  SQUARESPACE_UPLOAD_POLL_BUDGET_MS?: string;
}

// POST best-effort d'un JSON vers une URL de webhook. No-op si l'URL est absente/invalide.
// N'échoue JAMAIS l'appel principal (à envelopper dans ctx.waitUntil côté handler).
export async function postWebhook(url: string | undefined, payload: unknown): Promise<void> {
  if (!url || !/^https?:\/\//.test(url)) return;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 8_000);
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
  } catch {
    // best-effort : on ne casse jamais la réservation à cause du webhook
  } finally {
    clearTimeout(to);
  }
}

// Safe Mews demo fallbacks. Production values must come from the deployment environment.
const AGE_FALLBACK = {
  adult: "5485e2f3-4034-4ca1-8a8f-ade30114c61f",
  child: "fece4b6b-39fa-4ccd-9909-afba0092eeb1",
};

// Configured properties are derived from the deployment environment so production
// identifiers cannot drift away from MEWS_CONFIG_ID / age-category bindings.
export interface Property {
  key: string;
  label: string;
  configId: string;
  locationCmsItemId: string | null;
  adultAgeCategoryId: string;
  childAgeCategoryId: string | null;
  // Infants are sent only when the selected property exposes an infant age category.
  infantAgeCategoryId: string | null;
}

export const propertiesForEnv = (env: Env): Property[] => [
  {
    key: "hotel",
    label: "Urban Cowboy Lodge Catskills",
    configId: env.MEWS_CONFIG_ID,
    locationCmsItemId: env.WEBFLOW_LOCATION_ITEM_ID || null,
    adultAgeCategoryId: env.MEWS_ADULT_AGE_CATEGORY_ID || AGE_FALLBACK.adult,
    childAgeCategoryId: env.MEWS_CHILD_AGE_CATEGORY_ID || AGE_FALLBACK.child,
    infantAgeCategoryId: null,
  },
];

export const propertyByKey = (env: Env, key: unknown): Property | undefined =>
  typeof key === "string" ? propertiesForEnv(env).find((p) => p.key === key) : undefined;

export const propertyByConfig = (env: Env, configId: string): Property | undefined =>
  propertiesForEnv(env).find((p) => p.configId === configId);

// Build Mews occupancy using the selected property's age categories.
export function occupancyForProperty(prop: Property, adults: number, children = 0, infants = 0) {
  const out: { AgeCategoryId: string; PersonCount: number }[] = [];
  if (adults > 0) out.push({ AgeCategoryId: prop.adultAgeCategoryId, PersonCount: adults });
  if (children > 0 && prop.childAgeCategoryId) out.push({ AgeCategoryId: prop.childAgeCategoryId, PersonCount: children });
  // Send infants only where a Mews age category exists.
  if (infants > 0 && prop.infantAgeCategoryId) out.push({ AgeCategoryId: prop.infantAgeCategoryId, PersonCount: infants });
  return out;
}

// Module-scoped Intl cache for Worker date conversions.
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
  const representedAsUtc = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
  return new Date(guess - (representedAsUtc - guess)).toISOString();
}

const TIMEOUT_MS = 12_000;

/** POST Mews → renvoie une Response JSON (passthrough). Le front shape la réponse brute. */
export async function mews(
  env: Env,
  path: string,
  body: Record<string, unknown>,
  opts: { cacheControl?: string } = {},
): Promise<Response> {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${env.MEWS_BASE_URL}/api/distributor/v1/${path}`, {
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
  } catch (e) {
    const reason = e instanceof Error && e.name === "AbortError" ? "mews_timeout" : "mews_unreachable";
    return json({ error: reason }, 502);
  } finally {
    clearTimeout(to);
  }
}

/** Variante qui renvoie l'objet parsé — pour les Functions qui doivent CURER la réponse. */
export async function mewsJson<T = unknown>(
  env: Env,
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${env.MEWS_BASE_URL}/api/distributor/v1/${path}`, {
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

export const json = (data: unknown, status = 200, cacheControl = "no-store"): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": cacheControl },
  });

export const bad = (error: string, status = 400): Response => json({ error }, status);

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

/** Construit l'OccupancyData Mews à partir de simples compteurs (côté serveur). */
export function occupancyData(env: Env, adults: number, children = 0) {
  const adultId = env.MEWS_ADULT_AGE_CATEGORY_ID || AGE_FALLBACK.adult;
  const childId = env.MEWS_CHILD_AGE_CATEGORY_ID || AGE_FALLBACK.child;
  const out: { AgeCategoryId: string; PersonCount: number }[] = [];
  if (adults > 0) out.push({ AgeCategoryId: adultId, PersonCount: adults });
  if (children > 0) out.push({ AgeCategoryId: childId, PersonCount: children });
  return out;
}

// ── Garde-fous d'entrée ────────────────────────────────────────────────────
export const isIsoDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(s);

// Normalise une entrée de langue (clé `fr|en` OU code `fr-FR|en-GB|en-US`) vers un
// LanguageCode Mews valide. Défaut strict : fr-FR. Utilisé par tous les endpoints
// qui renvoient du contenu localisé (config, dispo, pricing) et par la création
// (langue de la page de paiement + e-mails Mews).
export const mewsLang = (v: unknown): "fr-FR" | "en-US" => {
  const s = String(v ?? "").toLowerCase();
  return s === "en" || s === "en-gb" || s === "en-us" ? "en-US" : "fr-FR";
};

export const clampInt = (v: unknown, min: number, max: number, dflt: number): number => {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.trunc(n)));
};

type RawTaxValue = { TaxRateCode?: string | null; Value?: number | null };
type RawAmount = {
  Currency?: string;
  GrossValue?: number | null;
  NetValue?: number | null;
  TaxValues?: RawTaxValue[];
  Breakdown?: { Items?: { TaxRateCode?: string | null; NetValue?: number | null; TaxValue?: number | null }[] };
};

export interface NormalizedAmount {
  currency: string;
  gross: number | null;
  net: number | null;
  taxTotal: number | null;
  taxes: { taxRateCode: string | null; value: number }[];
}

/** Normalize a single Mews Amount object. */
export const normalizeAmount = (amount: unknown, fallbackCurrency = "EUR"): NormalizedAmount | null => {
  if (!amount || typeof amount !== "object") return null;
  const a = amount as RawAmount;
  if (a.GrossValue == null && a.NetValue == null && !a.Currency) return null;

  const currency = typeof a.Currency === "string" && a.Currency ? a.Currency : fallbackCurrency;
  // reservations/price now documents Breakdown.Items as the primary tax source;
  // TaxValues remains as a backward-compatible fallback on older responses.
  const breakdownTaxes = Array.isArray(a.Breakdown?.Items)
    ? a.Breakdown.Items
        .filter((x) => typeof x?.TaxValue === "number" && x.TaxValue !== 0)
        .map((x) => ({ taxRateCode: x.TaxRateCode ?? null, value: x.TaxValue as number }))
    : [];
  const legacyTaxes = Array.isArray(a.TaxValues)
    ? a.TaxValues
        .filter((x) => typeof x?.Value === "number")
        .map((x) => ({ taxRateCode: x.TaxRateCode ?? null, value: x.Value as number }))
    : [];
  const taxes = breakdownTaxes.length ? breakdownTaxes : legacyTaxes;

  const taxTotal =
    taxes.length > 0
      ? +taxes.reduce((sum, x) => sum + x.value, 0).toFixed(2)
      : typeof a.GrossValue === "number" && typeof a.NetValue === "number"
        ? +(a.GrossValue - a.NetValue).toFixed(2)
        : null;

  return {
    currency,
    gross: typeof a.GrossValue === "number" ? a.GrossValue : null,
    net: typeof a.NetValue === "number" ? a.NetValue : null,
    taxTotal,
    taxes,
  };
};

export interface NormalizedReservationQuote {
  total: NormalizedAmount | null;
  amountToChargeOnConfirmation: NormalizedAmount | null;
  productOrderPrices: {
    productId: string | null;
    total: NormalizedAmount | null;
  }[];
}

function addNormalizedAmounts(
  a: NormalizedAmount | null,
  b: NormalizedAmount | null,
): NormalizedAmount | null {
  if (!a) return b;
  if (!b) return a;

  const taxByCode = new Map<string | null, number>();
  for (const tax of [...a.taxes, ...b.taxes]) {
    taxByCode.set(tax.taxRateCode, (taxByCode.get(tax.taxRateCode) ?? 0) + tax.value);
  }

  return {
    currency: a.currency,
    gross: a.gross != null && b.gross != null ? +(a.gross + b.gross).toFixed(2) : null,
    net: a.net != null && b.net != null ? +(a.net + b.net).toFixed(2) : null,
    taxTotal:
      a.taxTotal != null && b.taxTotal != null
        ? +(a.taxTotal + b.taxTotal).toFixed(2)
        : null,
    taxes: [...taxByCode].map(([taxRateCode, value]) => ({
      taxRateCode,
      value: +value.toFixed(2),
    })),
  };
}

/** Shape the documented Booking Engine reservations/price response. */
export function shapeReservationPriceResponse(
  data: unknown,
  currencyCode: string,
): NormalizedReservationQuote | null {
  const root = data as { ReservationPrice?: unknown[] } | null;
  const quote =
    root && Array.isArray(root.ReservationPrice)
      ? (root.ReservationPrice[0] as Record<string, any> | undefined)
      : undefined;
  if (!quote) return null;

  const total = normalizeAmount(quote.TotalAmount, currencyCode);
  if (total?.gross == null) return null;

  const grouped = new Map<string, NormalizedAmount | null>();
  const withoutId: NormalizedReservationQuote["productOrderPrices"] = [];

  for (const row of Array.isArray(quote.ProductOrderPrices) ? quote.ProductOrderPrices : []) {
    const amount = normalizeAmount(row?.TotalAmount, currencyCode);
    const productId = typeof row?.ProductId === "string" ? row.ProductId : null;
    if (!productId) {
      withoutId.push({ productId: null, total: amount });
      continue;
    }
    grouped.set(productId, addNormalizedAmounts(grouped.get(productId) ?? null, amount));
  }

  return {
    total,
    amountToChargeOnConfirmation: normalizeAmount(
      quote.AmountToChargeOnConfirmation,
      currencyCode,
    ),
    productOrderPrices: [
      ...[...grouped].map(([productId, productTotal]) => ({
        productId,
        total: productTotal,
      })),
      ...withoutId,
    ],
  };
}

/** Normalize a Mews multi-currency amount map, preferring the requested ISO code. */
export const currencyAmount = (amount: unknown, preferredCurrency = "EUR"): NormalizedAmount | null => {
  if (!amount || typeof amount !== "object") return null;
  const map = amount as Record<string, unknown>;
  const direct = map[preferredCurrency];
  if (direct && typeof direct === "object") return normalizeAmount(direct, preferredCurrency);

  for (const [currency, value] of Object.entries(map)) {
    const normalized = normalizeAmount(value, currency);
    if (normalized) return normalized;
  }
  return null;
};

/** Normalize either a single Amount object or a multi-currency amount map. */
export const anyAmount = (amount: unknown, preferredCurrency = "EUR"): NormalizedAmount | null =>
  normalizeAmount(amount, preferredCurrency) ?? currencyAmount(amount, preferredCurrency);

/** Backward-compatible helper while legacy worker code is migrated. */
export const eurAmount = (amount: unknown): NormalizedAmount | null => anyAmount(amount, "EUR");
