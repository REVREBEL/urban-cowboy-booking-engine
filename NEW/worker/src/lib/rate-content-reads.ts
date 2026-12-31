import type { Env } from "../types/env.ts";
import {
  guestScopeFailure,
  propertiesForEnv,
  resolveGuestScope,
  resolvePropertyLocationId,
  type TenantScope,
} from "./guest-scope.ts";

const POLICY_ITEM_SLUG = "policy-language";
const CONFIGURABLE_RATE_CARDS_KEY = "booking.configurable_rate_cards";
const CACHE_HEADERS = "public, max-age=60, s-maxage=300";

export interface PolicyLanguage {
  refundableLanguage: string;
  refundableLanguageSubTitle: string;
  partiallyRefundableLanguage: string;
  partiallyRefundableLanguageSubTitle: string;
  nonRefundableLanguage: string;
  nonRefundableLanguageSubTitle: string;
  atTimeOfBooking: string;
  atTimeOfBookingSubTitle: string;
  nextDueDate: string;
  nextDueDateSubTitle: string;
}

const POLICY_LANGUAGE_SLUGS = {
  refundableLanguage: "refundable-language",
  refundableLanguageSubTitle: "refundable-language-sub-title",
  partiallyRefundableLanguage: "partially-refundable-language",
  partiallyRefundableLanguageSubTitle: "partially-refundable-language-sub-title",
  nonRefundableLanguage: "non-refundable-language",
  nonRefundableLanguageSubTitle: "non-refundable-language-sub-title",
  atTimeOfBooking: "at-time-of-booking",
  atTimeOfBookingSubTitle: "at-time-of-booking-sub-title",
  nextDueDate: "next-due-date",
  nextDueDateSubTitle: "next-due-date-sub-title",
} as const satisfies Record<keyof PolicyLanguage, string>;

export const POLICY_LANGUAGE_FIELDS = Object.keys(
  POLICY_LANGUAGE_SLUGS,
) as Array<keyof PolicyLanguage>;

const POLICY_LANGUAGE_COPY_FIELDS = {
  "policy_language.refundable_language": "refundableLanguage",
  "policy_language.refundable_language_subtitle": "refundableLanguageSubTitle",
  "policy_language.partially_refundable_language": "partiallyRefundableLanguage",
  "policy_language.partially_refundable_language_subtitle": "partiallyRefundableLanguageSubTitle",
  "policy_language.non_refundable_language": "nonRefundableLanguage",
  "policy_language.non_refundable_language_subtitle": "nonRefundableLanguageSubTitle",
  "policy_language.at_time_of_booking": "atTimeOfBooking",
  "policy_language.at_time_of_booking_subtitle": "atTimeOfBookingSubTitle",
  "policy_language.next_due_date": "nextDueDate",
  "policy_language.next_due_date_subtitle": "nextDueDateSubTitle",
} as const satisfies Record<string, keyof PolicyLanguage>;

type RateCardsRuntimeState = "enabled" | "disabled" | "unconfigured";

const json = (
  body: unknown,
  status = 200,
  cacheControl = "no-store",
  extraHeaders: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cacheControl,
      ...extraHeaders,
    },
  });

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const safeArtworkUrl = (value: unknown): string | null => {
  const candidate = text(value);
  if (!candidate) return null;
  return /^https:\/\//i.test(candidate) ||
    (candidate.startsWith("/") && !candidate.startsWith("//"))
    ? candidate
    : null;
};

interface PolicySourceItem {
  isArchived?: unknown;
  isDraft?: unknown;
  fieldData?: Record<string, unknown>;
}

function normalizePolicyLanguage(item: PolicySourceItem): Partial<PolicyLanguage> {
  if (item.isDraft === true || item.isArchived === true) return {};
  const fields = item.fieldData ?? (item as unknown as Record<string, unknown>);
  const result: Partial<PolicyLanguage> = {};
  for (const [key, slug] of Object.entries(POLICY_LANGUAGE_SLUGS) as Array<
    [keyof PolicyLanguage, string]
  >) {
    const value = text(fields[slug]);
    if (value) result[key] = value;
  }
  return result;
}

async function loadPolicyLanguageFromD1(
  db: D1Database,
  scope: TenantScope,
): Promise<{ language: PolicyLanguage } | null> {
  const query = scope.locationId
    ? `SELECT id, current_revision_id
         FROM content_items
        WHERE tenant_id = ?1 AND kind = 'policy' AND slug = ?2
          AND status = 'published' AND location_id = ?3`
    : `SELECT id, current_revision_id
         FROM content_items
        WHERE tenant_id = ?1 AND kind = 'policy' AND slug = ?2
          AND status = 'published'`;
  const rows =
    (
      await db
        .prepare(query)
        .bind(
          ...(scope.locationId
            ? [scope.tenantId, POLICY_ITEM_SLUG, scope.locationId]
            : [scope.tenantId, POLICY_ITEM_SLUG]),
        )
        .all<{ id: string; current_revision_id: string | null }>()
    ).results ?? [];

  // Without a single unambiguous published policy row, fail closed.
  if (rows.length !== 1 || !rows[0].current_revision_id) return null;

  const rev = await db
    .prepare(
      `SELECT payload_json
         FROM content_revisions
        WHERE content_item_id = ?1 AND id = ?2 AND published_at IS NOT NULL`,
    )
    .bind(rows[0].id, rows[0].current_revision_id)
    .first<{ payload_json: string }>();
  if (!rev?.payload_json) return null;

  let source: unknown;
  try {
    source = JSON.parse(rev.payload_json);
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

async function loadPolicyLanguageOverrides(
  db: D1Database,
  tenantId: string,
  locationId?: string | null,
): Promise<Partial<PolicyLanguage>> {
  const rows = locationId
    ? await db
        .prepare(
          `SELECT e.copy_key, e.effective_text
             FROM effective_app_copy_locations e
             JOIN sys_app_copy s ON s.copy_key = e.copy_key
            WHERE e.tenant_id = ?1 AND e.location_id = ?2
              AND s.group_id = 'policy-language'
              AND e.value_type = 'text' AND e.source <> 'system'`,
        )
        .bind(tenantId, locationId)
        .all<{ copy_key: string; effective_text: string | null }>()
    : await db
        .prepare(
          `SELECT e.copy_key, e.effective_text
             FROM effective_app_copy e
             JOIN sys_app_copy s ON s.copy_key = e.copy_key
            WHERE e.tenant_id = ?1
              AND s.group_id = 'policy-language'
              AND e.value_type = 'text' AND e.source <> 'system'`,
        )
        .bind(tenantId)
        .all<{ copy_key: string; effective_text: string | null }>();

  const result: Partial<PolicyLanguage> = {};
  for (const row of rows.results ?? []) {
    const field =
      POLICY_LANGUAGE_COPY_FIELDS[
        String(row.copy_key) as keyof typeof POLICY_LANGUAGE_COPY_FIELDS
      ];
    const value = String(row.effective_text ?? "");
    // Blank overrides inherit the canonical published policy copy.
    if (field && value.trim()) result[field] = value;
  }
  return result;
}

/** Guest read for published policy language + effective Wordsmith overrides. */
export async function servePolicyLanguage(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  try {
    const scope = await resolveGuestScope(request, env);
    const payload = await loadPolicyLanguageFromD1(env.DB, scope);
    if (!payload) return json({ error: "d1_content_incomplete" }, 503);
    const overrides = await loadPolicyLanguageOverrides(
      env.DB,
      scope.tenantId,
      scope.locationId,
    );
    return json(
      { language: { ...payload.language, ...overrides } },
      200,
      CACHE_HEADERS,
      { "X-Content-Source": "d1" },
    );
  } catch (error) {
    const failure = guestScopeFailure(error);
    if (failure) return json({ error: failure.error }, failure.status);
    return json({ error: "d1_read_failed" }, 503);
  }
}

async function readRateCardsRuntimeState(
  db: D1Database,
  tenantId: string,
): Promise<RateCardsRuntimeState> {
  try {
    const row = await db
      .prepare(
        `SELECT enabled, value, default_value
           FROM app_settings
          WHERE tenant_id = ?1 AND setting_key = ?2 AND is_global = 1 AND target_table IS NULL
          LIMIT 1`,
      )
      .bind(tenantId, CONFIGURABLE_RATE_CARDS_KEY)
      .first<{ enabled: number; value: string | null; default_value: string }>();
    if (!row) return "unconfigured";
    if (row.enabled !== 1) return "disabled";
    if (row.value === null || row.value === undefined) return "unconfigured";
    const parsed = JSON.parse(row.value);
    if (parsed === true) return "enabled";
    if (parsed === false) return "disabled";
    return "unconfigured";
  } catch {
    return "unconfigured";
  }
}

/** Guest read for published D1 rate-card assignments and resolved themes. */
export async function serveRateCards(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  let scope: TenantScope;
  let locationId: string | null;
  try {
    scope = await resolveGuestScope(request, env);
    locationId = scope.locationId ?? null;
    if (locationId === null) {
      const properties = propertiesForEnv(env);
      if (properties.length !== 1) {
        return json({ error: "invalid_property_scope" }, 400);
      }
      locationId = await resolvePropertyLocationId(
        env.DB,
        env,
        scope.tenantId,
        properties[0].key,
      );
      if (!locationId) return json({ error: "d1_content_incomplete" }, 503);
    }
  } catch (error) {
    const failure = guestScopeFailure(error);
    return json(
      { error: failure?.error ?? "d1_read_failed" },
      failure?.status ?? 503,
    );
  }

  const runtime = await readRateCardsRuntimeState(env.DB, scope.tenantId);
  if (runtime === "disabled") {
    return json({ cards: [] }, 200, "no-store", { "X-Content-Source": "d1" });
  }
  const cacheControl = runtime === "unconfigured" ? CACHE_HEADERS : "no-store";

  try {
    const query = `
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
        t.button_style_code,
        t.border_style_code,
        t.button_color_code,
        t.text_color_code,
        t.accent_color_code,
        t.font_pair_code
      FROM rate_card_assignments rca
      JOIN rate_cards c ON c.tenant_id = rca.tenant_id AND c.id = rca.card_id
      JOIN rates r ON r.tenant_id = rca.tenant_id AND r.id = rca.rate_id
      LEFT JOIN rate_cards fallback ON fallback.tenant_id = c.tenant_id AND fallback.is_default_theme = 1
      LEFT JOIN ref_themes t ON t.tenant_id = c.tenant_id AND t.code = COALESCE(c.theme_id, fallback.theme_id)
      WHERE rca.tenant_id = ?1
        AND (r.status = 'published' OR r.status = 'active')
        AND (r.location_id IS NULL OR r.location_id = ?2)
      ORDER BY c.default_card DESC, r.name ASC
    `;
    const rows =
      (await env.DB.prepare(query).bind(scope.tenantId, locationId).all<Record<string, unknown>>())
        .results ?? [];

    const cards = rows.map((row, index) => ({
      id: String(row.rate_id),
      name: String(row.rate_name),
      mewsRateId: row.mews_rate_id ? String(row.mews_rate_id) : null,
      isDefault: Boolean(row.default_card),
      active: row.status === "published" || row.status === "active",
      sortOrder: index,
      memberOnly: Boolean(row.member_only),
      desktopArtworkUrl: safeArtworkUrl(row.full_card_path),
      mobileArtworkUrl: safeArtworkUrl(row.compact_card_path),
      horizontalArtworkUrl: safeArtworkUrl(row.horizontal_card_path),
      desktopOverlayPosition: String(row.desktop_overlay_position_code || "normal"),
      mobileOverlayPosition: String(row.mobile_overlay_position_code || "normal"),
      buttonStyle: row.button_style_code === "outline" ? "outline" : "filled",
      buttonColor: String(row.button_color_code || "cowboy-umber"),
      textColor: String(row.text_color_code || "cowboy-umber"),
      accentColor: String(row.accent_color_code || "bandana-red"),
      borderStyle: String(row.border_style_code || "none"),
      fontPair: String(row.font_pair_code || "brothers-bianco"),
      ctaLabel: row.cta_label ? String(row.cta_label) : null,
      eyebrow: row.eyebrow ? String(row.eyebrow) : null,
      headline: String(row.headline ?? row.rate_name),
      description: String(row.description ?? ""),
      supportingText: row.long_description ? String(row.long_description) : null,
    }));

    return json({ cards }, 200, cacheControl, { "X-Content-Source": "d1" });
  } catch {
    return json({ error: "d1_read_failed" }, 503);
  }
}
