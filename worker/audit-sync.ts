/**
 * COW-166 — Audit Log and Data Sync Worker Service.
 *
 * Responsibilities:
 *   • Read-only, tenant- and property-scoped audit history (`GET /api/admin/audit-logs`)
 *     with recursive secret/PII redaction on `metadata_json` and historical referent
 *     preservation when target records have been deleted.
 *   • Mews reference sync status (`GET /api/admin/data-sync`) with stale/failure/
 *     unreconciled visibility across `mews_reference_sync`, `mews_mappings`, and
 *     canonical D1 entities (`locations`, `room_types`, `rates`, `extras`).
 *   • Authorized, idempotent Mews reference sync (`POST /api/admin/data-sync/mews-references`)
 *     delegating exclusively to the existing Mews `configuration/get` distributor
 *     service (`worker/mews/_lib.ts`) without altering Mews transactional authority
 *     over live availability, pricing, restrictions, reservations, or payments.
 */
import {
  DEFAULT_STALE_SYNC_THRESHOLD_HOURS,
  FORBIDDEN_TRANSACTIONAL_TYPES,
  STABLE_MEWS_REFERENCE_TYPES,
  SYNC_AUDIT_ACTIONS,
  redactAuditMetadata,
  sanitizeMewsReferencePayload,
  triggerMewsReferenceSyncSchema,
  type AuditLogEntryDto,
  type DataSyncStatusResponse,
  type MewsMappingItemDto,
  type MewsReferenceSyncItemDto,
  type SyncHealthState,
  type UnsyncedCanonicalItemDto,
} from "../src/types/audit-sync-contracts.ts";
import type { MewsReferenceType } from "../src/types/d1-contracts.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  requestedProperty,
  verifyLocationAuthorized,
  type AuthEnv,
  type Principal,
} from "./auth.ts";
import { mewsJson, propertiesForEnv, propertyByConfig, type Env } from "./mews/_lib.ts";

type EnvWithDb = AuthEnv & Partial<Env> & { DB?: D1Database };

type Stmt = {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success?: boolean }>;
  run(): Promise<unknown>;
};

type Db = {
  prepare(query: string): Stmt;
  batch(statements: Stmt[]): Promise<unknown>;
};

const JSON_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function fail(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
): Response {
  return json({ error, ...extra }, status, extraHeaders);
}

function isPortfolio(principal: Principal): boolean {
  return principal.authorizedProperties === "all";
}

function scopeArray(principal: Principal): string[] {
  return Array.isArray(principal.authorizedProperties) ? principal.authorizedProperties : [];
}

function parseSqliteTimestamp(value: string | null | undefined): number | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes("T")
    ? trimmed.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? trimmed
      : `${trimmed}Z`
    : `${trimmed.replace(" ", "T")}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

function localizedString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const map = value as Record<string, unknown>;
  for (const key of ["en-US", "en-GB", "en", "fr-FR"]) {
    if (typeof map[key] === "string" && map[key].trim()) {
      return map[key].trim();
    }
  }
  for (const entry of Object.values(map)) {
    if (typeof entry === "string" && entry.trim()) {
      return entry.trim();
    }
  }
  return null;
}

interface SchemaCapabilities {
  tables: Set<string>;
  syncColumns: Set<string>;
  isCandidateSyncSchema: boolean;
}

async function inspectSchema(db: Db): Promise<SchemaCapabilities> {
  const [tablesRes, syncColsRes] = await Promise.all([
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all<{ name: string }>()
      .catch(() => ({ results: [] as { name: string }[] })),
    db
      .prepare("PRAGMA table_info(mews_reference_sync)")
      .all<{ name: string }>()
      .catch(() => ({ results: [] as { name: string }[] })),
  ]);
  const tables = new Set((tablesRes.results ?? []).map((r) => String(r.name)));
  const syncColumns = new Set((syncColsRes.results ?? []).map((c) => String(c.name)));
  const isCandidateSyncSchema =
    syncColumns.has("reference_name") &&
    syncColumns.has("status") &&
    !syncColumns.has("payload_json");
  return { tables, syncColumns, isCandidateSyncSchema };
}

interface TenantLookupContext {
  locationsById: Map<string, { id: string; name: string; slug: string; mewsHotelId: string | null }>;
  buildingsById: Map<string, { id: string; name: string; locationId: string | null }>;
  roomTypesById: Map<
    string,
    { id: string; name: string; locationId: string | null; mewsRoomCategoryId: string | null }
  >;
  ratesById: Map<
    string,
    { id: string; name: string; locationId: string | null; rateProductId: string | null; status: string | null }
  >;
  extrasById: Map<
    string,
    { id: string; name: string; mewsProductId: string | null; status: string | null; locationIds: string[] }
  >;
  eventsById: Map<string, { id: string; title: string; locationId: string | null }>;
  outletsById: Map<string, { id: string; name: string; locationId: string | null }>;
  contentItemsById: Map<
    string,
    { id: string; slug: string; kind: string; locationId: string | null }
  >;
  usersById: Map<
    string,
    { id: string; displayName: string | null; role: string; locationIds: string[] }
  >;
  syncById: Map<
    string,
    { id: string; referenceType: string; referenceId: string; locationId: string | null }
  >;
}

async function loadTenantLookups(
  db: Db,
  tenantId: string,
  schema: SchemaCapabilities,
): Promise<TenantLookupContext> {
  const ctx: TenantLookupContext = {
    locationsById: new Map(),
    buildingsById: new Map(),
    roomTypesById: new Map(),
    ratesById: new Map(),
    extrasById: new Map(),
    eventsById: new Map(),
    outletsById: new Map(),
    contentItemsById: new Map(),
    usersById: new Map(),
    syncById: new Map(),
  };

  if (schema.tables.has("locations")) {
    const rows = await db
      .prepare("SELECT id, name, slug, mews_hotel_id FROM locations WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; name: string; slug: string; mews_hotel_id?: string | null }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.locationsById.set(r.id, {
        id: r.id,
        name: r.name,
        slug: r.slug,
        mewsHotelId: r.mews_hotel_id ?? null,
      });
    }
  }

  if (schema.tables.has("buildings")) {
    const rows = await db
      .prepare("SELECT id, name, location_id FROM buildings WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; name: string; location_id: string | null }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.buildingsById.set(r.id, { id: r.id, name: r.name, locationId: r.location_id ?? null });
    }
  }

  if (schema.tables.has("room_types")) {
    const rows = await db
      .prepare(
        "SELECT id, name, location_id, mews_room_category_id FROM room_types WHERE tenant_id = ?1",
      )
      .bind(tenantId)
      .all<{
        id: string;
        name: string;
        location_id: string | null;
        mews_room_category_id?: string | null;
      }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.roomTypesById.set(r.id, {
        id: r.id,
        name: r.name,
        locationId: r.location_id ?? null,
        mewsRoomCategoryId: r.mews_room_category_id ?? null,
      });
    }
  }

  if (schema.tables.has("rates")) {
    const rows = await db
      .prepare("SELECT id, name, location_id, rate_product_id, status FROM rates WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{
        id: string;
        name: string;
        location_id: string | null;
        rate_product_id?: string | null;
        status?: string | null;
      }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.ratesById.set(r.id, {
        id: r.id,
        name: r.name,
        locationId: r.location_id ?? null,
        rateProductId: r.rate_product_id ?? null,
        status: r.status ?? null,
      });
    }
  }

  if (schema.tables.has("extras")) {
    const extraLocMap = new Map<string, string[]>();
    if (schema.tables.has("location_extras")) {
      const locExtraRows = await db
        .prepare("SELECT extra_id, location_id FROM location_extras WHERE tenant_id = ?1")
        .bind(tenantId)
        .all<{ extra_id: string; location_id: string }>()
        .catch(() => ({ results: [] }));
      for (const le of locExtraRows.results ?? []) {
        const list = extraLocMap.get(le.extra_id) ?? [];
        list.push(le.location_id);
        extraLocMap.set(le.extra_id, list);
      }
    }
    const rows = await db
      .prepare("SELECT id, name, mews_product_id, status FROM extras WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; name: string; mews_product_id?: string | null; status?: string | null }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.extrasById.set(r.id, {
        id: r.id,
        name: r.name,
        mewsProductId: r.mews_product_id ?? null,
        status: r.status ?? null,
        locationIds: extraLocMap.get(r.id) ?? [],
      });
    }
  }

  if (schema.tables.has("events")) {
    const rows = await db
      .prepare("SELECT id, title, location_id FROM events WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; title: string; location_id: string | null }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.eventsById.set(r.id, { id: r.id, title: r.title, locationId: r.location_id ?? null });
    }
  }

  if (schema.tables.has("outlets")) {
    const rows = await db
      .prepare("SELECT id, name, location_id FROM outlets WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; name: string; location_id: string | null }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.outletsById.set(r.id, { id: r.id, name: r.name, locationId: r.location_id ?? null });
    }
  }

  if (schema.tables.has("content_items")) {
    const linkLocByContentId = new Map<string, string>();
    if (schema.tables.has("editorial_entity_links")) {
      const links = await db
        .prepare(
          "SELECT content_item_id, location_id, group_location_id, building_id, room_type_id, rate_id, event_id, outlet_id FROM editorial_entity_links WHERE tenant_id = ?1",
        )
        .bind(tenantId)
        .all<{
          content_item_id: string;
          location_id: string | null;
          group_location_id: string | null;
          building_id: string | null;
          room_type_id: string | null;
          rate_id: string | null;
          event_id: string | null;
          outlet_id: string | null;
        }>()
        .catch(() => ({ results: [] }));
      for (const link of links.results ?? []) {
        const derivedLoc =
          link.location_id ??
          link.group_location_id ??
          (link.building_id ? ctx.buildingsById.get(link.building_id)?.locationId : null) ??
          (link.room_type_id ? ctx.roomTypesById.get(link.room_type_id)?.locationId : null) ??
          (link.rate_id ? ctx.ratesById.get(link.rate_id)?.locationId : null) ??
          (link.event_id ? ctx.eventsById.get(link.event_id)?.locationId : null) ??
          (link.outlet_id ? ctx.outletsById.get(link.outlet_id)?.locationId : null) ??
          null;
        if (derivedLoc) linkLocByContentId.set(link.content_item_id, derivedLoc);
      }
    }
    const rows = await db
      .prepare("SELECT id, slug, kind, location_id FROM content_items WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; slug: string; kind: string; location_id: string | null }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.contentItemsById.set(r.id, {
        id: r.id,
        slug: r.slug,
        kind: r.kind,
        locationId: r.location_id ?? linkLocByContentId.get(r.id) ?? null,
      });
    }
  }

  if (schema.tables.has("users")) {
    const userLocs = new Map<string, string[]>();
    if (schema.tables.has("user_locations")) {
      const ulRows = await db
        .prepare("SELECT user_id, location_id FROM user_locations WHERE tenant_id = ?1")
        .bind(tenantId)
        .all<{ user_id: string; location_id: string }>()
        .catch(() => ({ results: [] }));
      for (const ul of ulRows.results ?? []) {
        const list = userLocs.get(ul.user_id) ?? [];
        list.push(ul.location_id);
        userLocs.set(ul.user_id, list);
      }
    }
    const rows = await db
      .prepare("SELECT id, display_name, role FROM users WHERE tenant_id = ?1")
      .bind(tenantId)
      .all<{ id: string; display_name: string | null; role: string }>()
      .catch(() => ({ results: [] }));
    for (const r of rows.results ?? []) {
      ctx.usersById.set(r.id, {
        id: r.id,
        displayName: r.display_name ?? null,
        role: r.role,
        locationIds: userLocs.get(r.id) ?? [],
      });
    }
  }

  if (schema.tables.has("mews_reference_sync")) {
    if (schema.isCandidateSyncSchema) {
      const rows = await db
        .prepare(
          "SELECT location_id, reference_type, reference_id FROM mews_reference_sync WHERE tenant_id = ?1",
        )
        .bind(tenantId)
        .all<{ location_id: string | null; reference_type: string; reference_id: string }>()
        .catch(() => ({ results: [] }));
      for (const r of rows.results ?? []) {
        const syntheticId = `sync:${tenantId}:${r.reference_type}:${r.reference_id}`;
        ctx.syncById.set(syntheticId, {
          id: syntheticId,
          referenceType: r.reference_type,
          referenceId: r.reference_id,
          locationId: r.location_id ?? null,
        });
      }
    } else {
      const rows = await db
        .prepare(
          "SELECT id, location_id, reference_type, reference_id FROM mews_reference_sync WHERE tenant_id = ?1",
        )
        .bind(tenantId)
        .all<{
          id: string;
          location_id: string | null;
          reference_type: string;
          reference_id: string;
        }>()
        .catch(() => ({ results: [] }));
      for (const r of rows.results ?? []) {
        ctx.syncById.set(r.id, {
          id: r.id,
          referenceType: r.reference_type,
          referenceId: r.reference_id,
          locationId: r.location_id ?? null,
        });
      }
    }
  }

  return ctx;
}

interface RawAuditRow {
  id: string;
  tenant_id: string;
  actor: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  metadata_json: string | null;
  created_at: string;
}

interface ResolvedAuditMeta {
  locationId: string | null;
  candidateLocationIds: string[];
  locationName: string | null;
  targetLabel: string | null;
  targetExists: boolean;
}

function extractMetadataLocations(parsedMeta: Record<string, unknown>): {
  explicitLocationId: string | null;
  arrayLocations: string[];
} {
  const direct =
    (typeof parsedMeta.locationId === "string" && parsedMeta.locationId.trim()) ||
    (typeof parsedMeta.location_id === "string" && parsedMeta.location_id.trim()) ||
    null;

  const arraySet = new Set<string>();
  const collectLocations = (val: unknown) => {
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === "string" && item.trim() && item !== "all") {
          arraySet.add(item.trim());
        }
      }
    }
  };
  collectLocations(parsedMeta.locations);
  collectLocations(parsedMeta.locationIds);
  if (parsedMeta.after && typeof parsedMeta.after === "object" && !Array.isArray(parsedMeta.after)) {
    const after = parsedMeta.after as Record<string, unknown>;
    collectLocations(after.locations);
    collectLocations(after.locationIds);
    if (typeof after.locationId === "string" && after.locationId.trim()) {
      arraySet.add(after.locationId.trim());
    }
  }
  if (
    parsedMeta.before &&
    typeof parsedMeta.before === "object" &&
    !Array.isArray(parsedMeta.before)
  ) {
    const before = parsedMeta.before as Record<string, unknown>;
    collectLocations(before.locations);
    collectLocations(before.locationIds);
    if (typeof before.locationId === "string" && before.locationId.trim()) {
      arraySet.add(before.locationId.trim());
    }
  }

  return {
    explicitLocationId: direct && direct !== "all" ? direct : null,
    arrayLocations: [...arraySet],
  };
}

function resolveAuditTargetAndLocation(
  row: RawAuditRow,
  parsedMetadata: Record<string, unknown>,
  lookups: TenantLookupContext,
): ResolvedAuditMeta {
  const { explicitLocationId, arrayLocations } = extractMetadataLocations(parsedMetadata);
  const targetType = (row.target_type ?? "").trim().toLowerCase();
  const targetId = row.target_id ?? null;

  let locationId: string | null = explicitLocationId;
  let candidateLocationIds: string[] = explicitLocationId
    ? [explicitLocationId]
    : [...arrayLocations];
  let targetLabel: string | null = null;
  let targetExists = false;

  if (targetId) {
    switch (targetType) {
      case "location":
      case "locations": {
        const loc = lookups.locationsById.get(targetId);
        if (loc) {
          targetExists = true;
          targetLabel = loc.name;
          locationId = locationId ?? loc.id;
          candidateLocationIds = [loc.id];
        } else if (!locationId && lookups.locationsById.size === 0) {
          locationId = targetId;
          candidateLocationIds = [targetId];
        }
        break;
      }
      case "building":
      case "buildings": {
        const b = lookups.buildingsById.get(targetId);
        if (b) {
          targetExists = true;
          targetLabel = b.name;
          locationId = locationId ?? b.locationId;
          if (b.locationId) candidateLocationIds = [b.locationId];
        }
        break;
      }
      case "room_type":
      case "room_types":
      case "room": {
        const rt = lookups.roomTypesById.get(targetId);
        if (rt) {
          targetExists = true;
          targetLabel = rt.name;
          locationId = locationId ?? rt.locationId;
          if (rt.locationId) candidateLocationIds = [rt.locationId];
        }
        break;
      }
      case "rate":
      case "rates": {
        const rate = lookups.ratesById.get(targetId);
        if (rate) {
          targetExists = true;
          targetLabel = rate.name;
          locationId = locationId ?? rate.locationId;
          if (rate.locationId) candidateLocationIds = [rate.locationId];
        }
        break;
      }
      case "extra":
      case "extras":
      case "add_on":
      case "add_ons": {
        const extra = lookups.extrasById.get(targetId);
        if (extra) {
          targetExists = true;
          targetLabel = extra.name;
          if (!locationId && extra.locationIds.length === 1) {
            locationId = extra.locationIds[0];
          }
          if (extra.locationIds.length > 0) {
            candidateLocationIds = [...new Set([...candidateLocationIds, ...extra.locationIds])];
          }
        }
        break;
      }
      case "event":
      case "events": {
        const ev = lookups.eventsById.get(targetId);
        if (ev) {
          targetExists = true;
          targetLabel = ev.title;
          locationId = locationId ?? ev.locationId;
          if (ev.locationId) candidateLocationIds = [ev.locationId];
        }
        break;
      }
      case "outlet":
      case "outlets": {
        const outlet = lookups.outletsById.get(targetId);
        if (outlet) {
          targetExists = true;
          targetLabel = outlet.name;
          locationId = locationId ?? outlet.locationId;
          if (outlet.locationId) candidateLocationIds = [outlet.locationId];
        }
        break;
      }
      case "content_item":
      case "content_items": {
        const ci = lookups.contentItemsById.get(targetId);
        if (ci) {
          targetExists = true;
          targetLabel = `${ci.kind}:${ci.slug}`;
          locationId = locationId ?? ci.locationId;
          if (ci.locationId) candidateLocationIds = [ci.locationId];
        } else if (typeof parsedMetadata.slug === "string") {
          targetLabel =
            typeof parsedMetadata.kind === "string"
              ? `${parsedMetadata.kind}:${parsedMetadata.slug}`
              : parsedMetadata.slug;
        }
        break;
      }
      case "user":
      case "users": {
        const u = lookups.usersById.get(targetId);
        if (u) {
          targetExists = true;
          targetLabel = u.displayName ? `${u.displayName} (${u.role})` : `User ${u.id} (${u.role})`;
          if (!locationId && u.locationIds.length === 1) {
            locationId = u.locationIds[0];
          }
          if (u.locationIds.length > 0) {
            candidateLocationIds = [...new Set([...candidateLocationIds, ...u.locationIds])];
          }
        }
        break;
      }
      case "mews_reference_sync": {
        const sync = lookups.syncById.get(targetId);
        if (sync) {
          targetExists = true;
          targetLabel = `${sync.referenceType}:${sync.referenceId}`;
          locationId = locationId ?? sync.locationId;
          if (sync.locationId) candidateLocationIds = [sync.locationId];
        } else if (targetId === "portfolio" || lookups.locationsById.has(targetId)) {
          const loc = lookups.locationsById.get(targetId);
          targetExists = Boolean(loc) || targetId === "portfolio";
          targetLabel = loc ? `Mews Sync (${loc.name})` : "Mews Reference Sync";
          if (loc) {
            locationId = locationId ?? loc.id;
            candidateLocationIds = [loc.id];
          }
        }
        break;
      }
      default: {
        if (lookups.locationsById.has(targetId)) {
          const loc = lookups.locationsById.get(targetId)!;
          targetExists = true;
          targetLabel = loc.name;
          locationId = locationId ?? loc.id;
          candidateLocationIds = [loc.id];
        }
        break;
      }
    }
  }

  if (!locationId && candidateLocationIds.length === 1) {
    locationId = candidateLocationIds[0];
  }

  const locationName = locationId ? (lookups.locationsById.get(locationId)?.name ?? null) : null;
  return {
    locationId,
    candidateLocationIds,
    locationName,
    targetLabel,
    targetExists,
  };
}

function toAuditLogDto(row: RawAuditRow, lookups: TenantLookupContext): {
  dto: AuditLogEntryDto;
  candidateLocationIds: string[];
} {
  let rawParsed: Record<string, unknown> = {};
  if (row.metadata_json) {
    try {
      const parsed = JSON.parse(row.metadata_json);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        rawParsed = parsed as Record<string, unknown>;
      }
    } catch {
      rawParsed = {};
    }
  }

  const resolved = resolveAuditTargetAndLocation(row, rawParsed, lookups);
  const redactedResult = redactAuditMetadata(row.metadata_json);

  // Redact actor if it accidentally contains a JWT or bearer credential, while
  // keeping standard administrative actor identifiers readable.
  let safeActor = row.actor ?? null;
  if (safeActor && (/^Bearer\s+/i.test(safeActor) || /\beyJ[A-Za-z0-9_-]{5,}\./.test(safeActor))) {
    safeActor = "[REDACTED]";
  }

  return {
    dto: {
      id: row.id,
      tenantId: row.tenant_id,
      actor: safeActor,
      action: row.action,
      targetType: row.target_type ?? null,
      targetId: row.target_id ?? null,
      targetLabel: resolved.targetLabel,
      targetExists: resolved.targetExists,
      locationId: resolved.locationId,
      locationName: resolved.locationName,
      createdAt: row.created_at,
      metadata: redactedResult.metadata,
      metadataRedacted: redactedResult.redacted,
      redactedKeys: redactedResult.redactedKeys,
      metadataValid: redactedResult.valid,
    },
    candidateLocationIds: resolved.candidateLocationIds,
  };
}

function isAuditEntryInPropertyScope(
  entry: AuditLogEntryDto,
  candidateLocationIds: string[],
  allowedLocations: Set<string>,
): boolean {
  if (entry.locationId) {
    return allowedLocations.has(entry.locationId);
  }
  if (candidateLocationIds.length > 0) {
    return candidateLocationIds.some((locId) => allowedLocations.has(locId));
  }
  return false;
}

const MAPPING_TYPE_TO_REF_TYPE: Readonly<Record<string, MewsReferenceType>> = {
  location: "hotel",
  room_type: "room_category",
  extra: "product",
  rate: "rate_group",
};

function doesMappingTypeMatchReferenceType(
  mappingType: string,
  referenceType: string,
): boolean {
  const primary = MAPPING_TYPE_TO_REF_TYPE[mappingType];
  if (primary === referenceType) return true;
  // Explicit alias: a D1 rate mapping may reference a Mews product or rate
  if (mappingType === "rate" && (referenceType === "product" || referenceType === "rate")) {
    return true;
  }
  return false;
}

async function scanScopedAuditLogs(opts: {
  db: Db;
  baseWhere: string[];
  baseBinds: unknown[];
  initialCursor: { createdAt: string; id: string } | null;
  targetCount: number;
  batchSize: number;
  lookups: TenantLookupContext;
  allowedLocationSet: Set<string> | null;
}): Promise<AuditLogEntryDto[]> {
  const {
    db,
    baseWhere,
    baseBinds,
    initialCursor,
    targetCount,
    batchSize,
    lookups,
    allowedLocationSet,
  } = opts;
  const matched: AuditLogEntryDto[] = [];
  let scanCursor = initialCursor;

  while (matched.length < targetCount) {
    const iterWhere = [...baseWhere];
    const iterBinds = [...baseBinds];
    if (scanCursor) {
      iterBinds.push(scanCursor.createdAt, scanCursor.id);
      const tIdx = `?${iterBinds.length - 1}`;
      const idIdx = `?${iterBinds.length}`;
      iterWhere.push(`(a.created_at < ${tIdx} OR (a.created_at = ${tIdx} AND a.id < ${idIdx}))`);
    }
    iterBinds.push(batchSize);
    const limitIdx = `?${iterBinds.length}`;

    const rowsRes = await db
      .prepare(
        `SELECT a.id, a.tenant_id, a.actor, a.action, a.target_type, a.target_id, a.metadata_json, a.created_at
           FROM audit_logs a
          WHERE ${iterWhere.join(" AND ")}
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT ${limitIdx}`,
      )
      .bind(...iterBinds)
      .all<RawAuditRow>();

    const rows = rowsRes.results ?? [];
    if (rows.length === 0) break;

    for (const row of rows) {
      const { dto, candidateLocationIds } = toAuditLogDto(row, lookups);
      if (allowedLocationSet !== null) {
        if (!isAuditEntryInPropertyScope(dto, candidateLocationIds, allowedLocationSet)) {
          continue;
        }
      }
      matched.push(dto);
      if (matched.length >= targetCount) break;
    }

    if (rows.length < batchSize || matched.length >= targetCount) {
      break;
    }
    const lastScanned = rows[rows.length - 1];
    scanCursor = { createdAt: lastScanned.created_at, id: lastScanned.id };
  }

  return matched;
}

// ---------------------------------------------------------------------------
// 1. GET /api/admin/audit-logs (Read-Only Scoped Audit Ledger)
// ---------------------------------------------------------------------------

async function listAuditLogsImpl(request: Request, env: EnvWithDb): Promise<Response> {
  if (request.method !== "GET") {
    return fail(405, "audit_log_read_only", {}, { Allow: "GET" });
  }

  const principal = await authorizeScopedRequest(request, env, "admin");
  if (principal instanceof Response) return principal;

  const db = env.DB as Db | undefined;
  if (!db) return fail(503, "D1 not configured");

  const requestedLoc = requestedProperty(request);
  if (requestedLoc instanceof Response) return requestedLoc;

  // Verify explicit location parameter if supplied; for property-scoped callers
  // without an explicit location parameter, scope automatically to their
  // authorized properties (never exposing out-of-scope or portfolio-only rows).
  const url = new URL(request.url);
  const hasExplicitLocationParam = ["location", "location_id", "locationId"].some((k) =>
    url.searchParams.has(k),
  );
  if (hasExplicitLocationParam || isPortfolio(principal)) {
    const denied = await verifyLocationAuthorized(principal, requestedLoc, db as any);
    if (denied) return denied;
  }

  const tenantId = principal.tenantId;
  const actionFilter = url.searchParams.get("action")?.trim() || null;
  const targetTypeFilter =
    (url.searchParams.get("targetType") ?? url.searchParams.get("target_type"))?.trim() || null;
  const targetIdFilter =
    (url.searchParams.get("targetId") ?? url.searchParams.get("target_id"))?.trim() || null;
  const actorFilter = url.searchParams.get("actor")?.trim().toLowerCase() || null;
  const q = url.searchParams.get("q")?.trim().toLowerCase() || null;
  const cursor = url.searchParams.get("cursor")?.trim() || null;

  let limit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 50;
  limit = Math.min(limit, 200);

  const schema = await inspectSchema(db);
  if (!schema.tables.has("audit_logs")) {
    return json({
      tenantId,
      scope: isPortfolio(principal) ? "portfolio" : "locations",
      requestedLocationId: requestedLoc,
      readOnly: true,
      caller: {
        email: principal.email,
        directoryRole: principal.directoryRole ?? null,
        authorizedLocations: isPortfolio(principal) ? null : scopeArray(principal),
      },
      filters: { actions: [], targetTypes: [] },
      items: [],
      nextCursor: null,
    });
  }

  const lookups = await loadTenantLookups(db, tenantId, schema);

  const where: string[] = ["a.tenant_id = ?1"];
  const binds: unknown[] = [tenantId];

  if (actionFilter) {
    binds.push(actionFilter);
    where.push(`a.action = ?${binds.length}`);
  }
  if (targetTypeFilter) {
    binds.push(targetTypeFilter);
    where.push(`a.target_type = ?${binds.length}`);
  }
  if (targetIdFilter) {
    binds.push(targetIdFilter);
    where.push(`a.target_id = ?${binds.length}`);
  }
  if (actorFilter) {
    binds.push(`%${actorFilter}%`);
    where.push(`lower(COALESCE(a.actor, '')) LIKE ?${binds.length}`);
  }
  if (q) {
    binds.push(`%${q}%`);
    const pIdx = `?${binds.length}`;
    where.push(
      `(lower(a.action) LIKE ${pIdx} OR lower(COALESCE(a.actor, '')) LIKE ${pIdx} OR lower(COALESCE(a.target_type, '')) LIKE ${pIdx} OR lower(COALESCE(a.target_id, '')) LIKE ${pIdx})`,
    );
  }
  let initialCursor: { createdAt: string; id: string } | null = null;
  if (cursor) {
    const sep = cursor.lastIndexOf("|");
    if (sep <= 0 || sep === cursor.length - 1) {
      return fail(400, "invalid_cursor");
    }
    initialCursor = {
      createdAt: cursor.slice(0, sep),
      id: cursor.slice(sep + 1),
    };
  }

  const allowedLocationSet: Set<string> | null = requestedLoc
    ? new Set([requestedLoc])
    : isPortfolio(principal)
      ? null
      : new Set(scopeArray(principal));

  // Scan ordered batches advancing an internal scan cursor until limit + 1
  // property-scoped matches are found or the audit_logs table is exhausted.
  const batchSize = Math.min(Math.max(limit * 2, 50), 200);
  const matched = await scanScopedAuditLogs({
    db,
    baseWhere: where,
    baseBinds: binds,
    initialCursor,
    targetCount: limit + 1,
    batchSize,
    lookups,
    allowedLocationSet,
  });

  const hasMore = matched.length > limit;
  const pageItems = hasMore ? matched.slice(0, limit) : matched;
  const lastItem = pageItems[pageItems.length - 1];
  const nextCursor = hasMore && lastItem ? `${lastItem.createdAt}|${lastItem.id}` : null;

  // Collect distinct actions and targetTypes within scope for UI filter dropdowns
  const actionsSet = new Set<string>();
  const targetTypesSet = new Set<string>();
  for (const item of pageItems) {
    if (item.action) actionsSet.add(item.action);
    if (item.targetType) targetTypesSet.add(item.targetType);
  }

  return json({
    tenantId,
    scope: isPortfolio(principal) ? "portfolio" : "locations",
    requestedLocationId: requestedLoc,
    readOnly: true,
    caller: {
      email: principal.email,
      directoryRole: principal.directoryRole ?? null,
      authorizedLocations: isPortfolio(principal) ? null : scopeArray(principal),
    },
    filters: {
      actions: [...actionsSet].sort(),
      targetTypes: [...targetTypesSet].sort(),
    },
    items: pageItems,
    nextCursor,
  });
}

// ---------------------------------------------------------------------------
// 2. GET /api/admin/data-sync (Mews Reference Sync Status & Stale/Failure Visibility)
// ---------------------------------------------------------------------------

interface RawSyncRow {
  id?: string;
  tenant_id: string;
  location_id: string | null;
  reference_type: string;
  reference_id: string;
  reference_name?: string | null;
  payload_json?: string | null;
  source_system?: string;
  source_updated_at?: string | null;
  synced_at: string;
  reconciled_at: string | null;
  created_at?: string;
  updated_at?: string;
  status?: string | null;
}

interface RawMappingRow {
  id: string;
  tenant_id: string;
  location_id: string;
  type: string;
  mews_id: string;
  mews_name: string;
  internal_id: string;
  internal_name: string;
  mapping_status: "mapped" | "stale";
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

function resolveCanonicalBindingForReference(
  referenceType: string,
  referenceId: string,
  locationId: string | null,
  lookups: TenantLookupContext,
  mappings: RawMappingRow[],
): { table: string; id: string; name: string | null; mappingStale: boolean } | null {
  if (referenceType === "hotel") {
    for (const loc of lookups.locationsById.values()) {
      if (loc.mewsHotelId === referenceId && (!locationId || loc.id === locationId)) {
        return { table: "locations", id: loc.id, name: loc.name, mappingStale: false };
      }
    }
  }
  if (referenceType === "room_category") {
    for (const rt of lookups.roomTypesById.values()) {
      if (
        rt.mewsRoomCategoryId === referenceId &&
        (!locationId || !rt.locationId || rt.locationId === locationId)
      ) {
        const m = mappings.find(
          (row) =>
            row.type === "room_type" &&
            row.mews_id === referenceId &&
            (!locationId || row.location_id === locationId),
        );
        return {
          table: "room_types",
          id: rt.id,
          name: rt.name,
          mappingStale: m?.mapping_status === "stale",
        };
      }
    }
  }
  if (referenceType === "product") {
    for (const extra of lookups.extrasById.values()) {
      if (
        extra.mewsProductId === referenceId &&
        (!locationId ||
          extra.locationIds.length === 0 ||
          extra.locationIds.includes(locationId))
      ) {
        const m = mappings.find(
          (row) =>
            row.type === "extra" &&
            row.mews_id === referenceId &&
            (!locationId || row.location_id === locationId),
        );
        return {
          table: "extras",
          id: extra.id,
          name: extra.name,
          mappingStale: m?.mapping_status === "stale",
        };
      }
    }
    for (const rate of lookups.ratesById.values()) {
      if (
        rate.rateProductId === referenceId &&
        (!locationId || !rate.locationId || rate.locationId === locationId)
      ) {
        const m = mappings.find(
          (row) =>
            row.type === "rate" &&
            row.mews_id === referenceId &&
            (!locationId || row.location_id === locationId),
        );
        return {
          table: "rates",
          id: rate.id,
          name: rate.name,
          mappingStale: m?.mapping_status === "stale",
        };
      }
    }
  }
  if (referenceType === "rate_group" || referenceType === "rate") {
    for (const rate of lookups.ratesById.values()) {
      if (
        rate.rateProductId === referenceId &&
        (!locationId || !rate.locationId || rate.locationId === locationId)
      ) {
        const m = mappings.find(
          (row) =>
            row.type === "rate" &&
            row.mews_id === referenceId &&
            (!locationId || row.location_id === locationId),
        );
        return {
          table: "rates",
          id: rate.id,
          name: rate.name,
          mappingStale: m?.mapping_status === "stale",
        };
      }
    }
  }

  const fallbackMapping = mappings.find(
    (row) =>
      row.mews_id === referenceId &&
      doesMappingTypeMatchReferenceType(row.type, referenceType) &&
      (!locationId || row.location_id === locationId),
  );
  if (fallbackMapping) {
    return {
      table: fallbackMapping.type,
      id: fallbackMapping.internal_id,
      name: fallbackMapping.internal_name,
      mappingStale: fallbackMapping.mapping_status === "stale",
    };
  }
  return null;
}

async function getDataSyncStatusImpl(request: Request, env: EnvWithDb): Promise<Response> {
  const principal = await authorizeScopedRequest(request, env, "admin");
  if (principal instanceof Response) return principal;

  const db = env.DB as Db | undefined;
  if (!db) return fail(503, "D1 not configured");

  const requestedLoc = requestedProperty(request);
  if (requestedLoc instanceof Response) return requestedLoc;

  const url = new URL(request.url);
  const hasExplicitLocationParam = ["location", "location_id", "locationId"].some((k) =>
    url.searchParams.has(k),
  );
  if (hasExplicitLocationParam || isPortfolio(principal)) {
    const denied = await verifyLocationAuthorized(principal, requestedLoc, db as any);
    if (denied) return denied;
  }

  const referenceTypeFilter =
    (url.searchParams.get("referenceType") ?? url.searchParams.get("reference_type"))?.trim() ||
    null;
  if (
    referenceTypeFilter &&
    !(STABLE_MEWS_REFERENCE_TYPES as readonly string[]).includes(referenceTypeFilter)
  ) {
    return fail(400, "invalid_reference_type");
  }

  let staleAfterHours = Number.parseFloat(
    url.searchParams.get("staleAfterHours") ?? String(DEFAULT_STALE_SYNC_THRESHOLD_HOURS),
  );
  if (!Number.isFinite(staleAfterHours) || staleAfterHours <= 0) {
    staleAfterHours = DEFAULT_STALE_SYNC_THRESHOLD_HOURS;
  }
  const staleThresholdMs = staleAfterHours * 60 * 60 * 1000;

  const tenantId = principal.tenantId;
  const schema = await inspectSchema(db);
  const lookups = await loadTenantLookups(db, tenantId, schema);

  const allowedLocationSet: Set<string> | null = requestedLoc
    ? new Set([requestedLoc])
    : isPortfolio(principal)
      ? null
      : new Set(scopeArray(principal));

  // Load mews_mappings in scope
  let rawMappings: RawMappingRow[] = [];
  if (schema.tables.has("mews_mappings")) {
    const mRes = await db
      .prepare(
        "SELECT id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status, last_synced_at, created_at, updated_at FROM mews_mappings WHERE tenant_id = ?1 ORDER BY location_id, type, internal_name",
      )
      .bind(tenantId)
      .all<RawMappingRow>()
      .catch(() => ({ results: [] as RawMappingRow[] }));
    rawMappings = (mRes.results ?? []).filter(
      (m) => allowedLocationSet === null || allowedLocationSet.has(m.location_id),
    );
  }

  // Load mews_reference_sync in scope
  let rawSyncRows: RawSyncRow[] = [];
  if (schema.tables.has("mews_reference_sync")) {
    const selectCols = schema.isCandidateSyncSchema
      ? "tenant_id, location_id, reference_type, reference_id, reference_name, source_updated_at, synced_at, reconciled_at, status, updated_at"
      : "id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at, created_at";
    const sRes = await db
      .prepare(
        `SELECT ${selectCols} FROM mews_reference_sync WHERE tenant_id = ?1 ORDER BY reference_type, reference_id`,
      )
      .bind(tenantId)
      .all<RawSyncRow>()
      .catch(() => ({ results: [] as RawSyncRow[] }));
    rawSyncRows = (sRes.results ?? []).filter((row) => {
      if (referenceTypeFilter && row.reference_type !== referenceTypeFilter) return false;
      if (allowedLocationSet === null) return true;
      return Boolean(row.location_id && allowedLocationSet.has(row.location_id));
    });
  }

  const nowMs = Date.now();
  const items: MewsReferenceSyncItemDto[] = [];
  const activeSyncedSet = new Set<string>();

  let healthyCount = 0;
  let staleCount = 0;
  let unreconciledCount = 0;
  let failedCount = 0;
  const rowFailureKeys = new Set<string>();
  let lastSyncedMs: number | null = null;
  let lastSyncedAt: string | null = null;
  let lastReconciledMs: number | null = null;
  let lastReconciledAt: string | null = null;

  for (const row of rawSyncRows) {
    const safePayload = sanitizeMewsReferencePayload(row.payload_json ?? null);
    const payloadStatus =
      typeof safePayload.status === "string" && safePayload.status === "retired"
        ? "retired"
        : "active";
    const status: "active" | "retired" =
      row.status === "retired" || payloadStatus === "retired" ? "retired" : "active";

    if (status === "active") {
      activeSyncedSet.add(`${row.reference_type}:${row.reference_id}`);
    }

    const referenceName =
      (typeof row.reference_name === "string" && row.reference_name.trim()) ||
      (typeof safePayload.name === "string" && safePayload.name.trim()) ||
      null;
    const sourceUpdatedAt =
      (typeof row.source_updated_at === "string" && row.source_updated_at.trim()) ||
      (typeof safePayload.sourceUpdatedAt === "string" && safePayload.sourceUpdatedAt.trim()) ||
      null;

    const syncedMs = parseSqliteTimestamp(row.synced_at);
    if (syncedMs !== null && (lastSyncedMs === null || syncedMs > lastSyncedMs)) {
      lastSyncedMs = syncedMs;
      lastSyncedAt = row.synced_at;
    }
    const reconciledMs = parseSqliteTimestamp(row.reconciled_at);
    if (reconciledMs !== null && (lastReconciledMs === null || reconciledMs > lastReconciledMs)) {
      lastReconciledMs = reconciledMs;
      lastReconciledAt = row.reconciled_at;
    }

    const ageHours =
      syncedMs !== null ? Math.max(0, Math.round(((nowMs - syncedMs) / 3_600_000) * 10) / 10) : null;

    const binding = resolveCanonicalBindingForReference(
      row.reference_type,
      row.reference_id,
      row.location_id ?? null,
      lookups,
      rawMappings,
    );

    const isReconciled = Boolean(row.reconciled_at) || Boolean(binding);
    const staleReasons: string[] = [];

    if (status === "retired") {
      staleReasons.push("retired_in_source");
    }
    if (syncedMs !== null && nowMs - syncedMs > staleThresholdMs) {
      staleReasons.push("sync_age_exceeded");
    }
    if (binding?.mappingStale) {
      staleReasons.push("mapping_marked_stale");
    }
    if (safePayload.syncError) {
      staleReasons.push("sync_error");
    }
    if (!isReconciled && row.reference_type !== "age_category") {
      staleReasons.push("unreconciled_reference");
    }

    let healthState: SyncHealthState = "healthy";
    if (safePayload.syncError) {
      healthState = "failed";
      failedCount++;
      const locKey = row.location_id ?? "portfolio";
      const errCode =
        typeof safePayload.errorCode === "string"
          ? safePayload.errorCode
          : typeof safePayload.syncError === "string"
            ? safePayload.syncError
            : "sync_error";
      rowFailureKeys.add(`loc-code:${locKey}|${errCode}`);
      rowFailureKeys.add(`loc-time:${locKey}|${row.synced_at}`);
      if (typeof safePayload.auditId === "string") {
        rowFailureKeys.add(`audit:${safePayload.auditId}`);
      }
    } else if (
      staleReasons.includes("retired_in_source") ||
      staleReasons.includes("sync_age_exceeded") ||
      staleReasons.includes("mapping_marked_stale")
    ) {
      healthState = "stale";
      staleCount++;
    } else if (!isReconciled && row.reference_type !== "age_category") {
      healthState = "unreconciled";
      unreconciledCount++;
    } else {
      healthyCount++;
    }

    const isStale = healthState === "stale" || healthState === "failed";
    const resolvedLocationId = row.location_id ?? null;
    const locationName = resolvedLocationId
      ? (lookups.locationsById.get(resolvedLocationId)?.name ?? null)
      : null;

    const rowId =
      row.id ??
      `sync:${row.tenant_id}:${row.location_id ?? "portfolio"}:${row.reference_type}:${row.reference_id}`;

    if ((STABLE_MEWS_REFERENCE_TYPES as readonly string[]).includes(row.reference_type)) {
      items.push({
        id: rowId,
        tenantId: row.tenant_id,
        locationId: resolvedLocationId,
        locationName,
        referenceType: row.reference_type as MewsReferenceType,
        referenceId: row.reference_id,
        referenceName,
        sourceSystem: "mews",
        status,
        healthState,
        isStale,
        isReconciled,
        staleReasons,
        syncedAt: row.synced_at,
        reconciledAt: row.reconciled_at ?? null,
        sourceUpdatedAt,
        ageHours,
        linkedEntity: binding
          ? { table: binding.table, id: binding.id, name: binding.name }
          : null,
        payload: safePayload,
      });
    }
  }

  // Compute unsynced / drifted canonical entities in scope
  const unsyncedCanonical: UnsyncedCanonicalItemDto[] = [];
  const checkCanonical = (
    table: "locations" | "room_types" | "rates" | "extras",
    entityId: string,
    entityName: string,
    locId: string | null,
    refType: MewsReferenceType,
    mewsId: string | null,
    entityLocationIds?: readonly string[],
  ) => {
    if (!mewsId || !mewsId.trim()) return;
    if (referenceTypeFilter && refType !== referenceTypeFilter) return;
    if (allowedLocationSet !== null) {
      if (!locId || !allowedLocationSet.has(locId)) return;
    }
    const matchedItem = items.find(
      (i) =>
        i.referenceType === refType &&
        i.referenceId === mewsId &&
        (!locId || !i.locationId || i.locationId === locId),
    );
    const candidateLocs =
      entityLocationIds && entityLocationIds.length > 0
        ? entityLocationIds
        : locId
          ? [locId]
          : [];
    const staleMap = rawMappings.find(
      (m) =>
        m.mews_id === mewsId &&
        m.mapping_status === "stale" &&
        doesMappingTypeMatchReferenceType(m.type, refType) &&
        (candidateLocs.length === 0 || candidateLocs.includes(m.location_id)),
    );
    const locName = locId ? (lookups.locationsById.get(locId)?.name ?? null) : null;
    if (!matchedItem) {
      unsyncedCanonical.push({
        table,
        entityId,
        entityName,
        locationId: locId,
        locationName: locName,
        referenceType: refType,
        mewsReferenceId: mewsId,
        issue: "missing_sync_row",
      });
    } else if (matchedItem.status === "retired") {
      unsyncedCanonical.push({
        table,
        entityId,
        entityName,
        locationId: locId,
        locationName: locName,
        referenceType: refType,
        mewsReferenceId: mewsId,
        issue: "retired_in_source",
      });
    } else if (staleMap) {
      unsyncedCanonical.push({
        table,
        entityId,
        entityName,
        locationId: locId,
        locationName: locName,
        referenceType: refType,
        mewsReferenceId: mewsId,
        issue: "mapping_stale",
      });
    }
  };

  for (const loc of lookups.locationsById.values()) {
    checkCanonical("locations", loc.id, loc.name, loc.id, "hotel", loc.mewsHotelId);
  }
  for (const rt of lookups.roomTypesById.values()) {
    checkCanonical(
      "room_types",
      rt.id,
      rt.name,
      rt.locationId,
      "room_category",
      rt.mewsRoomCategoryId,
    );
  }
  for (const rate of lookups.ratesById.values()) {
    if (rate.status === "archived") continue;
    checkCanonical(
      "rates",
      rate.id,
      rate.name,
      rate.locationId,
      "rate_group",
      rate.rateProductId,
    );
  }
  for (const extra of lookups.extrasById.values()) {
    if (extra.status === "archived") continue;
    const scopedExtraLocs =
      allowedLocationSet === null
        ? extra.locationIds
        : extra.locationIds.filter((id) => allowedLocationSet.has(id));
    const primaryLoc = scopedExtraLocs[0] ?? extra.locationIds[0] ?? null;
    if (allowedLocationSet !== null && scopedExtraLocs.length === 0) continue;
    checkCanonical(
      "extras",
      extra.id,
      extra.name,
      primaryLoc,
      "product",
      extra.mewsProductId,
      scopedExtraLocs,
    );
  }

  const mappingsDto: MewsMappingItemDto[] = rawMappings.map((m) => ({
    id: m.id,
    tenantId: m.tenant_id,
    locationId: m.location_id,
    locationName: lookups.locationsById.get(m.location_id)?.name ?? null,
    type: m.type,
    mewsId: m.mews_id,
    mewsName: m.mews_name,
    internalId: m.internal_id,
    internalName: m.internal_name,
    mappingStatus: m.mapping_status,
    lastSyncedAt: m.last_synced_at ?? null,
    updatedAt: m.updated_at,
  }));

  const staleMappingsCount = mappingsDto.filter((m) => m.mappingStatus === "stale").length;

  // Load recent sync audit logs in scope using batched scan cursor so other
  // properties' sync volume never truncates this property's sync history.
  let recentSyncEvents: AuditLogEntryDto[] = [];
  let lastFailureAt: string | null = null;
  let lastFailureCode: string | null = null;

  if (schema.tables.has("audit_logs")) {
    const syncActionList = SYNC_AUDIT_ACTIONS.map((a) => `'${a}'`).join(", ");
    recentSyncEvents = await scanScopedAuditLogs({
      db,
      baseWhere: ["a.tenant_id = ?1", `a.action IN (${syncActionList})`],
      baseBinds: [tenantId],
      initialCursor: null,
      targetCount: 25,
      batchSize: 50,
      lookups,
      allowedLocationSet,
    });

    for (const dto of recentSyncEvents) {
      if (
        (dto.action === "mews_reference_sync_failed" || dto.action === "snapshot_refresh_failed") &&
        !lastFailureAt
      ) {
        lastFailureAt = dto.createdAt;
        lastFailureCode =
          typeof dto.metadata.errorCode === "string"
            ? dto.metadata.errorCode
            : typeof dto.metadata.error === "string"
              ? dto.metadata.error
              : dto.action;
      }
      if (dto.action === "mews_reference_sync_failed") {
        const locKey = dto.locationId ?? "portfolio";
        const errCode =
          typeof dto.metadata.errorCode === "string"
            ? dto.metadata.errorCode
            : typeof dto.metadata.error === "string"
              ? dto.metadata.error
              : "sync_error";
        const alreadyCounted =
          rowFailureKeys.has(`audit:${dto.id}`) ||
          rowFailureKeys.has(`loc-code:${locKey}|${errCode}`) ||
          rowFailureKeys.has(`loc-time:${locKey}|${dto.createdAt}`);
        if (!alreadyCounted) {
          failedCount++;
          rowFailureKeys.add(`audit:${dto.id}`);
          rowFailureKeys.add(`loc-code:${locKey}|${errCode}`);
          rowFailureKeys.add(`loc-time:${locKey}|${dto.createdAt}`);
        }
      }
    }
  }

  const responsePayload: DataSyncStatusResponse = {
    tenantId,
    scope: isPortfolio(principal) ? "portfolio" : "locations",
    requestedLocationId: requestedLoc,
    transactionalAuthority: "mews",
    caller: {
      email: principal.email,
      canTriggerSync: principal.canManageUsers !== false,
      directoryRole: principal.directoryRole ?? null,
      authorizedLocations: isPortfolio(principal) ? null : scopeArray(principal),
    },
    summary: {
      totalReferences: items.length,
      healthyCount,
      staleCount,
      unreconciledCount,
      failedCount,
      staleMappingsCount,
      unsyncedCanonicalCount: unsyncedCanonical.length,
      staleThresholdHours: staleAfterHours,
      lastSyncedAt,
      lastReconciledAt,
      lastFailureAt,
      lastFailureCode,
    },
    items,
    mappings: mappingsDto,
    unsyncedCanonical,
    recentSyncEvents,
  };

  return json(responsePayload, 200);
}

// ---------------------------------------------------------------------------
// 3. POST /api/admin/data-sync/mews-references (Authorized Idempotent Sync)
// ---------------------------------------------------------------------------

interface ExtractedMewsReference {
  locationId: string | null;
  referenceType: MewsReferenceType;
  referenceId: string;
  referenceName: string | null;
  sourceUpdatedAt: string | null;
  payload: Record<string, unknown>;
}

function resolveConfigLocationId(
  cfg: Record<string, any>,
  env: EnvWithDb,
  lookups: TenantLookupContext,
  requestedLocationId: string | null,
): string | null {
  const enterpriseId =
    typeof cfg.Enterprise?.Id === "string"
      ? cfg.Enterprise.Id.trim()
      : typeof cfg.EnterpriseId === "string"
        ? cfg.EnterpriseId.trim()
        : null;
  const configId = typeof cfg.Id === "string" ? cfg.Id.trim() : null;

  // 1. Direct match by locations.mews_hotel_id against this configuration's IDs
  for (const loc of lookups.locationsById.values()) {
    if (
      loc.mewsHotelId &&
      (loc.mewsHotelId === enterpriseId || loc.mewsHotelId === configId)
    ) {
      return loc.id;
    }
  }

  // If the configuration carries an explicit enterpriseId that did not match any
  // location with a configured mews_hotel_id, only fall back when the target
  // location has no conflicting mews_hotel_id.
  const canBindToLocation = (locId: string): boolean => {
    const loc = lookups.locationsById.get(locId);
    if (!loc) return false;
    if (!loc.mewsHotelId) return true;
    if (enterpriseId) return loc.mewsHotelId === enterpriseId;
    if (configId && loc.mewsHotelId === configId) return true;
    return Boolean(env.MEWS_HOTEL_ID && loc.mewsHotelId === env.MEWS_HOTEL_ID);
  };

  // 2. Match via propertiesForEnv
  if (configId && env.MEWS_CONFIG_ID) {
    const prop = propertyByConfig(env as Env, configId);
    if (prop) {
      if (prop.locationCmsItemId && canBindToLocation(prop.locationCmsItemId)) {
        return prop.locationCmsItemId;
      }
      for (const loc of lookups.locationsById.values()) {
        const labelLower = prop.label.toLowerCase();
        if (
          (labelLower.includes(loc.slug.toLowerCase()) ||
            labelLower.includes(loc.name.toLowerCase())) &&
          canBindToLocation(loc.id)
        ) {
          return loc.id;
        }
      }
    }
  }

  // 3. Explicit requested locationId if it has no conflicting mews_hotel_id
  if (requestedLocationId && canBindToLocation(requestedLocationId)) {
    return requestedLocationId;
  }

  // 4. Single-location tenant fallback if compatible
  if (lookups.locationsById.size === 1) {
    const soleId = [...lookups.locationsById.keys()][0];
    if (canBindToLocation(soleId)) return soleId;
  }

  return null;
}

type ValidatedExtractionResult =
  | {
      ok: true;
      references: ExtractedMewsReference[];
      syncedLocationIds: Set<string>;
    }
  | {
      ok: false;
      reason: string;
      missingCollections: string[];
    };

function validateAndExtractMewsReferences(
  data: Record<string, any>,
  env: EnvWithDb,
  lookups: TenantLookupContext,
  requestedLocationId: string | null,
  allowedTypes: Set<MewsReferenceType>,
): ValidatedExtractionResult {
  if (!Array.isArray(data.Configurations) || data.Configurations.length === 0) {
    return {
      ok: false,
      reason: "missing_configurations",
      missingCollections: ["Configurations"],
    };
  }

  const matchedConfigs: Array<{ cfg: Record<string, any>; locationId: string }> = [];
  const unmappedConfigIds: string[] = [];
  for (const rawCfg of data.Configurations) {
    if (!rawCfg || typeof rawCfg !== "object" || Array.isArray(rawCfg)) continue;
    const locId = resolveConfigLocationId(rawCfg, env, lookups, requestedLocationId);
    if (requestedLocationId) {
      if (locId !== requestedLocationId) continue;
      matchedConfigs.push({ cfg: rawCfg, locationId: requestedLocationId });
    } else if (locId && lookups.locationsById.has(locId)) {
      matchedConfigs.push({ cfg: rawCfg, locationId: locId });
    } else {
      const rawId =
        (typeof rawCfg.Id === "string" && rawCfg.Id.trim()) ||
        (typeof rawCfg.Enterprise?.Id === "string" && rawCfg.Enterprise.Id.trim()) ||
        "unmapped_configuration";
      unmappedConfigIds.push(rawId);
    }
  }

  if (!requestedLocationId && unmappedConfigIds.length > 0) {
    return {
      ok: false,
      reason: "unmapped_property_configuration",
      missingCollections: unmappedConfigIds,
    };
  }

  if (matchedConfigs.length === 0) {
    return {
      ok: false,
      reason: requestedLocationId
        ? "missing_requested_property_configuration"
        : "missing_configurations",
      missingCollections: [requestedLocationId ?? "Configurations"],
    };
  }

  // Validate that every matched configuration provides the required collections
  // for all requested reference types before extracting or retiring anything.
  const missingCollections = new Set<string>();
  for (const { cfg } of matchedConfigs) {
    const ent =
      cfg.Enterprise && typeof cfg.Enterprise === "object" && !Array.isArray(cfg.Enterprise)
        ? (cfg.Enterprise as Record<string, any>)
        : null;
    if (!ent) {
      missingCollections.add("Enterprise");
      continue;
    }

    if (allowedTypes.has("hotel")) {
      const hotelId =
        (typeof ent.Id === "string" && ent.Id.trim()) ||
        (typeof cfg.EnterpriseId === "string" && cfg.EnterpriseId.trim()) ||
        null;
      if (!hotelId) missingCollections.add("hotel");
    }
    if (allowedTypes.has("room_category")) {
      if (!Array.isArray(ent.Categories) && !Array.isArray(cfg.RoomCategories)) {
        missingCollections.add("room_category");
      }
    }
    if (allowedTypes.has("product")) {
      if (!Array.isArray(ent.Products) && !Array.isArray(cfg.Products)) {
        missingCollections.add("product");
      }
    }
    if (allowedTypes.has("rate_group")) {
      if (
        !Array.isArray(ent.RateGroups) &&
        !Array.isArray(cfg.RateGroups) &&
        !Array.isArray(ent.Rates) &&
        !Array.isArray(cfg.Rates)
      ) {
        missingCollections.add("rate_group");
      }
    }
    if (allowedTypes.has("age_category")) {
      const hasAgeArray =
        Array.isArray(ent.AgeCategories) || Array.isArray(cfg.AgeCategories);
      const hasEnvFallback = Boolean(
        env.MEWS_CONFIG_ID && (env.MEWS_ADULT_AGE_CATEGORY_ID || env.MEWS_CHILD_AGE_CATEGORY_ID),
      );
      if (!hasAgeArray && !hasEnvFallback) {
        missingCollections.add("age_category");
      }
    }
  }

  if (missingCollections.size > 0) {
    return {
      ok: false,
      reason: "incomplete_reference_collections",
      missingCollections: [...missingCollections],
    };
  }

  const out = new Map<string, ExtractedMewsReference>();
  const syncedLocationIds = new Set<string>();
  const defaultCurrency =
    typeof data.CurrencyCode === "string" && data.CurrencyCode ? data.CurrencyCode : "USD";

  for (const { cfg, locationId: effectiveLocId } of matchedConfigs) {
    if (effectiveLocId) syncedLocationIds.add(effectiveLocId);
    const ent = cfg.Enterprise as Record<string, any>;

    // 1. hotel
    if (allowedTypes.has("hotel")) {
      const hotelId =
        (typeof ent.Id === "string" && ent.Id.trim()) ||
        (typeof cfg.EnterpriseId === "string" && cfg.EnterpriseId.trim()) ||
        null;
      if (hotelId) {
        const name =
          localizedString(ent.Name) ??
          localizedString(cfg.Name) ??
          (effectiveLocId ? lookups.locationsById.get(effectiveLocId)?.name ?? null : null);
        const sourceUpdatedAt =
          (typeof ent.UpdatedUtc === "string" && ent.UpdatedUtc) ||
          (typeof cfg.UpdatedUtc === "string" && cfg.UpdatedUtc) ||
          null;
        const payload = sanitizeMewsReferencePayload({
          name,
          defaultCurrencyCode:
            (typeof ent.DefaultCurrencyCode === "string" && ent.DefaultCurrencyCode) ||
            defaultCurrency,
          timeZoneIdentifier:
            typeof ent.TimeZoneIdentifier === "string" ? ent.TimeZoneIdentifier : null,
          ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
        });
        out.set(`${effectiveLocId ?? "portfolio"}:hotel:${hotelId}`, {
          locationId: effectiveLocId,
          referenceType: "hotel",
          referenceId: hotelId,
          referenceName: name,
          sourceUpdatedAt,
          payload,
        });
      }
    }

    // 2. room_category
    if (allowedTypes.has("room_category")) {
      const categories: Record<string, any>[] = Array.isArray(ent.Categories)
        ? ent.Categories
        : Array.isArray(cfg.RoomCategories)
          ? cfg.RoomCategories
          : [];
      for (const cat of categories) {
        const catId = typeof cat?.Id === "string" ? cat.Id.trim() : "";
        if (!catId) continue;
        const name = localizedString(cat.Name);
        const sourceUpdatedAt = typeof cat.UpdatedUtc === "string" ? cat.UpdatedUtc : null;
        const payload = sanitizeMewsReferencePayload({
          name,
          spaceType: typeof cat.SpaceType === "string" ? cat.SpaceType : "Room",
          normalBedCount: typeof cat.NormalBedCount === "number" ? cat.NormalBedCount : 0,
          extraBedCount: typeof cat.ExtraBedCount === "number" ? cat.ExtraBedCount : 0,
          ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
        });
        out.set(`${effectiveLocId ?? "portfolio"}:room_category:${catId}`, {
          locationId: effectiveLocId,
          referenceType: "room_category",
          referenceId: catId,
          referenceName: name,
          sourceUpdatedAt,
          payload,
        });
      }
    }

    // 3. product (commercial prices/Pricing stripped by sanitizeMewsReferencePayload)
    if (allowedTypes.has("product")) {
      const products: Record<string, any>[] = Array.isArray(ent.Products)
        ? ent.Products
        : Array.isArray(cfg.Products)
          ? cfg.Products
          : [];
      for (const prod of products) {
        const prodId = typeof prod?.Id === "string" ? prod.Id.trim() : "";
        if (!prodId) continue;
        const name = localizedString(prod.Name);
        const sourceUpdatedAt = typeof prod.UpdatedUtc === "string" ? prod.UpdatedUtc : null;
        const payload = sanitizeMewsReferencePayload({
          name,
          categoryId: typeof prod.CategoryId === "string" ? prod.CategoryId : null,
          chargingMode: typeof prod.ChargingMode === "string" ? prod.ChargingMode : null,
          postingMode: typeof prod.PostingMode === "string" ? prod.PostingMode : null,
          alwaysIncluded: Boolean(prod.AlwaysIncluded),
          ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
        });
        out.set(`${effectiveLocId ?? "portfolio"}:product:${prodId}`, {
          locationId: effectiveLocId,
          referenceType: "product",
          referenceId: prodId,
          referenceName: name,
          sourceUpdatedAt,
          payload,
        });
      }
    }

    // 4. rate_group
    if (allowedTypes.has("rate_group")) {
      const rateGroups: Record<string, any>[] = Array.isArray(ent.RateGroups)
        ? ent.RateGroups
        : Array.isArray(cfg.RateGroups)
          ? cfg.RateGroups
          : Array.isArray(ent.Rates)
            ? ent.Rates
            : Array.isArray(cfg.Rates)
              ? cfg.Rates
              : [];
      for (const rg of rateGroups) {
        const rgId = typeof rg?.Id === "string" ? rg.Id.trim() : "";
        if (!rgId) continue;
        const name = localizedString(rg.Name);
        const sourceUpdatedAt = typeof rg.UpdatedUtc === "string" ? rg.UpdatedUtc : null;
        const payload = sanitizeMewsReferencePayload({
          name,
          isPrivate: typeof rg.IsPrivate === "boolean" ? rg.IsPrivate : null,
          ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
        });
        out.set(`${effectiveLocId ?? "portfolio"}:rate_group:${rgId}`, {
          locationId: effectiveLocId,
          referenceType: "rate_group",
          referenceId: rgId,
          referenceName: name,
          sourceUpdatedAt,
          payload,
        });
      }
    }

    // 5. age_category
    if (allowedTypes.has("age_category")) {
      const ageCategories: Record<string, any>[] = Array.isArray(ent.AgeCategories)
        ? ent.AgeCategories
        : Array.isArray(cfg.AgeCategories)
          ? cfg.AgeCategories
          : [];
      if (ageCategories.length > 0) {
        for (const ac of ageCategories) {
          const acId = typeof ac?.Id === "string" ? ac.Id.trim() : "";
          if (!acId) continue;
          const name =
            localizedString(ac.Name) ??
            (typeof ac.Classification === "string" ? ac.Classification : null);
          const sourceUpdatedAt = typeof ac.UpdatedUtc === "string" ? ac.UpdatedUtc : null;
          const payload = sanitizeMewsReferencePayload({
            name,
            classification: typeof ac.Classification === "string" ? ac.Classification : null,
            minimalAge: typeof ac.MinimalAge === "number" ? ac.MinimalAge : null,
            maximalAge: typeof ac.MaximalAge === "number" ? ac.MaximalAge : null,
            ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
          });
          out.set(`${effectiveLocId ?? "portfolio"}:age_category:${acId}`, {
            locationId: effectiveLocId,
            referenceType: "age_category",
            referenceId: acId,
            referenceName: name,
            sourceUpdatedAt,
            payload,
          });
        }
      } else if (env.MEWS_CONFIG_ID) {
        for (const prop of propertiesForEnv(env as Env)) {
          if (prop.adultAgeCategoryId) {
            out.set(`${effectiveLocId ?? "portfolio"}:age_category:${prop.adultAgeCategoryId}`, {
              locationId: effectiveLocId,
              referenceType: "age_category",
              referenceId: prop.adultAgeCategoryId,
              referenceName: "Adult",
              sourceUpdatedAt: null,
              payload: { name: "Adult", classification: "Adult" },
            });
          }
          if (prop.childAgeCategoryId) {
            out.set(`${effectiveLocId ?? "portfolio"}:age_category:${prop.childAgeCategoryId}`, {
              locationId: effectiveLocId,
              referenceType: "age_category",
              referenceId: prop.childAgeCategoryId,
              referenceName: "Child",
              sourceUpdatedAt: null,
              payload: { name: "Child", classification: "Child" },
            });
          }
        }
      }
    }
  }

  return {
    ok: true,
    references: [...out.values()],
    syncedLocationIds,
  };
}

async function triggerMewsReferenceSyncImpl(
  request: Request,
  env: EnvWithDb,
): Promise<Response> {
  if (request.method !== "POST") {
    return fail(405, "method_not_allowed", {}, { Allow: "POST" });
  }

  const principal = await authorizeScopedRequest(request, env, "admin");
  if (principal instanceof Response) return principal;
  if (principal.canManageUsers === false) {
    return fail(403, "sync_requires_admin");
  }

  const db = env.DB as Db | undefined;
  if (!db) return fail(503, "D1 not configured");

  const rawText = await request.text().catch(() => "");
  if (rawText.length > 32_768) return fail(413, "body_too_large");

  let rawBody: unknown = {};
  if (rawText.trim()) {
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return fail(400, "invalid_body");
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return fail(400, "invalid_body");
    }
  }

  // Explicitly detect forbidden transactional / ARI reference types before schema parse
  const rawBodyObj = rawBody as Record<string, unknown>;
  if (Array.isArray(rawBodyObj.referenceTypes)) {
    const rawTypes = rawBodyObj.referenceTypes.map((t) => String(t ?? "").trim().toLowerCase());
    const forbidden = rawTypes.filter((t) =>
      (FORBIDDEN_TRANSACTIONAL_TYPES as readonly string[]).includes(t),
    );
    if (forbidden.length > 0) {
      return fail(400, "transactional_authority_violation", {
        forbiddenTypes: forbidden,
        transactionalAuthority: "mews",
      });
    }
    const invalid = rawTypes.filter(
      (t) => !(STABLE_MEWS_REFERENCE_TYPES as readonly string[]).includes(t),
    );
    if (invalid.length > 0) {
      return fail(400, "invalid_reference_type", { invalidTypes: invalid });
    }
  }

  const parsedInput = triggerMewsReferenceSyncSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    return fail(400, "invalid_body");
  }

  const queryLoc = requestedProperty(request);
  if (queryLoc instanceof Response) return queryLoc;

  const bodyLoc = parsedInput.data.locationId;
  if (queryLoc && bodyLoc && queryLoc !== bodyLoc) {
    return fail(400, "conflicting_location_scope");
  }
  const effectiveLocationId = bodyLoc ?? queryLoc ?? null;

  const denied = await verifyLocationAuthorized(principal, effectiveLocationId, db as any);
  if (denied) return denied;

  const tenantId = principal.tenantId;
  const actor = principal.email || principal.sub || "admin";
  const headerIdemKey = request.headers.get("Idempotency-Key")?.trim() || null;
  const idempotencyKey = parsedInput.data.idempotencyKey ?? headerIdemKey;

  const selectedTypes: MewsReferenceType[] = parsedInput.data.referenceTypes?.length
    ? ([...new Set(parsedInput.data.referenceTypes)] as MewsReferenceType[])
    : [...STABLE_MEWS_REFERENCE_TYPES];
  const selectedTypesSet = new Set<MewsReferenceType>(selectedTypes);

  const schema = await inspectSchema(db);

  // Check idempotency key replay in audit_logs
  if (idempotencyKey && schema.tables.has("audit_logs")) {
    const existingAudit = await db
      .prepare(
        `SELECT id, metadata_json, created_at
           FROM audit_logs
          WHERE tenant_id = ?1
            AND action = 'mews_reference_synced'
            AND json_extract(metadata_json, '$.idempotencyKey') = ?2
          ORDER BY created_at DESC, id DESC
          LIMIT 1`,
      )
      .bind(tenantId, idempotencyKey)
      .first<{ id: string; metadata_json: string | null; created_at: string }>()
      .catch(() => null);

    if (existingAudit && existingAudit.metadata_json) {
      try {
        const meta = JSON.parse(existingAudit.metadata_json) as Record<string, unknown>;
        const prevLoc = (meta.locationId as string | null) ?? null;
        const prevTypes = Array.isArray(meta.referenceTypes)
          ? [...meta.referenceTypes].sort().join(",")
          : "";
        const currTypes = [...selectedTypes].sort().join(",");
        if (prevLoc === effectiveLocationId && prevTypes === currTypes) {
          return json(
            {
              ok: true,
              tenantId,
              locationId: effectiveLocationId,
              syncedAt: existingAudit.created_at,
              transactionalAuthority: "mews",
              idempotentReplay: true,
              counts: (meta.counts as Record<string, number>) ?? {
                totalProcessed: 0,
                insertedCount: 0,
                updatedCount: 0,
                unchangedCount: 0,
                reconciledCount: 0,
                retiredCount: 0,
                staleMappingsCount: 0,
              },
              auditId: existingAudit.id,
            },
            200,
          );
        }
        return fail(409, "idempotency_key_conflict");
      } catch {
        /* proceed if metadata unreadable */
      }
    }
  }

  // Invoke existing Mews distributor configuration/get service
  const properties = propertiesForEnv(env as Env);
  const configIds = properties.map((p) => p.configId).filter(Boolean);
  const mewsRes = await mewsJson<Record<string, any>>(env as Env, "configuration/get", {
    Ids: configIds,
    PrimaryId: env.MEWS_CONFIG_ID ?? "",
    LanguageCode: "en-US",
  });

  const nowIso = new Date().toISOString();

  if (!mewsRes.ok || !mewsRes.data || typeof mewsRes.data !== "object") {
    const failAuditId = crypto.randomUUID();
    if (schema.tables.has("audit_logs")) {
      const failMeta = {
        locationId: effectiveLocationId,
        referenceTypes: selectedTypes,
        errorCode: "mews_upstream_failed",
        upstreamStatus: mewsRes.status,
      };
      await db
        .prepare(
          "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES (?1, ?2, ?3, 'mews_reference_sync_failed', 'mews_reference_sync', ?4, ?5, ?6)",
        )
        .bind(
          failAuditId,
          tenantId,
          actor,
          effectiveLocationId ?? "portfolio",
          JSON.stringify(failMeta),
          nowIso,
        )
        .run()
        .catch(() => undefined);
    }
    return fail(502, "mews_sync_failed", {
      upstreamStatus: mewsRes.status,
      auditId: failAuditId,
    });
  }

  const lookups = await loadTenantLookups(db, tenantId, schema);
  const validated = validateAndExtractMewsReferences(
    mewsRes.data,
    env,
    lookups,
    effectiveLocationId,
    selectedTypesSet,
  );

  if (!validated.ok) {
    const failAuditId = crypto.randomUUID();
    if (schema.tables.has("audit_logs")) {
      const failMeta = {
        locationId: effectiveLocationId,
        referenceTypes: selectedTypes,
        errorCode: "mews_incomplete_response",
        reason: validated.reason,
        missingCollections: validated.missingCollections,
      };
      await db
        .prepare(
          "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES (?1, ?2, ?3, 'mews_reference_sync_failed', 'mews_reference_sync', ?4, ?5, ?6)",
        )
        .bind(
          failAuditId,
          tenantId,
          actor,
          effectiveLocationId ?? "portfolio",
          JSON.stringify(failMeta),
          nowIso,
        )
        .run()
        .catch(() => undefined);
    }
    return fail(502, "mews_incomplete_response", {
      reason: validated.reason,
      missingCollections: validated.missingCollections,
      auditId: failAuditId,
    });
  }

  const extracted = validated.references;
  const syncedLocationIds = validated.syncedLocationIds;

  // The legacy schema has a tenant-wide UNIQUE(tenant_id, reference_type, reference_id)
  // constraint. It cannot safely represent the same Mews reference in two properties.
  // Reject conflicting ownership before constructing any D1 writes; never let the legacy
  // upsert silently move a reference from one property to another.
  if (!schema.isCandidateSyncSchema) {
    const existingLegacyRows = await db
      .prepare(
        "SELECT id, location_id, reference_type, reference_id FROM mews_reference_sync WHERE tenant_id = ?1",
      )
      .bind(tenantId)
      .all<Pick<RawSyncRow, "id" | "location_id" | "reference_type" | "reference_id">>();

    const existingLegacyByIdentity = new Map<string, string | null>();
    for (const row of existingLegacyRows.results ?? []) {
      existingLegacyByIdentity.set(
        `${row.reference_type}:${row.reference_id}`,
        row.location_id ?? null,
      );
    }

    const incomingLegacyByIdentity = new Map<string, string | null>();
    for (const ref of extracted) {
      const locationId = ref.locationId ?? effectiveLocationId ?? null;
      const identity = `${ref.referenceType}:${ref.referenceId}`;
      const previousIncomingLocation = incomingLegacyByIdentity.get(identity);
      const existingLocation = existingLegacyByIdentity.get(identity);
      const conflictingLocation =
        (previousIncomingLocation && locationId && previousIncomingLocation !== locationId)
          ? previousIncomingLocation
          : (existingLocation && locationId && existingLocation !== locationId)
            ? existingLocation
            : null;

      if (conflictingLocation) {
        return fail(409, "mews_reference_location_conflict", {
          referenceType: ref.referenceType,
          referenceId: ref.referenceId,
          existingLocationId: conflictingLocation,
          incomingLocationId: locationId,
          reason: "legacy_schema_cannot_store_property_scoped_reference_identity",
        });
      }
      if (locationId) incomingLegacyByIdentity.set(identity, locationId);
    }
  }

  // Load existing mews_reference_sync rows for tenant
  const selectCols = schema.isCandidateSyncSchema
    ? "tenant_id, location_id, reference_type, reference_id, reference_name, source_updated_at, synced_at, reconciled_at, status"
    : "id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at, created_at";
  const existingSyncRes = await db
    .prepare(`SELECT ${selectCols} FROM mews_reference_sync WHERE tenant_id = ?1`)
    .bind(tenantId)
    .all<RawSyncRow>()
    .catch(() => ({ results: [] as RawSyncRow[] }));

  const syncReferenceKey = (
    locationId: string | null | undefined,
    referenceType: string,
    referenceId: string,
  ): string => `${locationId ?? "portfolio"}:${referenceType}:${referenceId}`;

  const existingByKey = new Map<string, RawSyncRow>();
  const existingNullLocByTypeAndId = new Map<string, RawSyncRow>();
  for (const row of existingSyncRes.results ?? []) {
    existingByKey.set(
      syncReferenceKey(row.location_id, row.reference_type, row.reference_id),
      row,
    );
    if (!row.location_id) {
      existingNullLocByTypeAndId.set(`${row.reference_type}:${row.reference_id}`, row);
    }
  }

  // Load existing mews_mappings if table exists
  let existingMappings: RawMappingRow[] = [];
  if (schema.tables.has("mews_mappings")) {
    const mRes = await db
      .prepare(
        "SELECT id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status, last_synced_at, created_at, updated_at FROM mews_mappings WHERE tenant_id = ?1",
      )
      .bind(tenantId)
      .all<RawMappingRow>()
      .catch(() => ({ results: [] as RawMappingRow[] }));
    existingMappings = mRes.results ?? [];
  }

  const statements: Stmt[] = [];
  let insertedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let reconciledCount = 0;
  let retiredCount = 0;
  let staleMappingsCount = 0;

  const seenKeys = new Set<string>();
  const seenMewsIdsByLocAndType = new Map<string, Set<string>>();

  for (const ref of extracted) {
    const preResolvedLocId = ref.locationId ?? effectiveLocationId;
    const existing =
      existingByKey.get(syncReferenceKey(preResolvedLocId, ref.referenceType, ref.referenceId)) ??
      existingNullLocByTypeAndId.get(`${ref.referenceType}:${ref.referenceId}`);
    const resolvedLocationId = preResolvedLocId ?? existing?.location_id ?? null;
    const key = syncReferenceKey(resolvedLocationId, ref.referenceType, ref.referenceId);
    seenKeys.add(key);

    if (resolvedLocationId) {
      const locTypeKey = `${resolvedLocationId}:${ref.referenceType}`;
      const typeSet = seenMewsIdsByLocAndType.get(locTypeKey) ?? new Set<string>();
      typeSet.add(ref.referenceId);
      seenMewsIdsByLocAndType.set(locTypeKey, typeSet);
    }

    const binding = resolveCanonicalBindingForReference(
      ref.referenceType,
      ref.referenceId,
      resolvedLocationId,
      lookups,
      existingMappings,
    );
    const isReconciled = Boolean(binding) || ref.referenceType === "age_category";
    if (isReconciled) reconciledCount++;

    const payloadJson = JSON.stringify(ref.payload);

    if (!existing) {
      insertedCount++;
    } else {
      const existingPayloadObj = sanitizeMewsReferencePayload(existing.payload_json ?? null);
      const existingPayloadNorm = JSON.stringify(existingPayloadObj);
      const wasReconciled = Boolean(existing.reconciled_at);
      const wasRetired =
        existing.status === "retired" || existingPayloadObj.status === "retired";
      const locChanged = (existing.location_id ?? null) !== (resolvedLocationId ?? null);
      const nameChanged =
        schema.isCandidateSyncSchema &&
        (existing.reference_name ?? null) !== (ref.referenceName ?? null);

      if (
        existingPayloadNorm !== payloadJson ||
        wasReconciled !== isReconciled ||
        wasRetired ||
        locChanged ||
        nameChanged
      ) {
        updatedCount++;
      } else {
        unchangedCount++;
      }
    }

    const reconciledAtValue = isReconciled ? (existing?.reconciled_at ?? nowIso) : null;

    if (schema.isCandidateSyncSchema) {
      const candidateLocId =
        resolvedLocationId ??
        [...lookups.locationsById.keys()][0] ??
        "unknown";
      statements.push(
        db
          .prepare(
            `INSERT INTO mews_reference_sync
               (tenant_id, location_id, reference_type, reference_id, reference_name, source_updated_at, synced_at, reconciled_at, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'active', ?7)
             ON CONFLICT (tenant_id, location_id, reference_type, reference_id) DO UPDATE SET
               reference_name = excluded.reference_name,
               source_updated_at = excluded.source_updated_at,
               synced_at = excluded.synced_at,
               reconciled_at = excluded.reconciled_at,
               status = 'active',
               updated_at = excluded.updated_at`,
          )
          .bind(
            tenantId,
            candidateLocId,
            ref.referenceType,
            ref.referenceId,
            ref.referenceName,
            ref.sourceUpdatedAt,
            nowIso,
            reconciledAtValue,
          ),
      );
    } else {
      const rowId = existing?.id ?? `sync:${tenantId}:${ref.referenceType}:${ref.referenceId}`;
      statements.push(
        db
          .prepare(
            `INSERT INTO mews_reference_sync
               (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'mews', ?7, ?8, ?7)
             ON CONFLICT (tenant_id, reference_type, reference_id) DO UPDATE SET
               location_id = COALESCE(excluded.location_id, mews_reference_sync.location_id),
               payload_json = excluded.payload_json,
               synced_at = excluded.synced_at,
               reconciled_at = excluded.reconciled_at`,
          )
          .bind(
            rowId,
            tenantId,
            resolvedLocationId,
            ref.referenceType,
            ref.referenceId,
            payloadJson,
            nowIso,
            reconciledAtValue,
          ),
      );
    }

    // Reconcile matching mews_mappings rows if enabled (enforcing reference-type and resolved location correspondence)
    if (parsedInput.data.reconcileMappings && existingMappings.length > 0 && resolvedLocationId) {
      for (const m of existingMappings) {
        if (
          m.mews_id === ref.referenceId &&
          doesMappingTypeMatchReferenceType(m.type, ref.referenceType) &&
          m.location_id === resolvedLocationId &&
          (!effectiveLocationId || m.location_id === effectiveLocationId)
        ) {
          const nextName = ref.referenceName || m.mews_name;
          statements.push(
            db
              .prepare(
                "UPDATE mews_mappings SET mapping_status = 'mapped', mews_name = ?1, last_synced_at = ?2, updated_at = ?2 WHERE tenant_id = ?3 AND id = ?4",
              )
              .bind(nextName, nowIso, tenantId, m.id),
          );
        }
      }
    }
  }

  // Only locations explicitly resolved from validated upstream configurations are in scope.
  // An empty resolved-scope set never implies portfolio-wide coverage.
  const isLocationInSyncedScope = (locId: string | null | undefined): boolean => {
    if (!locId) return false;
    if (effectiveLocationId) return locId === effectiveLocationId && syncedLocationIds.has(locId);
    return syncedLocationIds.has(locId);
  };

  // Mark previously synced rows in the synced scope & types that were absent from upstream as retired/stale
  for (const existing of existingSyncRes.results ?? []) {
    if (!selectedTypesSet.has(existing.reference_type as MewsReferenceType)) continue;
    if (!isLocationInSyncedScope(existing.location_id)) continue;
    const key = syncReferenceKey(
      existing.location_id,
      existing.reference_type,
      existing.reference_id,
    );
    if (seenKeys.has(key)) continue;

    retiredCount++;
    if (schema.isCandidateSyncSchema) {
      statements.push(
        db
          .prepare(
            "UPDATE mews_reference_sync SET status = 'retired', reconciled_at = NULL, updated_at = ?1 WHERE tenant_id = ?2 AND location_id = ?3 AND reference_type = ?4 AND reference_id = ?5",
          )
          .bind(
            nowIso,
            tenantId,
            existing.location_id,
            existing.reference_type,
            existing.reference_id,
          ),
      );
    } else {
      const prevPayload = sanitizeMewsReferencePayload(existing.payload_json ?? null);
      const retiredPayload = JSON.stringify({ ...prevPayload, status: "retired" });
      statements.push(
        db
          .prepare(
            "UPDATE mews_reference_sync SET payload_json = ?1, reconciled_at = NULL WHERE tenant_id = ?2 AND id = ?3",
          )
          .bind(retiredPayload, tenantId, existing.id),
      );
    }
  }

  // Mark mews_mappings in the synced scope whose Mews reference was absent as stale
  if (parsedInput.data.reconcileMappings && existingMappings.length > 0) {
    for (const m of existingMappings) {
      if (!isLocationInSyncedScope(m.location_id)) continue;
      const correspondingRefType = MAPPING_TYPE_TO_REF_TYPE[m.type];
      if (!correspondingRefType || !selectedTypesSet.has(correspondingRefType)) continue;
      const seenForType = seenMewsIdsByLocAndType.get(`${m.location_id}:${correspondingRefType}`);
      const alsoSeenInProduct =
        m.type === "rate" &&
        seenMewsIdsByLocAndType.get(`${m.location_id}:product`)?.has(m.mews_id);
      if (!seenForType?.has(m.mews_id) && !alsoSeenInProduct) {
        staleMappingsCount++;
        if (m.mapping_status !== "stale") {
          statements.push(
            db
              .prepare(
                "UPDATE mews_mappings SET mapping_status = 'stale', updated_at = ?1 WHERE tenant_id = ?2 AND id = ?3",
              )
              .bind(nowIso, tenantId, m.id),
          );
        }
      }
    }
  }

  const auditId = crypto.randomUUID();
  const counts = {
    totalProcessed: extracted.length,
    insertedCount,
    updatedCount,
    unchangedCount,
    reconciledCount,
    retiredCount,
    staleMappingsCount,
  };

  if (schema.tables.has("audit_logs")) {
    const auditMetadata: Record<string, unknown> = {
      locationId: effectiveLocationId,
      referenceTypes: selectedTypes,
      counts,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };
    statements.push(
      db
        .prepare(
          "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES (?1, ?2, ?3, 'mews_reference_synced', 'mews_reference_sync', ?4, ?5, ?6)",
        )
        .bind(
          auditId,
          tenantId,
          actor,
          effectiveLocationId ?? "portfolio",
          JSON.stringify(auditMetadata),
          nowIso,
        ),
    );
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }

  return json(
    {
      ok: true,
      tenantId,
      locationId: effectiveLocationId,
      syncedAt: nowIso,
      transactionalAuthority: "mews",
      idempotentReplay: false,
      counts,
      auditId,
    },
    200,
  );
}

// ---------------------------------------------------------------------------
// Guarded Exports
// ---------------------------------------------------------------------------

async function guarded(label: string, fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    console.warn(`[audit-sync] ${label} failed`, error);
    return fail(503, "service_unavailable");
  }
}

export function listAuditLogs(request: Request, env: EnvWithDb): Promise<Response> {
  return guarded("listAuditLogs", () => listAuditLogsImpl(request, env));
}

export function getDataSyncStatus(request: Request, env: EnvWithDb): Promise<Response> {
  return guarded("getDataSyncStatus", () => getDataSyncStatusImpl(request, env));
}

export function triggerMewsReferenceSync(request: Request, env: EnvWithDb): Promise<Response> {
  return guarded("triggerMewsReferenceSync", () => triggerMewsReferenceSyncImpl(request, env));
}
