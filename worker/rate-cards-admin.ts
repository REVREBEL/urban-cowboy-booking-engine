// COW-155: Rates + Offers and Reusable Rate Cards Admin API and Guest Resolver.
//
// Manages:
// - Rate commercial identity in `rates` table with Mews rate product authority (rate_product_id).
// - Reusable merchandising card catalog in `rate_cards` table per DB-07 schema.
// - Backward-compatible synchronization with legacy `rate_card_configuration`.
// - Feature flag governance via `booking.configurable_rate_cards`.
// - Guest content resolution from D1 with strict Mews authority.

import { json, propertiesForEnv, type Env } from "./mews/_lib.ts";
import { authorizeScopedRequest, type Principal } from "./auth.ts";
import { getDb } from "./d1.ts";
import { rateCardsRouteDecision, rateCardsRuntimeState } from "./engine-options.ts";
import { guestScopeFailure, resolveGuestScope } from "./guest-scope.ts";
import { resolvePropertyLocationId } from "./app-copy.ts";
import type {
  RateCardBorderStyle,
  RateCardButtonStyle,
  RateCardColor,
  RateCardConfig,
  RateCardFontPair,
  RateCardOverlayPosition,
} from "../src/types/rate-card.ts";

export interface RateCardsAdminCtx {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export type RateCardsAdminAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

const MAX_ARTWORK_FILE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".svg"];
const ALLOWED_OVERLAY_POSITIONS = new Set(["low", "normal", "high"]);

// ============================================================================
// Auth & Feature Flag Helpers
// ============================================================================

function extractTenant(authorization: Principal | Response): string | Response {
  if (authorization instanceof Response) return authorization;
  const tenant = authorization.tenantId?.trim();
  if (!tenant) return json({ error: "tenant_scope_not_configured" }, 503, "no-store");
  return tenant;
}

function verifyPropertyAuthorized(
  authorization: Principal,
  locationId: string | null | undefined,
): boolean {
  if (!locationId) return true;
  if (authorization.authorizedProperties === "all") return true;
  return authorization.authorizedProperties.includes(locationId);
}

export async function requireRateCardsFeatureEnabled(
  env: Env,
  tenantId: string,
): Promise<Response | null> {
  const db = getDb(env);
  if (!db) return null;
  const state = await rateCardsRuntimeState(db, tenantId);
  if (state !== "enabled") {
    return json(
      { error: "feature_disabled", feature: "configurable-rate-cards" },
      404,
      "no-store",
    );
  }
  return null;
}

// ============================================================================
// Admin Rates API (Commercial Identity)
// ============================================================================

export async function listAdminRates(
  ctx: RateCardsAdminCtx,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const url = new URL(ctx.request.url);
  const requestedLocation = url.searchParams.get("locationId")?.trim() || null;

  if (requestedLocation && !verifyPropertyAuthorized(auth as Principal, requestedLocation)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  let query = `
    SELECT
      r.id,
      r.tenant_id,
      r.location_id,
      r.name,
      r.rate_product_id,
      r.status,
      r.member_only,
      r.starts_at,
      r.ends_at,
      r.eyebrow,
      r.headline,
      r.description,
      r.long_description,
      r.cta_label,
      r.created_at,
      r.updated_at,
      rc.id AS card_id,
      rc.name AS card_name,
      rc.theme_id,
      rc.default_card,
      rc.is_default_theme,
      rc.desktop_overlay_position_code,
      rc.mobile_overlay_position_code,
      rc.full_card_path,
      rc.compact_card_path,
      rc.horizontal_card_path,
      rt.name AS theme_name,
      CASE WHEN rc.id IS NOT NULL THEN 1 ELSE 0 END AS has_card
    FROM rates r
    LEFT JOIN rate_card_assignments rca ON rca.tenant_id = r.tenant_id AND rca.rate_id = r.id
    LEFT JOIN rate_cards rc ON rc.tenant_id = rca.tenant_id AND rc.id = rca.card_id
    LEFT JOIN ref_themes rt ON rt.tenant_id = rc.tenant_id AND rt.code = rc.theme_id
    WHERE r.tenant_id = ?1
  `;
  const bindings: unknown[] = [tenantId];

  if (requestedLocation) {
    query += ` AND r.location_id = ?2`;
    bindings.push(requestedLocation);
  } else if ((auth as Principal).authorizedProperties !== "all") {
    const allowed = (auth as Principal).authorizedProperties as string[];
    if (allowed.length === 0) {
      return json({ rates: [] }, 200, "no-store");
    }
    const placeholders = allowed.map((_, i) => `?${i + 2}`).join(", ");
    query += ` AND (r.location_id IS NULL OR r.location_id IN (${placeholders}))`;
    bindings.push(...allowed);
  }

  query += ` ORDER BY r.name ASC`;

  try {
    const result = await db.prepare(query).bind(...bindings).all();
    const rates = (result.results ?? []).map((row: any) => {
      const cardObj = row.has_card
        ? {
            id: String(row.card_id),
            cardId: String(row.card_id),
            card_id: String(row.card_id),
            name: row.card_name ? String(row.card_name) : null,
            themeId: row.theme_id ? String(row.theme_id) : null,
            theme_id: row.theme_id ? String(row.theme_id) : null,
            themeName: row.theme_name ? String(row.theme_name) : null,
            theme_name: row.theme_name ? String(row.theme_name) : null,
            defaultCard: Boolean(row.default_card),
            default_card: Boolean(row.default_card),
            isDefaultTheme: Boolean(row.is_default_theme),
            is_default_theme: Boolean(row.is_default_theme),
            desktopOverlayPosition: String(row.desktop_overlay_position_code ?? "normal"),
            desktop_overlay_position: String(row.desktop_overlay_position_code ?? "normal"),
            desktopOverlayPositionCode: String(row.desktop_overlay_position_code ?? "normal"),
            desktop_overlay_position_code: String(row.desktop_overlay_position_code ?? "normal"),
            mobileOverlayPosition: String(row.mobile_overlay_position_code ?? "normal"),
            mobile_overlay_position: String(row.mobile_overlay_position_code ?? "normal"),
            mobileOverlayPositionCode: String(row.mobile_overlay_position_code ?? "normal"),
            mobile_overlay_position_code: String(row.mobile_overlay_position_code ?? "normal"),
            fullCardPath: row.full_card_path ? String(row.full_card_path) : null,
            full_card_path: row.full_card_path ? String(row.full_card_path) : null,
            compactCardPath: row.compact_card_path ? String(row.compact_card_path) : null,
            compact_card_path: row.compact_card_path ? String(row.compact_card_path) : null,
            horizontalCardPath: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
            horizontal_card_path: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
          }
        : null;

      return {
        id: String(row.id),
        tenantId: String(row.tenant_id),
        tenant_id: String(row.tenant_id),
        locationId: row.location_id ? String(row.location_id) : null,
        location_id: row.location_id ? String(row.location_id) : null,
        name: String(row.name),
        rateProductId: row.rate_product_id ? String(row.rate_product_id) : null,
        rate_product_id: row.rate_product_id ? String(row.rate_product_id) : null,
        status: String(row.status ?? "draft"),
        memberOnly: Boolean(row.member_only),
        member_only: row.member_only ? 1 : 0,
        startsAt: row.starts_at ? String(row.starts_at) : null,
        starts_at: row.starts_at ? String(row.starts_at) : null,
        endsAt: row.ends_at ? String(row.ends_at) : null,
        ends_at: row.ends_at ? String(row.ends_at) : null,
        eyebrow: row.eyebrow ? String(row.eyebrow) : null,
        headline: row.headline ? String(row.headline) : null,
        description: row.description ? String(row.description) : null,
        longDescription: row.long_description ? String(row.long_description) : null,
        long_description: row.long_description ? String(row.long_description) : null,
        ctaLabel: row.cta_label ? String(row.cta_label) : null,
        cta_label: row.cta_label ? String(row.cta_label) : null,
        createdAt: String(row.created_at),
        created_at: String(row.created_at),
        updatedAt: String(row.updated_at),
        updated_at: String(row.updated_at),
        cardId: row.card_id ? String(row.card_id) : null,
        card_id: row.card_id ? String(row.card_id) : null,
        hasCard: Boolean(row.has_card),
        has_card: Boolean(row.has_card),
        card: cardObj,
      };
    });

    return json({ rates, items: rates }, 200, "no-store");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_list_rates", message }, 500, "no-store");
  }
}

export async function getAdminRate(
  ctx: RateCardsAdminCtx,
  rateId: string,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const row = (await db
    .prepare(
      `
    SELECT
      r.*,
      rc.id AS card_id,
      rc.name AS card_name,
      rc.theme_id,
      rc.default_card,
      rc.is_default_theme,
      rc.desktop_overlay_position_code,
      rc.mobile_overlay_position_code,
      rc.full_card_path,
      rc.compact_card_path,
      rc.horizontal_card_path,
      rt.name AS theme_name,
      CASE WHEN rc.id IS NOT NULL THEN 1 ELSE 0 END AS has_card
    FROM rates r
    LEFT JOIN rate_card_assignments rca ON rca.tenant_id = r.tenant_id AND rca.rate_id = r.id
    LEFT JOIN rate_cards rc ON rc.tenant_id = rca.tenant_id AND rc.id = rca.card_id
    LEFT JOIN ref_themes rt ON rt.tenant_id = rc.tenant_id AND rt.code = rc.theme_id
    WHERE r.tenant_id = ?1 AND r.id = ?2
  `,
    )
    .bind(tenantId, rateId)
    .first()) as any | null;

  if (!row) return json({ error: "rate_not_found" }, 404, "no-store");

  if (!verifyPropertyAuthorized(auth as Principal, row.location_id)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  const cardObj = row.has_card
    ? {
        id: String(row.card_id),
        cardId: String(row.card_id),
        card_id: String(row.card_id),
        name: row.card_name ? String(row.card_name) : null,
        themeId: row.theme_id ? String(row.theme_id) : null,
        theme_id: row.theme_id ? String(row.theme_id) : null,
        themeName: row.theme_name ? String(row.theme_name) : null,
        theme_name: row.theme_name ? String(row.theme_name) : null,
        defaultCard: Boolean(row.default_card),
        default_card: Boolean(row.default_card),
        isDefaultTheme: Boolean(row.is_default_theme),
        is_default_theme: Boolean(row.is_default_theme),
        desktopOverlayPosition: String(row.desktop_overlay_position_code ?? "normal"),
        desktop_overlay_position: String(row.desktop_overlay_position_code ?? "normal"),
        desktopOverlayPositionCode: String(row.desktop_overlay_position_code ?? "normal"),
        desktop_overlay_position_code: String(row.desktop_overlay_position_code ?? "normal"),
        mobileOverlayPosition: String(row.mobile_overlay_position_code ?? "normal"),
        mobile_overlay_position: String(row.mobile_overlay_position_code ?? "normal"),
        mobileOverlayPositionCode: String(row.mobile_overlay_position_code ?? "normal"),
        mobile_overlay_position_code: String(row.mobile_overlay_position_code ?? "normal"),
        fullCardPath: row.full_card_path ? String(row.full_card_path) : null,
        full_card_path: row.full_card_path ? String(row.full_card_path) : null,
        compactCardPath: row.compact_card_path ? String(row.compact_card_path) : null,
        compact_card_path: row.compact_card_path ? String(row.compact_card_path) : null,
        horizontalCardPath: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
        horizontal_card_path: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
      }
    : null;

  const rate = {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    tenant_id: String(row.tenant_id),
    locationId: row.location_id ? String(row.location_id) : null,
    location_id: row.location_id ? String(row.location_id) : null,
    name: String(row.name),
    rateProductId: row.rate_product_id ? String(row.rate_product_id) : null,
    rate_product_id: row.rate_product_id ? String(row.rate_product_id) : null,
    status: String(row.status ?? "draft"),
    memberOnly: Boolean(row.member_only),
    member_only: row.member_only ? 1 : 0,
    startsAt: row.starts_at ? String(row.starts_at) : null,
    starts_at: row.starts_at ? String(row.starts_at) : null,
    endsAt: row.ends_at ? String(row.ends_at) : null,
    ends_at: row.ends_at ? String(row.ends_at) : null,
    eyebrow: row.eyebrow ? String(row.eyebrow) : null,
    headline: row.headline ? String(row.headline) : null,
    description: row.description ? String(row.description) : null,
    longDescription: row.long_description ? String(row.long_description) : null,
    long_description: row.long_description ? String(row.long_description) : null,
    ctaLabel: row.cta_label ? String(row.cta_label) : null,
    cta_label: row.cta_label ? String(row.cta_label) : null,
    createdAt: String(row.created_at),
    created_at: String(row.created_at),
    updatedAt: String(row.updated_at),
    updated_at: String(row.updated_at),
    cardId: row.card_id ? String(row.card_id) : null,
    card_id: row.card_id ? String(row.card_id) : null,
    hasCard: Boolean(row.has_card),
    has_card: Boolean(row.has_card),
    card: cardObj,
  };

  return json({ rate, item: rate }, 200, "no-store");
}

export async function createAdminRate(
  ctx: RateCardsAdminCtx,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return json({ error: "name_required", message: "Rate name cannot be empty." }, 400, "no-store");
  }

  const locationId = (typeof body.locationId === "string"
    ? body.locationId.trim()
    : typeof body.location_id === "string"
    ? body.location_id.trim()
    : null) || null;
  if (locationId && !verifyPropertyAuthorized(auth as Principal, locationId)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  const id = typeof body.id === "string" && body.id.trim()
    ? body.id.trim()
    : `rate-${crypto.randomUUID().slice(0, 8)}`;
  const rawRateProductId = typeof body.rateProductId === "string"
    ? body.rateProductId
    : typeof body.rate_product_id === "string"
    ? body.rate_product_id
    : null;
  const rateProductId = rawRateProductId?.trim() || null;
  if (!rateProductId) {
    return json({ error: "rate_product_id_required", message: "rateProductId (Mews rate product authority) is required." }, 400, "no-store");
  }
  let rawStatus = typeof body.status === "string" ? body.status.toLowerCase().trim() : "draft";
  if (rawStatus === "active") rawStatus = "published";
  const status = ["draft", "published", "archived"].includes(rawStatus) ? rawStatus : "draft";
  const memberOnly = body.memberOnly === true || body.memberOnly === 1 || body.member_only === true || body.member_only === 1 ? 1 : 0;
  const startsAt = typeof body.startsAt === "string" ? body.startsAt.trim() || null : typeof body.starts_at === "string" ? body.starts_at.trim() || null : null;
  const endsAt = typeof body.endsAt === "string" ? body.endsAt.trim() || null : typeof body.ends_at === "string" ? body.ends_at.trim() || null : null;
  const eyebrow = typeof body.eyebrow === "string" ? body.eyebrow.trim() || null : null;
  const headline = typeof body.headline === "string" ? body.headline.trim() || null : null;
  const description = typeof body.description === "string" ? body.description.trim() || null : null;
  const longDescription = typeof body.longDescription === "string" ? body.longDescription.trim() || null : typeof body.long_description === "string" ? body.long_description.trim() || null : null;
  const ctaLabel = typeof body.ctaLabel === "string" ? body.ctaLabel.trim() || null : typeof body.cta_label === "string" ? body.cta_label.trim() || null : null;

  try {
    await db
      .prepare(
        `
      INSERT INTO rates (
        id, tenant_id, location_id, name, rate_product_id, status, member_only,
        starts_at, ends_at, eyebrow, headline, description, long_description, cta_label
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
    `,
      )
      .bind(
        id,
        tenantId,
        locationId,
        name,
        rateProductId,
        status,
        memberOnly,
        startsAt,
        endsAt,
        eyebrow,
        headline,
        description,
        longDescription,
        ctaLabel,
      )
      .run();

    const rate = {
      id,
      tenantId,
      locationId,
      name,
      rateProductId,
      status,
      memberOnly: Boolean(memberOnly),
      startsAt,
      endsAt,
      eyebrow,
      headline,
      description,
      longDescription,
      ctaLabel,
    };

    return json(
      {
        rate,
        item: rate,
      },
      201,
      "no-store",
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/i.test(message)) {
      return json({ error: "rate_already_exists", message }, 409, "no-store");
    }
    return json({ error: "failed_to_create_rate", message }, 500, "no-store");
  }
}

export async function updateAdminRate(
  ctx: RateCardsAdminCtx,
  rateId: string,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const existing = (await db
    .prepare("SELECT location_id FROM rates WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, rateId)
    .first()) as any | null;

  if (!existing) return json({ error: "rate_not_found" }, 404, "no-store");
  if (!verifyPropertyAuthorized(auth as Principal, existing.location_id)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }

  if (body.name !== undefined && (!body.name || typeof body.name !== "string" || !body.name.trim())) {
    return json({ error: "name_required", message: "Rate name cannot be empty." }, 400, "no-store");
  }

  const rawLoc = body.locationId !== undefined ? body.locationId : body.location_id;
  const locationId = rawLoc !== undefined
    ? typeof rawLoc === "string" ? rawLoc.trim() || null : null
    : existing.location_id;

  if (locationId && !verifyPropertyAuthorized(auth as Principal, locationId)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  const cleanStringOrNull = (val: unknown): string | null => {
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    return null;
  };

  const name = body.name !== undefined ? cleanStringOrNull(body.name) : null;
  const rawRateProductId = body.rateProductId !== undefined ? body.rateProductId : body.rate_product_id;
  if (rawRateProductId !== undefined) {
    const cleaned = cleanStringOrNull(rawRateProductId);
    if (!cleaned) {
      return json(
        {
          error: "rate_product_id_cannot_be_cleared",
          message: "Mews rate product authority (rate_product_id) cannot be cleared on an existing rate.",
        },
        400,
        "no-store",
      );
    }
  }
  const rateProductId = rawRateProductId !== undefined ? cleanStringOrNull(rawRateProductId) : null;
  let rawStatus = body.status !== undefined && typeof body.status === "string" ? body.status.toLowerCase().trim() : undefined;
  if (rawStatus === "active") rawStatus = "published";
  const status = rawStatus !== undefined && ["draft", "published", "archived"].includes(rawStatus)
    ? rawStatus
    : null;
  const rawMemberOnly = body.memberOnly !== undefined ? body.memberOnly : body.member_only;
  const memberOnly = rawMemberOnly !== undefined
    ? rawMemberOnly === true || rawMemberOnly === 1 ? 1 : 0
    : null;
  const rawStarts = body.startsAt !== undefined ? body.startsAt : body.starts_at;
  const startsAt = rawStarts !== undefined ? cleanStringOrNull(rawStarts) : null;
  const rawEnds = body.endsAt !== undefined ? body.endsAt : body.ends_at;
  const endsAt = rawEnds !== undefined ? cleanStringOrNull(rawEnds) : null;
  const eyebrow = body.eyebrow !== undefined ? cleanStringOrNull(body.eyebrow) : null;
  const headline = body.headline !== undefined ? cleanStringOrNull(body.headline) : null;
  const description = body.description !== undefined ? cleanStringOrNull(body.description) : null;
  const rawLongDesc = body.longDescription !== undefined ? body.longDescription : body.long_description;
  const longDescription = rawLongDesc !== undefined ? cleanStringOrNull(rawLongDesc) : null;
  const rawCta = body.ctaLabel !== undefined ? body.ctaLabel : body.cta_label;
  const ctaLabel = rawCta !== undefined ? cleanStringOrNull(rawCta) : null;

  try {
    await db
      .prepare(
        `
      UPDATE rates SET
        name = COALESCE(?3, name),
        location_id = ?4,
        rate_product_id = CASE WHEN ?5 = 1 THEN ?6 ELSE rate_product_id END,
        status = COALESCE(?7, status),
        member_only = COALESCE(?8, member_only),
        starts_at = CASE WHEN ?9 = 1 THEN ?10 ELSE starts_at END,
        ends_at = CASE WHEN ?11 = 1 THEN ?12 ELSE ends_at END,
        eyebrow = CASE WHEN ?13 = 1 THEN ?14 ELSE eyebrow END,
        headline = CASE WHEN ?15 = 1 THEN ?16 ELSE headline END,
        description = CASE WHEN ?17 = 1 THEN ?18 ELSE description END,
        long_description = CASE WHEN ?19 = 1 THEN ?20 ELSE long_description END,
        cta_label = CASE WHEN ?21 = 1 THEN ?22 ELSE cta_label END,
        updated_at = datetime('now')
      WHERE tenant_id = ?1 AND id = ?2
    `,
      )
      .bind(
        tenantId,
        rateId,
        name,
        locationId,
        (body.rateProductId !== undefined || body.rate_product_id !== undefined) ? 1 : 0,
        rateProductId,
        status,
        memberOnly,
        (body.startsAt !== undefined || body.starts_at !== undefined) ? 1 : 0,
        startsAt,
        (body.endsAt !== undefined || body.ends_at !== undefined) ? 1 : 0,
        endsAt,
        body.eyebrow !== undefined ? 1 : 0,
        eyebrow,
        body.headline !== undefined ? 1 : 0,
        headline,
        body.description !== undefined ? 1 : 0,
        description,
        (body.longDescription !== undefined || body.long_description !== undefined) ? 1 : 0,
        longDescription,
        (body.ctaLabel !== undefined || body.cta_label !== undefined) ? 1 : 0,
        ctaLabel,
      )
      .run();

    return getAdminRate(ctx, rateId, authorize);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_update_rate", message }, 500, "no-store");
  }
}

export async function deleteAdminRate(
  ctx: RateCardsAdminCtx,
  rateId: string,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const existing = (await db
    .prepare("SELECT location_id FROM rates WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, rateId)
    .first()) as any | null;

  if (!existing) return json({ error: "rate_not_found" }, 404, "no-store");
  if (!verifyPropertyAuthorized(auth as Principal, existing.location_id)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  if ((auth as Principal).authorizedProperties !== "all") {
    const defaultCheck = await db
      .prepare(
        `SELECT 1 FROM rate_cards rc
         JOIN rate_card_assignments rca ON rca.tenant_id = rc.tenant_id AND rca.card_id = rc.id
         WHERE rca.tenant_id = ?1 AND rca.rate_id = ?2 AND (rc.default_card = 1 OR rc.is_default_theme = 1)
         UNION
         SELECT 1 FROM rate_cards WHERE tenant_id = ?1 AND id = ?2 AND (default_card = 1 OR is_default_theme = 1)
         UNION
         SELECT 1 FROM rate_card_configuration WHERE tenant_id = ?1 AND rate_id = ?2 AND default_card = 1`
      )
      .bind(tenantId, rateId)
      .first();
    if (defaultCheck) {
      return json(
        {
          error: "forbidden_property_scope",
          message: "Portfolio authorization required to delete a rate associated with tenant-wide defaults",
        },
        403,
        "no-store",
      );
    }
  }

  const hasCard = (await db
    .prepare(
      "SELECT 1 FROM rate_card_assignments WHERE tenant_id = ?1 AND rate_id = ?2 UNION SELECT 1 FROM rate_card_configuration WHERE tenant_id = ?1 AND rate_id = ?2",
    )
    .bind(tenantId, rateId)
    .first()) !== null;

  if (hasCard) {
    const featureError = await requireRateCardsFeatureEnabled(ctx.env, tenantId);
    if (featureError) return featureError;
  }

  try {
    const statements: any[] = [];
    if (hasCard) {
      statements.push(
        db.prepare("DELETE FROM rate_card_configuration WHERE tenant_id = ?1 AND rate_id = ?2").bind(tenantId, rateId),
        db.prepare("DELETE FROM rate_card_assignments WHERE tenant_id = ?1 AND rate_id = ?2").bind(tenantId, rateId),
        db.prepare("DELETE FROM rate_cards WHERE tenant_id = ?1 AND id = ?2 AND NOT EXISTS (SELECT 1 FROM rate_card_assignments WHERE tenant_id = ?1 AND card_id = ?2)").bind(tenantId, rateId),
      );
    }
    statements.push(
      db.prepare("DELETE FROM rates WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, rateId),
    );
    await db.batch(statements);
    return json({ deleted: true, rateId }, 200, "no-store");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_delete_rate", message }, 500, "no-store");
  }
}

// ============================================================================
// Admin Rate Cards API (Merchandising Catalog & Assignment)
// ============================================================================

export async function listAdminRateCards(
  ctx: RateCardsAdminCtx,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const url = new URL(ctx.request.url);
  const locationId = url.searchParams.get("locationId")?.trim() || null;

  if (locationId && !verifyPropertyAuthorized(auth as Principal, locationId)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  try {
    const cardsQuery = `
      SELECT
        c.id,
        c.name AS card_name,
        c.eyebrow,
        c.headline,
        c.description,
        c.cta_label,
        c.full_card_path,
        c.compact_card_path,
        c.horizontal_card_path,
        c.theme_id,
        c.desktop_overlay_position_code,
        c.mobile_overlay_position_code,
        c.is_default_theme,
        c.default_card,
        c.created_at,
        c.updated_at,
        t.name AS theme_name,
        t.code AS theme_code,
        t.button_color_code,
        t.text_color_code,
        t.accent_color_code,
        t.card_fill_color_code,
        t.button_style_code,
        t.border_style_code,
        t.font_pair_code
      FROM rate_cards c
      LEFT JOIN ref_themes t ON t.tenant_id = c.tenant_id AND t.code = c.theme_id
      WHERE c.tenant_id = ?1
      ORDER BY c.default_card DESC, c.name ASC, c.id ASC
    `;

    let assignQuery = `
      SELECT
        rca.card_id,
        r.id AS rate_id,
        r.name AS rate_name,
        r.rate_product_id,
        r.location_id,
        r.status AS rate_status,
        r.member_only
      FROM rate_card_assignments rca
      JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
      WHERE rca.tenant_id = ?1
    `;
    const assignBindings: unknown[] = [tenantId];

    if (locationId) {
      assignQuery += ` AND r.location_id = ?2`;
      assignBindings.push(locationId);
    } else if ((auth as Principal).authorizedProperties !== "all") {
      const allowed = (auth as Principal).authorizedProperties as string[];
      if (allowed.length === 0) {
        assignQuery += ` AND 1 = 0`;
      } else {
        const placeholders = allowed.map((_, i) => `?${i + 2}`).join(", ");
        assignQuery += ` AND (r.location_id IS NULL OR r.location_id IN (${placeholders}))`;
        assignBindings.push(...allowed);
      }
    }

    const [cardsResult, assignResult] = await Promise.all([
      db.prepare(cardsQuery).bind(tenantId).all(),
      db.prepare(assignQuery).bind(...assignBindings).all(),
    ]);

    const assignmentsByCardId = new Map<string, any[]>();
    for (const row of assignResult.results ?? []) {
      const cardId = String((row as any).card_id);
      if (!assignmentsByCardId.has(cardId)) {
        assignmentsByCardId.set(cardId, []);
      }
      assignmentsByCardId.get(cardId)!.push(row);
    }

    const isPropertyScoped = Boolean(locationId || (auth as Principal).authorizedProperties !== "all");

    const cards = (cardsResult.results ?? [])
      .filter((cRow: any) => {
        const cardId = String(cRow.id);
        const assigned = assignmentsByCardId.get(cardId) ?? [];
        if (isPropertyScoped) {
          return assigned.length > 0;
        }
        return true;
      })
      .map((row: any) => {
        const cardId = String(row.id);
        const assigned = assignmentsByCardId.get(cardId) ?? [];
        const firstRate = assigned[0];

        return {
          id: cardId,
          cardId,
          card_id: cardId,
          name: row.card_name ? String(row.card_name) : null,
          tenantId,
          tenant_id: tenantId,
          rateId: firstRate ? String(firstRate.rate_id) : cardId,
          rate_id: firstRate ? String(firstRate.rate_id) : cardId,
          rateName: firstRate ? String(firstRate.rate_name) : String(row.card_name ?? row.headline ?? cardId),
          rate_name: firstRate ? String(firstRate.rate_name) : String(row.card_name ?? row.headline ?? cardId),
          rateProductId: firstRate?.rate_product_id ? String(firstRate.rate_product_id) : null,
          rate_product_id: firstRate?.rate_product_id ? String(firstRate.rate_product_id) : null,
          locationId: firstRate?.location_id ? String(firstRate.location_id) : null,
          location_id: firstRate?.location_id ? String(firstRate.location_id) : null,
          rateStatus: firstRate ? String(firstRate.rate_status) : "published",
          rate_status: firstRate ? String(firstRate.rate_status) : "published",
          status: firstRate ? String(firstRate.rate_status) : "published",
          memberOnly: Boolean(firstRate?.member_only),
          member_only: firstRate?.member_only ? 1 : 0,
          assignedRateIds: assigned.map((r: any) => String(r.rate_id)),
          assigned_rate_ids: assigned.map((r: any) => String(r.rate_id)),
          assignedRates: assigned.map((r: any) => ({
            id: String(r.rate_id),
            rateId: String(r.rate_id),
            rate_id: String(r.rate_id),
            name: String(r.rate_name),
            rateName: String(r.rate_name),
            rate_name: String(r.rate_name),
            locationId: r.location_id ? String(r.location_id) : null,
            location_id: r.location_id ? String(r.location_id) : null,
            rateProductId: r.rate_product_id ? String(r.rate_product_id) : null,
            rate_product_id: r.rate_product_id ? String(r.rate_product_id) : null,
            status: String(r.rate_status),
          })),
          eyebrow: row.eyebrow ? String(row.eyebrow) : null,
          headline: String(row.headline ?? row.card_name ?? ""),
          description: String(row.description ?? ""),
          ctaLabel: row.cta_label ? String(row.cta_label) : null,
          cta_label: row.cta_label ? String(row.cta_label) : null,
          fullCardPath: row.full_card_path ? String(row.full_card_path) : null,
          full_card_path: row.full_card_path ? String(row.full_card_path) : null,
          compactCardPath: row.compact_card_path ? String(row.compact_card_path) : null,
          compact_card_path: row.compact_card_path ? String(row.compact_card_path) : null,
          horizontalCardPath: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
          horizontal_card_path: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
          themeId: row.theme_id ? String(row.theme_id) : null,
          theme_id: row.theme_id ? String(row.theme_id) : null,
          themeName: row.theme_name ? String(row.theme_name) : null,
          theme_name: row.theme_name ? String(row.theme_name) : null,
          themeCode: row.theme_code ? String(row.theme_code) : null,
          theme_code: row.theme_code ? String(row.theme_code) : null,
          desktopOverlayPosition: String(row.desktop_overlay_position_code ?? "normal"),
          desktop_overlay_position: String(row.desktop_overlay_position_code ?? "normal"),
          desktopOverlayPositionCode: String(row.desktop_overlay_position_code ?? "normal"),
          desktop_overlay_position_code: String(row.desktop_overlay_position_code ?? "normal"),
          mobileOverlayPosition: String(row.mobile_overlay_position_code ?? "normal"),
          mobile_overlay_position: String(row.mobile_overlay_position_code ?? "normal"),
          mobileOverlayPositionCode: String(row.mobile_overlay_position_code ?? "normal"),
          mobile_overlay_position_code: String(row.mobile_overlay_position_code ?? "normal"),
          isDefaultTheme: Boolean(row.is_default_theme),
          is_default_theme: row.is_default_theme ? 1 : 0,
          defaultCard: Boolean(row.default_card),
          default_card: row.default_card ? 1 : 0,
          createdAt: String(row.created_at),
          created_at: String(row.created_at),
          updatedAt: String(row.updated_at),
          updated_at: String(row.updated_at),
        };
      });

    return json({ cards, items: cards }, 200, "no-store");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_list_rate_cards", message }, 500, "no-store");
  }
}

export async function getAdminRateCard(
  ctx: RateCardsAdminCtx,
  targetId: string,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let row = (await db
    .prepare(
      `
    SELECT
      c.*,
      t.name AS theme_name,
      t.code AS theme_code
    FROM rate_cards c
    LEFT JOIN ref_themes t ON t.tenant_id = c.tenant_id AND t.code = c.theme_id
    WHERE c.tenant_id = ?1 AND c.id = ?2
  `,
    )
    .bind(tenantId, targetId)
    .first()) as any | null;

  let matchedRateId: string | null = null;
  if (!row) {
    const assignRow = (await db
      .prepare(
        `
      SELECT
        c.*,
        t.name AS theme_name,
        t.code AS theme_code,
        rca.rate_id
      FROM rate_card_assignments rca
      JOIN rate_cards c ON c.tenant_id = rca.tenant_id AND c.id = rca.card_id
      LEFT JOIN ref_themes t ON t.tenant_id = c.tenant_id AND t.code = c.theme_id
      WHERE rca.tenant_id = ?1 AND rca.rate_id = ?2
    `,
      )
      .bind(tenantId, targetId)
      .first()) as any | null;

    if (assignRow) {
      row = assignRow;
      matchedRateId = String(assignRow.rate_id);
    }
  }

  if (!row) return json({ error: "rate_card_not_found" }, 404, "no-store");

  const cardId = String(row.id);

  const assignRows = (await db
    .prepare(
      `
    SELECT
      r.id AS rate_id,
      r.name AS rate_name,
      r.rate_product_id,
      r.location_id,
      r.status AS rate_status,
      r.member_only
    FROM rate_card_assignments rca
    JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
    WHERE rca.tenant_id = ?1 AND rca.card_id = ?2
  `,
    )
    .bind(tenantId, cardId)
    .all()).results ?? [];

  const isScoped = (auth as Principal).authorizedProperties !== "all";
  if (isScoped) {
    const allowed = (auth as Principal).authorizedProperties as string[];
    const hasAuth = assignRows.length > 0 && assignRows.some((r: any) => !r.location_id || allowed.includes(String(r.location_id)));
    if (!hasAuth) {
      return json({ error: "forbidden_property_scope" }, 403, "no-store");
    }
  }

  const visibleAssignRows = isScoped
    ? assignRows.filter((r: any) => !r.location_id || ((auth as Principal).authorizedProperties as string[]).includes(String(r.location_id)))
    : assignRows;

  const primaryRate = matchedRateId
    ? visibleAssignRows.find((r: any) => String(r.rate_id) === matchedRateId) ?? visibleAssignRows[0]
    : visibleAssignRows[0];

  const card = {
    id: cardId,
    cardId,
    card_id: cardId,
    name: row.name ? String(row.name) : null,
    tenantId,
    tenant_id: tenantId,
    rateId: primaryRate ? String(primaryRate.rate_id) : cardId,
    rate_id: primaryRate ? String(primaryRate.rate_id) : cardId,
    rateName: primaryRate ? String(primaryRate.rate_name) : String(row.name ?? row.headline ?? cardId),
    rate_name: primaryRate ? String(primaryRate.rate_name) : String(row.name ?? row.headline ?? cardId),
    rateProductId: primaryRate?.rate_product_id ? String(primaryRate.rate_product_id) : null,
    rate_product_id: primaryRate?.rate_product_id ? String(primaryRate.rate_product_id) : null,
    locationId: primaryRate?.location_id ? String(primaryRate.location_id) : null,
    location_id: primaryRate?.location_id ? String(primaryRate.location_id) : null,
    rateStatus: primaryRate ? String(primaryRate.rate_status) : "published",
    rate_status: primaryRate ? String(primaryRate.rate_status) : "published",
    status: primaryRate ? String(primaryRate.rate_status) : "published",
    memberOnly: Boolean(primaryRate?.member_only),
    member_only: primaryRate?.member_only ? 1 : 0,
    assignedRateIds: visibleAssignRows.map((r: any) => String(r.rate_id)),
    assigned_rate_ids: visibleAssignRows.map((r: any) => String(r.rate_id)),
    assignedRates: visibleAssignRows.map((r: any) => ({
      id: String(r.rate_id),
      rateId: String(r.rate_id),
      rate_id: String(r.rate_id),
      name: String(r.rate_name),
      rateName: String(r.rate_name),
      rate_name: String(r.rate_name),
      locationId: r.location_id ? String(r.location_id) : null,
      location_id: r.location_id ? String(r.location_id) : null,
      rateProductId: r.rate_product_id ? String(r.rate_product_id) : null,
      rate_product_id: r.rate_product_id ? String(r.rate_product_id) : null,
      status: String(r.rate_status),
    })),
    eyebrow: row.eyebrow ? String(row.eyebrow) : null,
    headline: String(row.headline ?? row.name ?? ""),
    description: String(row.description ?? ""),
    ctaLabel: row.cta_label ? String(row.cta_label) : null,
    cta_label: row.cta_label ? String(row.cta_label) : null,
    fullCardPath: row.full_card_path ? String(row.full_card_path) : null,
    full_card_path: row.full_card_path ? String(row.full_card_path) : null,
    compactCardPath: row.compact_card_path ? String(row.compact_card_path) : null,
    compact_card_path: row.compact_card_path ? String(row.compact_card_path) : null,
    horizontalCardPath: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
    horizontal_card_path: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
    themeId: row.theme_id ? String(row.theme_id) : null,
    theme_id: row.theme_id ? String(row.theme_id) : null,
    themeName: row.theme_name ? String(row.theme_name) : null,
    theme_name: row.theme_name ? String(row.theme_name) : null,
    themeCode: row.theme_code ? String(row.theme_code) : null,
    theme_code: row.theme_code ? String(row.theme_code) : null,
    desktopOverlayPosition: String(row.desktop_overlay_position_code ?? "normal"),
    desktop_overlay_position: String(row.desktop_overlay_position_code ?? "normal"),
    desktopOverlayPositionCode: String(row.desktop_overlay_position_code ?? "normal"),
    desktop_overlay_position_code: String(row.desktop_overlay_position_code ?? "normal"),
    mobileOverlayPosition: String(row.mobile_overlay_position_code ?? "normal"),
    mobile_overlay_position: String(row.mobile_overlay_position_code ?? "normal"),
    mobileOverlayPositionCode: String(row.mobile_overlay_position_code ?? "normal"),
    mobile_overlay_position_code: String(row.mobile_overlay_position_code ?? "normal"),
    isDefaultTheme: Boolean(row.is_default_theme),
    is_default_theme: row.is_default_theme ? 1 : 0,
    defaultCard: Boolean(row.default_card),
    default_card: row.default_card ? 1 : 0,
    createdAt: String(row.created_at),
    created_at: String(row.created_at),
    updatedAt: String(row.updated_at),
    updated_at: String(row.updated_at),
  };

  return json({ card, item: card }, 200, "no-store");
}

export async function saveAdminRateCard(
  ctx: RateCardsAdminCtx,
  targetId: string,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  // Feature flag governance: preserving configurations when off, blocking modifications
  const featureError = await requireRateCardsFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400, "no-store");
  }

  const rate = (await db
    .prepare("SELECT location_id, name, eyebrow, headline, description, cta_label FROM rates WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, targetId)
    .first()) as any | null;

  if (rate && !verifyPropertyAuthorized(auth as Principal, rate.location_id)) {
    return json({ error: "forbidden_property_scope" }, 403, "no-store");
  }

  let cardId: string;
  const rawBodyCardId = body.cardId ?? body.card_id ?? (body.id && body.id !== targetId ? body.id : undefined);
  if (typeof rawBodyCardId === "string" && rawBodyCardId.trim()) {
    cardId = rawBodyCardId.trim();
  } else if (rate) {
    const existingAssign = (await db
      .prepare("SELECT card_id FROM rate_card_assignments WHERE tenant_id = ?1 AND rate_id = ?2")
      .bind(tenantId, targetId)
      .first()) as any | null;
    cardId = existingAssign?.card_id ? String(existingAssign.card_id) : targetId;
  } else {
    cardId = targetId;
  }

  const existingCard = (await db
    .prepare("SELECT * FROM rate_cards WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, cardId)
    .first()) as any | null;

  const rawThemeId = body.themeId !== undefined ? body.themeId : body.theme_id !== undefined ? body.theme_id : existingCard?.theme_id;
  const themeId = typeof rawThemeId === "string" && rawThemeId.trim() ? rawThemeId.trim() : null;
  if (themeId) {
    const themeRow = await db
      .prepare("SELECT 1 FROM ref_themes WHERE tenant_id = ?1 AND code = ?2")
      .bind(tenantId, themeId)
      .first();
    if (!themeRow) {
      return json({ error: "invalid_theme", message: `Theme ${themeId} does not exist.` }, 400, "no-store");
    }
  }

  const rawDesktop = body.desktopOverlayPosition ?? body.desktop_overlay_position ?? body.desktopOverlayPositionCode ?? body.desktop_overlay_position_code ?? existingCard?.desktop_overlay_position_code ?? "normal";
  const desktopPos = typeof rawDesktop === "string" && rawDesktop.trim()
    ? rawDesktop.trim().toLowerCase()
    : "normal";
  const rawMobile = body.mobileOverlayPosition ?? body.mobile_overlay_position ?? body.mobileOverlayPositionCode ?? body.mobile_overlay_position_code ?? existingCard?.mobile_overlay_position_code ?? "normal";
  const mobilePos = typeof rawMobile === "string" && rawMobile.trim()
    ? rawMobile.trim().toLowerCase()
    : "normal";

  if (!ALLOWED_OVERLAY_POSITIONS.has(desktopPos)) {
    return json({ error: "invalid_overlay_position", field: "desktopOverlayPosition" }, 400, "no-store");
  }
  if (!ALLOWED_OVERLAY_POSITIONS.has(mobilePos)) {
    return json({ error: "invalid_overlay_position", field: "mobileOverlayPosition" }, 400, "no-store");
  }

  const rawDefTheme = body.isDefaultTheme !== undefined ? body.isDefaultTheme : body.is_default_theme;
  const isDefaultTheme = rawDefTheme !== undefined ? (rawDefTheme === true || rawDefTheme === 1 ? 1 : 0) : existingCard?.is_default_theme ?? 0;
  if (isDefaultTheme === 1 && !themeId) {
    return json(
      { error: "default_theme_requires_theme", message: "Cannot mark card as default theme without an assigned theme." },
      400,
      "no-store",
    );
  }

  const rawDefCard = body.defaultCard !== undefined ? body.defaultCard : body.default_card;
  const defaultCard = rawDefCard !== undefined ? (rawDefCard === true || rawDefCard === 1 ? 1 : 0) : existingCard?.default_card ?? 0;

  const cardName = body.name !== undefined
    ? (typeof body.name === "string" ? body.name.trim() || null : null)
    : (existingCard?.name ?? rate?.name ?? null);

  const eyebrow = body.eyebrow !== undefined
    ? (typeof body.eyebrow === "string" ? body.eyebrow.trim() || null : null)
    : (existingCard?.eyebrow ?? null);
  const headline = body.headline !== undefined
    ? (typeof body.headline === "string" ? body.headline.trim() || null : null)
    : (existingCard?.headline ?? rate?.headline ?? rate?.name ?? cardName ?? "Rate Card");
  const description = body.description !== undefined
    ? (typeof body.description === "string" ? body.description.trim() || null : null)
    : (existingCard?.description ?? null);
  const rawCta = body.ctaLabel !== undefined ? body.ctaLabel : body.cta_label;
  const ctaLabel = rawCta !== undefined
    ? (typeof rawCta === "string" ? rawCta.trim() || null : null)
    : (existingCard?.cta_label ?? null);

  const rawFull = body.fullCardPath !== undefined ? body.fullCardPath : body.full_card_path;
  const fullCardPath = rawFull !== undefined
    ? (typeof rawFull === "string" ? rawFull.trim() || null : null)
    : (existingCard?.full_card_path ?? null);
  const rawCompact = body.compactCardPath !== undefined ? body.compactCardPath : body.compact_card_path;
  const compactCardPath = rawCompact !== undefined
    ? (typeof rawCompact === "string" ? rawCompact.trim() || null : null)
    : (existingCard?.compact_card_path ?? null);
  const rawHoriz = body.horizontalCardPath !== undefined ? body.horizontalCardPath : body.horizontal_card_path;
  const horizontalCardPath = rawHoriz !== undefined
    ? (typeof rawHoriz === "string" ? rawHoriz.trim() || null : null)
    : (existingCard?.horizontal_card_path ?? null);

  const rateIdsToAssign: string[] = [];
  if (rate) {
    rateIdsToAssign.push(targetId);
  }
  const explicitRateId = body.rateId ?? body.rate_id;
  if (typeof explicitRateId === "string" && explicitRateId.trim() && !rateIdsToAssign.includes(explicitRateId.trim())) {
    rateIdsToAssign.push(explicitRateId.trim());
  }
  const explicitRateIds = body.rateIds ?? body.rate_ids ?? body.assignedRateIds ?? body.assigned_rate_ids;
  if (Array.isArray(explicitRateIds)) {
    for (const rId of explicitRateIds) {
      if (typeof rId === "string" && rId.trim() && !rateIdsToAssign.includes(rId.trim())) {
        rateIdsToAssign.push(rId.trim());
      }
    }
  }

  for (const rId of rateIdsToAssign) {
    const rRow = (await db.prepare("SELECT location_id FROM rates WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, rId).first()) as any | null;
    if (!rRow || !verifyPropertyAuthorized(auth as Principal, rRow.location_id)) {
      return json({ error: "forbidden_property_scope", rateId: rId }, 403, "no-store");
    }
  }

  if ((auth as Principal).authorizedProperties !== "all") {
    const existingDefaultCard = existingCard?.default_card ? 1 : 0;
    const existingDefaultTheme = existingCard?.is_default_theme ? 1 : 0;
    const existingThemeId = existingCard?.theme_id ?? null;

    if (defaultCard !== existingDefaultCard) {
      return json(
        {
          error: "forbidden_property_scope",
          message: "Portfolio authorization required to change tenant-wide default card designation",
        },
        403,
        "no-store",
      );
    }

    if (isDefaultTheme !== existingDefaultTheme) {
      return json(
        {
          error: "forbidden_property_scope",
          message: "Portfolio authorization required to change tenant-wide default theme designation",
        },
        403,
        "no-store",
      );
    }

    if (existingDefaultTheme === 1 && themeId !== existingThemeId) {
      return json(
        {
          error: "forbidden_property_scope",
          message: "Portfolio authorization required to change the effective theme of a default theme card",
        },
        403,
        "no-store",
      );
    }

    if (existingCard) {
      const existingAssignments = (await db
        .prepare(
          `SELECT r.id, r.location_id
           FROM rate_card_assignments rca
           JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
           WHERE rca.tenant_id = ?1 AND rca.card_id = ?2`
        )
        .bind(tenantId, cardId)
        .all()).results ?? [];

      if (existingAssignments.some((r: any) => !verifyPropertyAuthorized(auth as Principal, r.location_id))) {
        return json({ error: "forbidden_property_scope", message: "Cannot modify a shared card assigned to unauthorized properties" }, 403, "no-store");
      }

      if (existingAssignments.length === 0 && rateIdsToAssign.length === 0) {
        return json({ error: "forbidden_property_scope", message: "Property-scoped admins cannot modify standalone cards without assigning an authorized rate" }, 403, "no-store");
      }
    } else if (rateIdsToAssign.length === 0) {
      return json({ error: "forbidden_property_scope", message: "Property-scoped admins cannot create standalone cards without assigning an authorized rate" }, 403, "no-store");
    }
  }

  try {
    const statements: any[] = [];

    if (isDefaultTheme === 1) {
      statements.push(
        db
          .prepare("UPDATE rate_cards SET is_default_theme = 0 WHERE tenant_id = ?1 AND id != ?2")
          .bind(tenantId, cardId),
      );
    }

    if (defaultCard === 1) {
      statements.push(
        db
          .prepare("UPDATE rate_cards SET default_card = 0 WHERE tenant_id = ?1 AND id != ?2")
          .bind(tenantId, cardId),
      );
      statements.push(
        db
          .prepare("UPDATE rate_card_configuration SET default_card = 0 WHERE tenant_id = ?1")
          .bind(tenantId),
      );
      statements.push(
        db
          .prepare(
            `UPDATE rate_card_configuration SET default_card = 1
             WHERE tenant_id = ?1 AND rate_id IN (
               SELECT rate_id FROM rate_card_assignments WHERE tenant_id = ?1 AND card_id = ?2
             )`
          )
          .bind(tenantId, cardId),
      );
      for (const rId of rateIdsToAssign) {
        statements.push(
          db
            .prepare("UPDATE rate_card_configuration SET default_card = 1 WHERE tenant_id = ?1 AND rate_id = ?2")
            .bind(tenantId, rId),
        );
      }
    }

    statements.push(
      db
        .prepare(
          `
        INSERT INTO rate_cards (
          tenant_id, id, name, eyebrow, headline, description, cta_label,
          full_card_path, compact_card_path, horizontal_card_path,
          theme_id, desktop_overlay_position_code, mobile_overlay_position_code,
          is_default_theme, default_card, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, datetime('now'))
        ON CONFLICT(tenant_id, id) DO UPDATE SET
          name = COALESCE(excluded.name, rate_cards.name),
          eyebrow = excluded.eyebrow,
          headline = excluded.headline,
          description = excluded.description,
          cta_label = excluded.cta_label,
          full_card_path = excluded.full_card_path,
          compact_card_path = excluded.compact_card_path,
          horizontal_card_path = excluded.horizontal_card_path,
          theme_id = excluded.theme_id,
          desktop_overlay_position_code = excluded.desktop_overlay_position_code,
          mobile_overlay_position_code = excluded.mobile_overlay_position_code,
          is_default_theme = excluded.is_default_theme,
          default_card = excluded.default_card,
          updated_at = datetime('now')
      `,
        )
        .bind(
          tenantId,
          cardId,
          cardName,
          eyebrow,
          headline,
          description,
          ctaLabel,
          fullCardPath,
          compactCardPath,
          horizontalCardPath,
          themeId,
          desktopPos,
          mobilePos,
          isDefaultTheme,
          defaultCard,
        ),
    );

    for (const rId of rateIdsToAssign) {
      statements.push(
        db
          .prepare(
            `
          INSERT INTO rate_card_assignments (
            tenant_id, rate_id, card_id, updated_at
          ) VALUES (?1, ?2, ?3, datetime('now'))
          ON CONFLICT(tenant_id, rate_id) DO UPDATE SET
            card_id = excluded.card_id,
            updated_at = datetime('now')
        `,
          )
          .bind(tenantId, rId, cardId),
      );
    }

    const legacyThemeId = themeId
      ? ((await db
          .prepare("SELECT id FROM rate_card_themes WHERE tenant_id = ?1 AND (id = ?2 OR slug_name = ?2)")
          .bind(tenantId, themeId)
          .first()) as any)?.id ?? null
      : null;

    for (const rId of rateIdsToAssign) {
      statements.push(
        db
          .prepare(
            `
          INSERT INTO rate_card_configuration (
            tenant_id, rate_id, theme_id, default_card, desktop_overlay_position, mobile_overlay_position
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
          ON CONFLICT(tenant_id, rate_id) DO UPDATE SET
            theme_id = excluded.theme_id,
            default_card = excluded.default_card,
            desktop_overlay_position = excluded.desktop_overlay_position,
            mobile_overlay_position = excluded.mobile_overlay_position
        `,
          )
          .bind(tenantId, rId, legacyThemeId, defaultCard, desktopPos, mobilePos),
      );
    }

    await db.batch(statements);

    return getAdminRateCard(ctx, cardId, authorize);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_save_rate_card", message }, 500, "no-store");
  }
}

export async function deleteAdminRateCard(
  ctx: RateCardsAdminCtx,
  targetId: string,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  // Feature flag governance
  const featureError = await requireRateCardsFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const rate = (await db
    .prepare("SELECT location_id FROM rates WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, targetId)
    .first()) as any | null;

  if (rate) {
    if (!verifyPropertyAuthorized(auth as Principal, rate.location_id)) {
      return json({ error: "forbidden_property_scope" }, 403, "no-store");
    }

    const assignment = (await db
      .prepare("SELECT card_id FROM rate_card_assignments WHERE tenant_id = ?1 AND rate_id = ?2")
      .bind(tenantId, targetId)
      .first()) as any | null;
    const cardId = assignment ? String(assignment.card_id) : null;

    if ((auth as Principal).authorizedProperties !== "all") {
      const defaultRow = await db
        .prepare(
          `SELECT 1 FROM rate_cards WHERE tenant_id = ?1 AND (id = ?2 OR id = ?3) AND (default_card = 1 OR is_default_theme = 1)
           UNION
           SELECT 1 FROM rate_card_configuration WHERE tenant_id = ?1 AND rate_id = ?2 AND default_card = 1`
        )
        .bind(tenantId, targetId, cardId ?? targetId)
        .first();
      if (defaultRow) {
        return json(
          {
            error: "forbidden_property_scope",
            message: "Portfolio authorization required to delete a tenant-wide default card",
          },
          403,
          "no-store",
        );
      }
    }

    try {
      await db.batch([
        db.prepare("DELETE FROM rate_card_configuration WHERE tenant_id = ?1 AND rate_id = ?2").bind(tenantId, targetId),
        db.prepare("DELETE FROM rate_card_assignments WHERE tenant_id = ?1 AND rate_id = ?2").bind(tenantId, targetId),
      ]);

      if (cardId && cardId === targetId) {
        const remaining = await db
          .prepare("SELECT 1 FROM rate_card_assignments WHERE tenant_id = ?1 AND card_id = ?2")
          .bind(tenantId, cardId)
          .first();
        if (!remaining) {
          await db.prepare("DELETE FROM rate_cards WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, cardId).run();
        }
      }

      return json({ deleted: true, rateId: targetId, cardId }, 200, "no-store");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return json({ error: "failed_to_delete_rate_card", message }, 500, "no-store");
    }
  }

  const card = (await db
    .prepare("SELECT id, default_card, is_default_theme FROM rate_cards WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, targetId)
    .first()) as any | null;

  if (!card) {
    return json({ error: "rate_card_not_found" }, 404, "no-store");
  }

  const assignedRateRows = (await db
    .prepare(
      `SELECT r.id, r.location_id
       FROM rate_card_assignments rca
       JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
       WHERE rca.tenant_id = ?1 AND rca.card_id = ?2`
    )
    .bind(tenantId, targetId)
    .all()).results ?? [];

  if ((auth as Principal).authorizedProperties !== "all") {
    if (card.default_card === 1 || card.is_default_theme === 1) {
      return json(
        {
          error: "forbidden_property_scope",
          message: "Portfolio authorization required to delete a tenant-wide default card",
        },
        403,
        "no-store",
      );
    }

    const legacyDefault = await db
      .prepare(
        `SELECT 1 FROM rate_card_configuration
         WHERE tenant_id = ?1 AND default_card = 1
           AND (rate_id = ?2 OR rate_id IN (
             SELECT rate_id FROM rate_card_assignments WHERE tenant_id = ?1 AND card_id = ?2
           ))`,
      )
      .bind(tenantId, targetId)
      .first();
    if (legacyDefault) {
      return json(
        {
          error: "forbidden_property_scope",
          message: "Portfolio authorization required to delete a tenant-wide default card",
        },
        403,
        "no-store",
      );
    }

    if (assignedRateRows.length === 0) {
      return json({ error: "forbidden_property_scope", message: "Property-scoped admins cannot delete standalone cards" }, 403, "no-store");
    }
    if (assignedRateRows.some((r: any) => !verifyPropertyAuthorized(auth as Principal, r.location_id))) {
      return json({ error: "forbidden_property_scope", message: "Cannot delete a shared card assigned to unauthorized properties" }, 403, "no-store");
    }
  }

  try {
    const rIdsToClean = new Set<string>(assignedRateRows.map((r: any) => String(r.id)));
    rIdsToClean.add(targetId);

    const statements: any[] = [];
    for (const rId of rIdsToClean) {
      statements.push(
        db.prepare("DELETE FROM rate_card_configuration WHERE tenant_id = ?1 AND rate_id = ?2").bind(tenantId, rId),
      );
    }
    statements.push(
      db.prepare("DELETE FROM rate_card_assignments WHERE tenant_id = ?1 AND card_id = ?2").bind(tenantId, targetId),
      db.prepare("DELETE FROM rate_cards WHERE tenant_id = ?1 AND id = ?2").bind(tenantId, targetId),
    );

    await db.batch(statements);

    return json({ deleted: true, cardId: targetId }, 200, "no-store");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_delete_rate_card", message }, 500, "no-store");
  }
}

export async function getRateCardLookups(
  ctx: RateCardsAdminCtx,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "viewer");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  try {
    let ratesQuery = `
      SELECT id, name, location_id, rate_product_id, status
      FROM rates
      WHERE tenant_id = ?1
    `;
    const ratesBindings: unknown[] = [tenantId];
    if ((auth as Principal).authorizedProperties !== "all") {
      const allowed = (auth as Principal).authorizedProperties as string[];
      if (allowed.length === 0) {
        ratesQuery += ` AND 1 = 0`;
      } else {
        const placeholders = allowed.map((_, i) => `?${i + 2}`).join(", ");
        ratesQuery += ` AND (location_id IS NULL OR location_id IN (${placeholders}))`;
        ratesBindings.push(...allowed);
      }
    }
    ratesQuery += ` ORDER BY name ASC`;

    const [overlayResult, themesResult, ratesResult] = await Promise.all([
      db.prepare("SELECT code, name, sort_order FROM sys_overlay_positions ORDER BY sort_order ASC").all(),
      db
        .prepare(
          `
        SELECT code, name, button_color_code, text_color_code, accent_color_code, card_fill_color_code
        FROM ref_themes
        WHERE tenant_id = ?1
        ORDER BY name ASC
      `,
        )
        .bind(tenantId)
        .all(),
      db.prepare(ratesQuery).bind(...ratesBindings).all(),
    ]);

    const overlayPositions = (overlayResult.results ?? []).map((row: any) => ({
      code: String(row.code),
      name: String(row.name),
      sortOrder: Number(row.sort_order),
    }));

    const themes = (themesResult.results ?? []).map((row: any) => ({
      id: String(row.code),
      code: String(row.code),
      name: String(row.name),
      buttonColorCode: row.button_color_code ? String(row.button_color_code) : null,
      textColorCode: row.text_color_code ? String(row.text_color_code) : null,
      accentColorCode: row.accent_color_code ? String(row.accent_color_code) : null,
      cardFillColorCode: row.card_fill_color_code ? String(row.card_fill_color_code) : null,
    }));

    const rates = (ratesResult.results ?? []).map((row: any) => ({
      id: String(row.id),
      name: String(row.name),
      locationId: row.location_id ? String(row.location_id) : null,
      location_id: row.location_id ? String(row.location_id) : null,
      rateProductId: row.rate_product_id ? String(row.rate_product_id) : null,
      rate_product_id: row.rate_product_id ? String(row.rate_product_id) : null,
      status: String(row.status),
    }));

    return json({ overlayPositions, themes, rates }, 200, "no-store");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "failed_to_get_lookups", message }, 500, "no-store");
  }
}

// ============================================================================
// Artwork Storage & Upload API
// ============================================================================

export async function uploadRateCardArtwork(
  ctx: RateCardsAdminCtx,
  authorize: RateCardsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx.request, ctx.env, "admin");
  const tenantId = extractTenant(auth);
  if (tenantId instanceof Response) return tenantId;

  const featureError = await requireRateCardsFeatureEnabled(ctx.env, tenantId);
  if (featureError) return featureError;

  const rawEnv = ctx.env as unknown as Record<string, unknown>;
  const storageBucket = (rawEnv.BUCKET || rawEnv.MEDIA_BUCKET) as any;
  if (!storageBucket || typeof storageBucket.put !== "function") {
    return json({ error: "storage_binding_unavailable" }, 503, "no-store");
  }

  const contentType = (ctx.request.headers.get("content-type") || "").toLowerCase();
  const url = new URL(ctx.request.url);
  let rateId = url.searchParams.get("rateId")?.trim() || "";
  if (!rateId) {
    const pathMatch = url.pathname.match(/\/artwork\/([^/?]+)/);
    if (pathMatch && pathMatch[1] !== "upload") {
      rateId = decodeURIComponent(pathMatch[1]).trim();
    }
  }
  let variant = (url.searchParams.get("variant") || url.searchParams.get("slot") || "").trim().toLowerCase();

  let fileBytes: Uint8Array;
  let fileName = "";
  let mimeType = "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await ctx.request.formData();
    if (!rateId) {
      const formRateId = formData.get("rateId");
      if (typeof formRateId === "string" && formRateId.trim()) rateId = formRateId.trim();
    }
    if (!variant) {
      const formVariant = formData.get("variant") || formData.get("slot");
      if (typeof formVariant === "string" && formVariant.trim()) variant = formVariant.trim().toLowerCase();
    }
    if (!variant) variant = "full";

    const file = formData.get("file");
    if (!file || typeof (file as any).arrayBuffer !== "function") {
      return json({ error: "file_required" }, 400, "no-store");
    }
    const blob = file as Blob;
    if (blob.size > MAX_ARTWORK_FILE_BYTES) {
      return json({ error: "file_size_exceeds_limit" }, 413, "no-store");
    }
    fileBytes = new Uint8Array(await blob.arrayBuffer());
    fileName = (file as any).name || `artwork-${Date.now()}.webp`;
    mimeType = blob.type || "image/webp";
  } else {
    if (!variant) variant = "full";
    const buffer = await ctx.request.arrayBuffer();
    if (buffer.byteLength > MAX_ARTWORK_FILE_BYTES) {
      return json({ error: "file_size_exceeds_limit" }, 413, "no-store");
    }
    fileBytes = new Uint8Array(buffer);
    fileName = url.searchParams.get("filename")?.trim() || `artwork-${Date.now()}.webp`;
    mimeType = contentType || "image/webp";
  }

  if (!rateId) {
    return json({ error: "rate_id_required", message: "rateId query parameter or route parameter is required" }, 400, "no-store");
  }
  if (!["full", "compact", "horizontal"].includes(variant)) {
    return json({ error: "invalid_variant", message: "Variant must be full, compact, or horizontal." }, 400, "no-store");
  }

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const targetRate = (await db
    .prepare("SELECT location_id FROM rates WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, rateId)
    .first()) as any | null;

  const targetCard = (await db
    .prepare("SELECT id FROM rate_cards WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, rateId)
    .first()) as any | null;

  if (!targetRate && !targetCard) {
    return json({ error: "target_not_found", message: "Target rate or rate card not found" }, 404, "no-store");
  }

  let cardId = rateId;
  if (targetRate) {
    if (!verifyPropertyAuthorized(auth as Principal, targetRate.location_id)) {
      return json({ error: "forbidden_property_scope" }, 403, "no-store");
    }
    const assignRow = (await db
      .prepare("SELECT card_id FROM rate_card_assignments WHERE tenant_id = ?1 AND rate_id = ?2")
      .bind(tenantId, rateId)
      .first()) as any | null;
    if (assignRow?.card_id) {
      cardId = String(assignRow.card_id);
    }
  }

  if ((auth as Principal).authorizedProperties !== "all") {
    const assignments = (await db
      .prepare(
        `SELECT r.id, r.location_id
         FROM rate_card_assignments rca
         JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
         WHERE rca.tenant_id = ?1 AND rca.card_id = ?2`
      )
      .bind(tenantId, cardId)
      .all()).results ?? [];

    if (!targetRate && assignments.length === 0) {
      return json({ error: "forbidden_property_scope", message: "Property-scoped admins cannot upload artwork to standalone cards" }, 403, "no-store");
    }
    if (assignments.some((r: any) => !verifyPropertyAuthorized(auth as Principal, r.location_id))) {
      return json({ error: "forbidden_property_scope", message: "Cannot modify artwork on a shared card assigned to unauthorized properties" }, 403, "no-store");
    }
  }

  const cleanFileName = fileName.replace(/[^a-zA-Z0-9_\-\.]/g, "");
  const ext = cleanFileName.slice(cleanFileName.lastIndexOf(".")).toLowerCase();
  if (!ALLOWED_IMAGE_EXTENSIONS.includes(ext) || (!mimeType.startsWith("image/") && mimeType !== "application/octet-stream")) {
    return json(
      { error: "invalid_file_extension", message: `Allowed extensions: ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}` },
      400,
      "no-store",
    );
  }

  if (ext === ".svg") {
    const text = new TextDecoder().decode(fileBytes);
    if (/<script/i.test(text) || /javascript:/i.test(text) || /on\w+\s*=/i.test(text)) {
      return json(
        { error: "unsafe_svg_content", message: "SVG contains unsafe scripts or event handlers." },
        400,
        "no-store",
      );
    }
  }

  const timestamp = Date.now();
  const storageKey = `rate-cards/${tenantId}/${rateId}/${variant}/${timestamp}-${cleanFileName}`;

  try {
    await storageBucket.put(storageKey, fileBytes, {
      httpMetadata: { contentType: mimeType },
      customMetadata: { tenantId, rateId, variant },
    });

    const publicPath = `/assets/rate-cards/${storageKey}`;
    const col = variant === "compact" ? "compact_card_path" : variant === "horizontal" ? "horizontal_card_path" : "full_card_path";
    const statements = [
      db
        .prepare(
          `INSERT INTO rate_cards (tenant_id, id, ${col}, updated_at)
           VALUES (?1, ?2, ?3, datetime('now'))
           ON CONFLICT(tenant_id, id) DO UPDATE SET
             ${col} = excluded.${col},
             updated_at = datetime('now')`,
        )
        .bind(tenantId, cardId, publicPath),
    ];
    if (targetRate) {
      statements.push(
        db
          .prepare(
            `INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id, updated_at)
             VALUES (?1, ?2, ?3, datetime('now'))
             ON CONFLICT(tenant_id, rate_id) DO UPDATE SET
               card_id = excluded.card_id,
               updated_at = datetime('now')`,
          )
          .bind(tenantId, rateId, cardId),
      );
    }
    await db.batch(statements);

    return json({ ok: true, path: publicPath, storageKey, slot: variant }, 200, "no-store");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "storage_write_failed", message }, 500, "no-store");
  }
}

export async function getRateCardArtworkFile(ctx: RateCardsAdminCtx): Promise<Response> {
  const url = new URL(ctx.request.url);
  const match = url.pathname.match(/^\/(?:api\/admin\/rate-cards\/artwork|assets\/rate-cards)\/(.+)$/);
  if (!match) return json({ error: "not_found" }, 404);

  const storageKey = decodeURIComponent(match[1]);
  const rawEnv = ctx.env as unknown as Record<string, unknown>;
  const storageBucket = (rawEnv.BUCKET || rawEnv.MEDIA_BUCKET) as any;
  if (!storageBucket || typeof storageBucket.get !== "function") {
    return json({ error: "storage_binding_unavailable" }, 503);
  }

  try {
    const object = await storageBucket.get(storageKey);
    if (!object) return json({ error: "file_not_found" }, 404);

    const headers = new Headers();
    object.writeHttpMetadata?.(headers);
    headers.set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
    if (!headers.get("Content-Type")) {
      const ext = storageKey.slice(storageKey.lastIndexOf(".")).toLowerCase();
      if (ext === ".svg") headers.set("Content-Type", "image/svg+xml");
      else if (ext === ".png") headers.set("Content-Type", "image/png");
      else if (ext === ".jpg" || ext === ".jpeg") headers.set("Content-Type", "image/jpeg");
      else headers.set("Content-Type", "image/webp");
    }

    const contentType = headers.get("Content-Type") || "";
    if (contentType.includes("image/svg+xml") || storageKey.toLowerCase().endsWith(".svg")) {
      headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Content-Disposition", "inline");
    }

    return new Response(object.body, { headers });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: "storage_read_failed", message }, 500);
  }
}

// ============================================================================
// Guest Rate Cards Resolver (Mews Authority + D1)
// ============================================================================

export async function resolveGuestRateCards(
  env: Env,
  request?: Request,
  cacheControl?: string,
): Promise<Response> {
  const db = getDb(env);
  if (!db) return json({ error: "d1_not_configured" }, 503);
  let tenantId = env.TENANT_ID?.trim() || "urban-cowboy";
  let locationId: string | null = null;
  if (request) {
    try {
      const scope = await resolveGuestScope(request, env);
      tenantId = scope.tenantId;
      locationId = scope.locationId ?? null;
      if (locationId === null) {
        const properties = propertiesForEnv(env);
        if (properties.length !== 1) {
          return json({ error: "invalid_property_scope" }, 400, "no-store");
        }
        locationId = await resolvePropertyLocationId(db, env, tenantId, properties[0]!.key);
        if (!locationId) return json({ error: "d1_content_incomplete" }, 503, "no-store");
      }
    } catch (error) {
      const scopeFailure = guestScopeFailure(error);
      return json(
        { error: scopeFailure?.error ?? "d1_read_failed" },
        scopeFailure?.status ?? 503,
        "no-store",
      );
    }
  }

  const runtime = await rateCardsRuntimeState(db, tenantId);
  const decision = rateCardsRouteDecision(runtime);

  // If feature flag is explicitly disabled, return empty cards array
  if (!decision.serveCards) {
    return json({ cards: [] }, 200, "no-store");
  }

  const effectiveCache = cacheControl ?? decision.cacheControl;
  const locationClause = locationId === null
    ? ""
    : " AND (r.location_id IS NULL OR r.location_id = ?2)";
  const bindings = locationId === null ? [tenantId] : [tenantId, locationId];

  try {
      const rows = (await db
        .prepare(
          `
        SELECT
          rca.rate_id,
          c.id AS card_id,
          r.name AS rate_name,
          r.rate_product_id AS mews_rate_id,
          r.member_only,
          r.status,
          r.long_description,
          COALESCE(c.eyebrow, r.eyebrow) AS eyebrow,
          COALESCE(c.headline, r.headline, r.name) AS headline,
          COALESCE(c.description, r.description, '') AS description,
          COALESCE(c.cta_label, r.cta_label) AS cta_label,
          c.full_card_path,
          c.compact_card_path,
          c.horizontal_card_path,
          c.desktop_overlay_position_code,
          c.mobile_overlay_position_code,
          c.default_card,
          c.is_default_theme,
          c.theme_id,
          COALESCE(c.theme_id, fallback.theme_id) AS effective_theme_id,
          t.name AS theme_name,
          t.button_style_code,
          t.border_style_code,
          t.button_color_code,
          t.text_color_code,
          t.accent_color_code,
          t.card_fill_color_code,
          t.font_pair_code
        FROM rate_card_assignments rca
        JOIN rate_cards c ON c.tenant_id = rca.tenant_id AND c.id = rca.card_id
        JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
        LEFT JOIN rate_cards fallback ON fallback.tenant_id = c.tenant_id AND fallback.is_default_theme = 1
        LEFT JOIN ref_themes t ON t.tenant_id = c.tenant_id AND t.code = COALESCE(c.theme_id, fallback.theme_id)
         WHERE rca.tenant_id = ?1
           AND (r.status = 'published' OR r.status = 'active')${locationClause}
         ORDER BY c.default_card DESC, r.name ASC
       `,
        )
        .bind(...bindings)
        .all()).results;

      if (rows) {
        const cards: RateCardConfig[] = rows.map((row: any, index: number) => ({
          id: String(row.rate_id),
          name: String(row.rate_name),
          mewsRateId: row.mews_rate_id ? String(row.mews_rate_id) : null,
          isDefault: Boolean(row.default_card),
          active: row.status === "published" || row.status === "active",
          sortOrder: index,
          memberOnly: Boolean(row.member_only),
          desktopArtworkUrl: row.full_card_path ? String(row.full_card_path) : null,
          mobileArtworkUrl: row.compact_card_path ? String(row.compact_card_path) : null,
          horizontalArtworkUrl: row.horizontal_card_path ? String(row.horizontal_card_path) : null,
          desktopOverlayPosition: (row.desktop_overlay_position_code || "normal") as RateCardOverlayPosition,
          mobileOverlayPosition: (row.mobile_overlay_position_code || "normal") as RateCardOverlayPosition,
          buttonStyle: (row.button_style_code === "outline" ? "outline" : "filled") as RateCardButtonStyle,
          buttonColor: (row.button_color_code || "cowboy-umber") as RateCardColor,
          textColor: (row.text_color_code || "cowboy-umber") as RateCardColor,
          accentColor: (row.accent_color_code || "bandana-red") as RateCardColor,
          borderStyle: (row.border_style_code || "none") as RateCardBorderStyle,
          fontPair: (row.font_pair_code || "brothers-bianco") as RateCardFontPair,
          ctaLabel: row.cta_label ? String(row.cta_label) : null,
          eyebrow: row.eyebrow ? String(row.eyebrow) : null,
          headline: String(row.headline ?? row.rate_name),
          description: String(row.description ?? ""),
          supportingText: row.long_description ? String(row.long_description) : null,
        }));

        return json({ cards }, 200, effectiveCache ?? "no-store");
      }
  } catch (err: unknown) {
    console.warn("[rate-cards] D1 read failed", err);
    return json({ error: "d1_read_failed" }, 503);
  }
  return json({ error: "d1_read_failed" }, 503);
}
