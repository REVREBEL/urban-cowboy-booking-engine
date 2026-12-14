/**
 * COW-157 policy definitions, availability and assignments + rate geo targeting.
 *
 * Every handler re-authorizes at the Worker boundary and scopes by the bound
 * tenant. Property-scoped targets (locations, room types, rates) are checked
 * against the verified principal's property access. Validation is shared with
 * the admin editors through src/shared/policy-targeting.ts; database triggers in
 * migration 0014 remain the final guard.
 */
import { json, type Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  type Principal,
} from "./auth.ts";
import { getDb } from "./d1.ts";
import { engineOptionState } from "./engine-options.ts";
import {
  GEO_TARGET_MODES,
  POLICY_AVAILABILITY_SCOPES,
  POLICY_TYPES,
  validateGeoRule,
  validatePolicyAssignment,
  validatePolicyDefinition,
  type PolicyAssignmentInput,
  type PolicyAvailabilityScope,
  type PolicyDefinitionInput,
  type PolicyTargetType,
  type PolicyType,
} from "../src/shared/policy-targeting.ts";

export interface PoliciesAdminCtx {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export type PoliciesAdminAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

interface Authorized {
  principal: Principal;
  tenant: string;
  db: D1Database;
}

const noStore = "no-store, private";
const respond = (body: unknown, status = 200) => json(body, status, noStore);

function failClosedTenant(authorization: Principal | Response): string | Response {
  if (authorization instanceof Response) return authorization;
  const tenant = authorization.tenantId?.trim();
  if (!tenant) return respond({ error: "tenant_scope_not_configured" }, 503);
  return tenant;
}

async function authorize(
  ctx: PoliciesAdminCtx,
  role: "viewer" | "admin",
  authorizeFn: PoliciesAdminAuthorize,
): Promise<Authorized | Response> {
  const authorization = await authorizeFn(ctx.request, ctx.env, role);
  const tenant = failClosedTenant(authorization);
  if (tenant instanceof Response) return tenant;
  const db = getDb(ctx.env);
  if (!db) return respond({ error: "D1 not configured" }, 503);
  return { principal: authorization as Principal, tenant, db };
}

async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return respond({ error: "invalid_json_body" }, 400);
    return value as Record<string, unknown>;
  } catch {
    return respond({ error: "invalid_json_body" }, 400);
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function bool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (value === true || value === 1 || value === "1" || value === "true") return true;
  if (value === false || value === 0 || value === "0" || value === "false") return false;
  return fallback;
}

function int(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : Number.NaN;
}

function camel<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const [key, value] of Object.entries(row)) {
    if (!key.includes("_")) continue;
    const name = key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
    if (!(name in out)) out[name] = value;
  }
  return out;
}

function decodeId(value: string, error: string): string | Response {
  try {
    const id = decodeURIComponent(value);
    return id ? id : respond({ error }, 400);
  } catch {
    return respond({ error }, 400);
  }
}

/** Property-scoped principals only see rows for their properties (tenant-wide rows stay visible). */
function filterByAuthorizedProperty<T extends Record<string, unknown>>(
  principal: Principal,
  rows: T[],
  key: (row: T) => string | null | undefined,
): T[] {
  if (principal.authorizedProperties === "all") return rows;
  const allowed = new Set(principal.authorizedProperties ?? []);
  return rows.filter((row) => {
    const value = key(row);
    return !value || allowed.has(value);
  });
}

function targetColumns(targetType: PolicyTargetType, targetId: string | null) {
  return {
    locationId: targetType === "property" ? targetId : null,
    roomTypeId: targetType === "room_type" ? targetId : null,
    rateId: targetType === "rate" ? targetId : null,
    isGlobal: targetType === "global" ? 1 : 0,
  };
}

function targetFromRow(row: Record<string, unknown>): { targetType: PolicyTargetType; targetId: string | null } {
  if (row.is_global === 1) return { targetType: "global", targetId: null };
  if (row.location_id) return { targetType: "property", targetId: String(row.location_id) };
  if (row.room_type_id) return { targetType: "room_type", targetId: String(row.room_type_id) };
  if (row.rate_id) return { targetType: "rate", targetId: String(row.rate_id) };
  return { targetType: "global", targetId: null };
}

/** Property a target belongs to; undefined target, null means tenant-wide. */
async function targetProperty(
  db: D1Database,
  tenant: string,
  targetType: PolicyTargetType,
  targetId: string | null,
): Promise<{ locationId: string | null } | Response> {
  if (targetType === "global") return { locationId: null };
  if (!targetId) return respond({ error: "target_required" }, 400);
  if (targetType === "property") {
    const location = await db.prepare("SELECT id FROM locations WHERE tenant_id=?1 AND id=?2").bind(tenant, targetId).first();
    return location ? { locationId: targetId } : respond({ error: "target_not_found" }, 404);
  }
  const query =
    targetType === "room_type"
      ? "SELECT id, location_id FROM room_types WHERE tenant_id=?1 AND id=?2"
      : "SELECT id, location_id FROM rates WHERE tenant_id=?1 AND id=?2";
  const row = (await db.prepare(query).bind(tenant, targetId).first()) as
    | { id: string; location_id: string | null }
    | null;
  if (!row) return respond({ error: "target_not_found" }, 404);
  return { locationId: row.location_id ?? null };
}

function authorizeTarget(
  principal: Principal,
  targetType: PolicyTargetType,
  locationId: string | null,
): Response | null {
  // A global assignment changes every property, so it needs portfolio access.
  if (targetType === "global") {
    return principal.authorizedProperties === "all" ? null : respond({ error: "forbidden", reason: "portfolio_scope_required" }, 403);
  }
  if (!locationId) {
    return principal.authorizedProperties === "all" ? null : respond({ error: "forbidden" }, 403);
  }
  return isPropertyAuthorized(principal, locationId) ? null : respond({ error: "forbidden" }, 403);
}

async function policyRow(db: D1Database, tenant: string, policyId: string) {
  return (await db
    .prepare("SELECT * FROM policies WHERE tenant_id=?1 AND id=?2")
    .bind(tenant, policyId)
    .first()) as Record<string, unknown> | null;
}

async function uniqueSlug(
  db: D1Database,
  tenant: string,
  base: string,
  excludeId: string | null = null,
): Promise<string> {
  const normalized = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "policy";
  let candidate = normalized;
  for (let suffix = 2; suffix < 1000; suffix++) {
    const existing = (await db
      .prepare("SELECT id FROM policies WHERE tenant_id=?1 AND slug=?2 AND (?3 IS NULL OR id<>?3)")
      .bind(tenant, candidate, excludeId)
      .first()) as { id?: string } | null;
    if (!existing) return candidate;
    candidate = `${normalized}_${suffix}`;
  }
  return `${normalized}_${crypto.randomUUID().slice(0, 8)}`;
}

// ============================================================================
// Lookups
// ============================================================================

export async function getPolicyLookups(
  ctx: PoliciesAdminCtx,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "viewer", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const [policyTypes, timeUnits, geoRegions, locations, rates, roomTypes] = await Promise.all([
    db.prepare("SELECT code,name,description,sort_order,active FROM sys_policy_types ORDER BY sort_order, code").all(),
    db.prepare("SELECT code,name,sort_order FROM sys_time_units ORDER BY sort_order, code").all(),
    db.prepare("SELECT code,name,sort_order FROM sys_geo_regions ORDER BY sort_order, code").all(),
    db.prepare("SELECT id,slug,name FROM locations WHERE tenant_id=?1 ORDER BY name, id").bind(tenant).all(),
    db.prepare("SELECT id,name,location_id FROM rates WHERE tenant_id=?1 ORDER BY name, id").bind(tenant).all(),
    db.prepare("SELECT id,name,location_id FROM room_types WHERE tenant_id=?1 ORDER BY name, id").bind(tenant).all(),
  ]);
  const principal = auth.principal;
  return respond({
    policyTypes: policyTypes.results ?? [],
    timeUnits: timeUnits.results ?? [],
    geoRegions: geoRegions.results ?? [],
    geoModes: GEO_TARGET_MODES,
    availabilityScopes: POLICY_AVAILABILITY_SCOPES,
    locations: filterByAuthorizedProperty(principal, (locations.results ?? []) as Array<Record<string, unknown>>, (row) => String(row.id)),
    rates: filterByAuthorizedProperty(principal, (rates.results ?? []) as Array<Record<string, unknown>>, (row) => row.location_id ? String(row.location_id) : null),
    roomTypes: filterByAuthorizedProperty(principal, (roomTypes.results ?? []) as Array<Record<string, unknown>>, (row) => row.location_id ? String(row.location_id) : null),
  });
}

// ============================================================================
// Definitions
// ============================================================================

export async function listAdminPolicies(
  ctx: PoliciesAdminCtx,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "viewer", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const url = new URL(ctx.request.url);
  const type = url.searchParams.get("type");
  const locationId = url.searchParams.get("location");
  if (type && !POLICY_TYPES.includes(type as (typeof POLICY_TYPES)[number])) {
    return respond({ error: "invalid_policy_type" }, 400);
  }
  if (locationId) {
    const owned = await db.prepare("SELECT id FROM locations WHERE tenant_id=?1 AND id=?2").bind(tenant, locationId).first();
    if (!owned) return respond({ error: "invalid_location" }, 400);
    if (!isPropertyAuthorized(auth.principal, locationId)) return respond({ error: "forbidden" }, 403);
  }
  const rows = await db
    .prepare(
      `SELECT p.*, t.name AS type_name,
         (SELECT count(*) FROM policy_assignments a WHERE a.tenant_id=p.tenant_id AND a.policy_id=p.id) AS assignment_count,
         (SELECT count(*) FROM policy_availability_locations l WHERE l.tenant_id=p.tenant_id AND l.policy_id=p.id) AS availability_count
       FROM policies p
       JOIN sys_policy_types t ON t.code=p.type_id
       WHERE p.tenant_id=?1
         AND (?2 IS NULL OR p.type_id=?2)
         AND (?3 IS NULL OR p.availability_scope='tenant'
              OR EXISTS (SELECT 1 FROM policy_availability_locations l
                         WHERE l.tenant_id=p.tenant_id AND l.policy_id=p.id AND l.location_id=?3 AND l.enabled=1))
       ORDER BY p.sort_order, p.name, p.id`,
    )
    .bind(tenant, type, locationId)
    .all();
  const items = (rows.results ?? []).map((row) => camel(row as Record<string, unknown>));
  return respond({ items, policies: items });
}

export async function getAdminPolicy(
  ctx: PoliciesAdminCtx,
  policyId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "viewer", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const policy = await policyRow(db, tenant, policyId);
  if (!policy) return respond({ error: "policy_not_found" }, 404);
  const [availability, assignments] = await Promise.all([
    db.prepare(
      `SELECT l.location_id, l.enabled, loc.name AS location_name
       FROM policy_availability_locations l
       JOIN locations loc ON loc.tenant_id=l.tenant_id AND loc.id=l.location_id
       WHERE l.tenant_id=?1 AND l.policy_id=?2 ORDER BY loc.name, l.location_id`,
    ).bind(tenant, policyId).all(),
    db.prepare(
      `SELECT a.*, p.name AS policy_name, p.type_id, p.slug,
         COALESCE(l.name, rt.name, r.name) AS target_name,
         COALESCE(a.location_id, rt.location_id, r.location_id) AS target_location_id
       FROM policy_assignments a
       JOIN policies p ON p.tenant_id=a.tenant_id AND p.id=a.policy_id
       LEFT JOIN locations l ON l.tenant_id=a.tenant_id AND l.id=a.location_id
       LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
       LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
       WHERE a.tenant_id=?1 AND a.policy_id=?2
       ORDER BY a.override_priority DESC, a.display_order, a.id`,
    ).bind(tenant, policyId).all(),
  ]);
  const availabilityItems = filterByAuthorizedProperty(
    auth.principal,
    (availability.results ?? []) as Array<Record<string, unknown>>,
    (row) => row.location_id ? String(row.location_id) : null,
  ).map((row) => camel(row));
  const assignmentItems = filterByAuthorizedProperty(
    auth.principal,
    (assignments.results ?? []) as Array<Record<string, unknown>>,
    (row) => row.target_location_id ? String(row.target_location_id) : null,
  ).map((row) => ({
    ...camel(row),
    ...targetFromRow(row),
  }));
  return respond({
    ...camel(policy),
    availabilityScope: policy.availability_scope,
    availabilityLocations: availabilityItems,
    assignmentCount: assignmentItems.length,
    assignments: assignmentItems,
  });
}

function nullableInt(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : Number.NaN;
}

function definitionInput(body: Record<string, unknown>): PolicyDefinitionInput {
  return {
    typeId: (text(body.typeId) ?? text(body.type_id) ?? "") as PolicyType,
    name: (text(body.name) ?? "") as string,
    slug: text(body.slug),
    availabilityScope: (text(body.availabilityScope) ?? text(body.availability_scope) ?? undefined) as PolicyAvailabilityScope | undefined,
    active: body.active === undefined ? undefined : bool(body.active, true),
    sortOrder: body.sortOrder === undefined && body.sort_order === undefined ? undefined : int(body.sortOrder ?? body.sort_order, 0),
    cancellationPenaltyWindow: nullableInt(body.cancellationPenaltyWindow ?? body.cancellation_penalty_window),
    cancellationPenaltyTimelineId: text(body.cancellationPenaltyTimelineId) ?? text(body.cancellation_penalty_timeline_id),
    cancellationFullForfeitWindow: nullableInt(body.cancellationFullForfeitWindow ?? body.cancellation_full_forfeit_window),
    cancellationFullForfeitTimelineId: text(body.cancellationFullForfeitTimelineId) ?? text(body.cancellation_full_forfeit_timeline_id),
  };
}

/**
 * A definition is shared beyond a restricted principal when it is tenant-scoped,
 * available at a property they cannot access, or assigned globally / at such a
 * property. Shared definitions may only be changed by portfolio admins.
 */
async function definitionAffectsUnauthorizedProperty(
  db: D1Database,
  tenant: string,
  policy: Record<string, unknown>,
  principal: Principal,
): Promise<boolean> {
  if (principal.authorizedProperties === "all") return false;
  if (String(policy.availability_scope) === "tenant") return true;
  const availability = await db
    .prepare("SELECT location_id FROM policy_availability_locations WHERE tenant_id=?1 AND policy_id=?2 AND enabled=1")
    .bind(tenant, policy.id)
    .all();
  for (const row of (availability.results ?? []) as Array<{ location_id: string }>) {
    if (!isPropertyAuthorized(principal, row.location_id)) return true;
  }
  const assignments = await db
    .prepare(
      `SELECT a.is_global,
              COALESCE(a.location_id, rt.location_id, r.location_id) AS target_location_id,
              a.location_id, a.room_type_id, a.rate_id
       FROM policy_assignments a
       LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
       LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
       WHERE a.tenant_id=?1 AND a.policy_id=?2`,
    )
    .bind(tenant, policy.id)
    .all();
  for (const row of (assignments.results ?? []) as Array<Record<string, unknown>>) {
    if (row.is_global === 1) return true;
    const locationId = row.target_location_id ? String(row.target_location_id) : null;
    if (!locationId || !isPropertyAuthorized(principal, locationId)) return true;
  }
  return false;
}

async function validateDefinitionReferences(db: D1Database, input: PolicyDefinitionInput): Promise<Response | null> {
  const type = await db.prepare("SELECT code FROM sys_policy_types WHERE code=?1 AND active=1").bind(input.typeId).first();
  if (!type) return respond({ error: "invalid_policy_type" }, 400);
  for (const unit of [input.cancellationPenaltyTimelineId, input.cancellationFullForfeitTimelineId]) {
    if (!unit) continue;
    const exists = await db.prepare("SELECT code FROM sys_time_units WHERE code=?1").bind(unit).first();
    if (!exists) return respond({ error: "invalid_time_unit", unit }, 400);
  }
  return null;
}

export async function createAdminPolicy(
  ctx: PoliciesAdminCtx,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const input = definitionInput(body);
  const issues = validatePolicyDefinition(input);
  if (issues.length) return respond({ error: "invalid_policy", issues }, 400);
  const referenceError = await validateDefinitionReferences(db, input);
  if (referenceError) return referenceError;
  if (input.availabilityScope === "tenant" && auth.principal.authorizedProperties !== "all") {
    return respond({ error: "portfolio_scope_required", reason: "Creating a tenant-wide definition requires portfolio access" }, 403);
  }
  const id = crypto.randomUUID();
  const slug = await uniqueSlug(db, tenant, input.slug ?? input.name);
  await db
    .prepare(
      `INSERT INTO policies
        (id,tenant_id,type_id,name,slug,short_name,short_description,long_description,
         image_name,image_path,icon_id,active,sort_order,availability_scope,
         cancellation_penalty_window,cancellation_penalty_timeline_id,
         cancellation_full_forfeit_window,cancellation_full_forfeit_timeline_id)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)`,
    )
    .bind(
      id, tenant, input.typeId, input.name.trim(), slug,
      text(body.shortName) ?? text(body.short_name), text(body.shortDescription) ?? text(body.short_description),
      text(body.longDescription) ?? text(body.long_description),
      text(body.imageName) ?? text(body.image_name), text(body.imagePath) ?? text(body.image_path),
      text(body.iconId) ?? text(body.icon_id),
      input.active === false ? 0 : 1, input.sortOrder ?? 0, input.availabilityScope ?? "unknown",
      input.cancellationPenaltyWindow, input.cancellationPenaltyTimelineId,
      input.cancellationFullForfeitWindow, input.cancellationFullForfeitTimelineId,
    )
    .run();
  return getAdminPolicy(ctx, id, authorizeFn);
}

export async function updateAdminPolicy(
  ctx: PoliciesAdminCtx,
  policyId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const existing = await policyRow(db, tenant, policyId);
  if (!existing) return respond({ error: "policy_not_found" }, 404);
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const merged: PolicyDefinitionInput = {
    typeId: (text(body.typeId) ?? text(body.type_id) ?? String(existing.type_id)) as PolicyType,
    name: text(body.name) ?? String(existing.name),
    slug: text(body.slug) ?? String(existing.slug ?? ""),
    availabilityScope: (text(body.availabilityScope) ?? text(body.availability_scope) ?? undefined) as PolicyAvailabilityScope | undefined,
    active: body.active === undefined ? Boolean(existing.active) : bool(body.active, true),
    sortOrder: body.sortOrder === undefined && body.sort_order === undefined ? Number(existing.sort_order ?? 0) : int(body.sortOrder ?? body.sort_order, 0),
    cancellationPenaltyWindow: body.cancellationPenaltyWindow !== undefined || body.cancellation_penalty_window !== undefined
      ? nullableInt(body.cancellationPenaltyWindow ?? body.cancellation_penalty_window)
      : nullableInt(existing.cancellation_penalty_window),
    cancellationPenaltyTimelineId: text(body.cancellationPenaltyTimelineId) ?? text(body.cancellation_penalty_timeline_id) ?? (existing.cancellation_penalty_timeline_id as string | null),
    cancellationFullForfeitWindow: body.cancellationFullForfeitWindow !== undefined || body.cancellation_full_forfeit_window !== undefined
      ? nullableInt(body.cancellationFullForfeitWindow ?? body.cancellation_full_forfeit_window)
      : nullableInt(existing.cancellation_full_forfeit_window),
    cancellationFullForfeitTimelineId: text(body.cancellationFullForfeitTimelineId) ?? text(body.cancellation_full_forfeit_timeline_id) ?? (existing.cancellation_full_forfeit_timeline_id as string | null),
  };
  const issues = validatePolicyDefinition(merged);
  if (issues.length) return respond({ error: "invalid_policy", issues }, 400);
  if (merged.typeId !== existing.type_id) {
    const inUse = await db.prepare("SELECT 1 AS n FROM policy_assignments WHERE tenant_id=?1 AND policy_id=?2 LIMIT 1").bind(tenant, policyId).first();
    if (inUse) return respond({ error: "policy_type_in_use" }, 409);
  }
  const referenceError = await validateDefinitionReferences(db, merged);
  if (referenceError) return referenceError;
  // Shared definitions (tenant-wide, available, or assigned beyond this
  // principal's properties) may only be changed by portfolio admins. The
  // proposed availability scope is checked too, so a scoped admin cannot
  // widen a definition to tenant scope.
  const currentScope = String(existing.availability_scope);
  if (await definitionAffectsUnauthorizedProperty(db, tenant, existing, auth.principal)) {
    return respond({ error: "portfolio_scope_required", reason: "This definition is shared with properties outside your scope" }, 403);
  }
  if (merged.availabilityScope === "tenant" && currentScope !== "tenant" && auth.principal.authorizedProperties !== "all") {
    return respond({ error: "portfolio_scope_required", reason: "Changing tenant-wide availability requires portfolio access" }, 403);
  }
  const slug = await uniqueSlug(db, tenant, merged.slug || merged.name, policyId);
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `UPDATE policies SET
         type_id=?1,name=?2,slug=?3,short_name=?4,short_description=?5,long_description=?6,
         image_name=?7,image_path=?8,icon_id=?9,active=?10,sort_order=?11,
         cancellation_penalty_window=?12,cancellation_penalty_timeline_id=?13,
         cancellation_full_forfeit_window=?14,cancellation_full_forfeit_timeline_id=?15,
         updated_at=datetime('now')
       WHERE tenant_id=?16 AND id=?17`,
    ).bind(
      merged.typeId, merged.name.trim(), slug,
      text(body.shortName) ?? text(body.short_name) ?? existing.short_name,
      text(body.shortDescription) ?? text(body.short_description) ?? existing.short_description,
      text(body.longDescription) ?? text(body.long_description) ?? existing.long_description,
      text(body.imageName) ?? text(body.image_name) ?? existing.image_name,
      text(body.imagePath) ?? text(body.image_path) ?? existing.image_path,
      text(body.iconId) ?? text(body.icon_id) ?? existing.icon_id,
      merged.active ? 1 : 0, merged.sortOrder,
      merged.cancellationPenaltyWindow, merged.cancellationPenaltyTimelineId,
      merged.cancellationFullForfeitWindow, merged.cancellationFullForfeitTimelineId,
      tenant, policyId,
    ),
  ];
  // Only touch availability_scope when asked: the scope trigger keys off the
  // column appearing in the SET list, not on whether the value changed.
  if (merged.availabilityScope) {
    statements.push(
      db.prepare("UPDATE policies SET availability_scope=?1 WHERE tenant_id=?2 AND id=?3")
        .bind(merged.availabilityScope, tenant, policyId),
    );
  }
  try {
    await db.batch(statements);
  } catch (error) {
    const message = String(error);
    if (/policy_assignments_require_availability|policy_not_location_scoped/.test(message)) {
      return respond({ error: "policy_availability_conflict" }, 409);
    }
    if (/UNIQUE/.test(message)) return respond({ error: "duplicate_policy_slug" }, 409);
    throw error;
  }
  return getAdminPolicy(ctx, policyId, authorizeFn);
}

export async function deleteAdminPolicy(
  ctx: PoliciesAdminCtx,
  policyId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const existing = await policyRow(db, tenant, policyId);
  if (!existing) return respond({ error: "policy_not_found" }, 404);
  if (await definitionAffectsUnauthorizedProperty(db, tenant, existing, auth.principal)) {
    return respond({ error: "portfolio_scope_required", reason: "This definition is shared with properties outside your scope" }, 403);
  }
  const counts = (await db
    .prepare(
      `SELECT
        (SELECT count(*) FROM policy_assignments WHERE tenant_id=?1 AND policy_id=?2) AS assignments,
        (SELECT count(*) FROM policy_availability_locations WHERE tenant_id=?1 AND policy_id=?2) AS availability,
        (SELECT count(*) FROM editorial_entity_links WHERE tenant_id=?1 AND policy_definition_id=?2) AS editorial,
        (SELECT count(*) FROM media_placements WHERE tenant_id=?1 AND target_table='policies' AND target_id=?2) AS media`,
    )
    .bind(tenant, policyId)
    .first()) as Record<string, number> | null;
  const inUse = counts && (counts.assignments || counts.availability || counts.editorial || counts.media);
  if (inUse) return respond({ error: "policy_in_use", counts }, 409);
  await db.prepare("DELETE FROM policies WHERE tenant_id=?1 AND id=?2").bind(tenant, policyId).run();
  return respond({ success: true, id: policyId });
}

// ============================================================================
// Availability
// ============================================================================

export async function setPolicyAvailability(
  ctx: PoliciesAdminCtx,
  policyId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const { db, tenant } = auth;
  const policy = await policyRow(db, tenant, policyId);
  if (!policy) return respond({ error: "policy_not_found" }, 404);
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const scope = text(body.availabilityScope) ?? text(body.availability_scope);
  if (!scope || !POLICY_AVAILABILITY_SCOPES.includes(scope as never)) {
    return respond({ error: "invalid_availability_scope" }, 400);
  }
  const rawIds = Array.isArray(body.locationIds) ? body.locationIds : Array.isArray(body.location_ids) ? body.location_ids : [];
  const locationIds = [...new Set(rawIds.map((value) => String(value).trim()).filter(Boolean))];
  if (scope !== "location" && locationIds.length) {
    return respond({ error: "locations_require_location_scope" }, 400);
  }
  if (scope === "location" && locationIds.length === 0) {
    return respond({ error: "location_required" }, 400);
  }
  for (const locationId of locationIds) {
    const owned = await db.prepare("SELECT id FROM locations WHERE tenant_id=?1 AND id=?2").bind(tenant, locationId).first();
    if (!owned) return respond({ error: "invalid_location", locationId }, 400);
    if (!isPropertyAuthorized(auth.principal, locationId)) return respond({ error: "forbidden", locationId }, 403);
  }
  // Check if changing scope to/from tenant requires portfolio access
  const currentScope = String(policy.availability_scope);
  if ((currentScope === "tenant" || scope === "tenant") && currentScope !== scope) {
    if (auth.principal.authorizedProperties !== "all") {
      return respond({ error: "portfolio_scope_required", reason: "Changing tenant-wide availability requires portfolio access" }, 403);
    }
  }
  const currentRows = (await db
    .prepare("SELECT location_id FROM policy_availability_locations WHERE tenant_id=?1 AND policy_id=?2")
    .bind(tenant, policyId)
    .all()) as { results?: Array<{ location_id: string }> };
  const current = new Set((currentRows.results ?? []).map((row) => row.location_id));
  const desired = new Set(locationIds);
  // Availability rows for properties outside this principal's scope are
  // preserved untouched. Leaving location scope while such rows exist would
  // orphan them under a non-location scope, so that requires portfolio access.
  const preservedUnauthorized = [...current].filter(
    (id) => !desired.has(id) && !isPropertyAuthorized(auth.principal, id),
  );
  if (preservedUnauthorized.length > 0 && scope !== "location" && auth.principal.authorizedProperties !== "all") {
    return respond({ error: "portfolio_scope_required", reason: "Availability exists at properties outside your scope" }, 403);
  }
  // Removing availability that active assignments depend on is refused only
  // when the new scope is location: tenant/unknown scope needs no availability.
  // Preserved unauthorized rows still count as available coverage.
  const effectiveLocationIds = [...new Set([...locationIds, ...preservedUnauthorized])];
  const stranded = scope === "location"
    ? (await db
      .prepare(
        `SELECT a.id FROM policy_assignments a
         LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
         LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
         WHERE a.tenant_id=?1 AND a.policy_id=?2 AND a.is_global=0
           AND COALESCE(a.location_id,rt.location_id,r.location_id) NOT IN (SELECT value FROM json_each(?3))`,
      )
      .bind(tenant, policyId, JSON.stringify(effectiveLocationIds))
      .all()) as { results?: unknown[] }
    : { results: [] };
  if ((stranded.results ?? []).length) {
    return respond({ error: "policy_availability_in_use", assignmentIds: (stranded.results ?? []).map((row: any) => row.id) }, 409);
  }
  // Only delete locations the admin has access to
  const toDelete = [...current].filter((id) => !desired.has(id) && isPropertyAuthorized(auth.principal, id));
  const toInsert = [...desired].filter((id) => !current.has(id));
  const statements: D1PreparedStatement[] = [
    // Scope first: the insert guard requires a location-scoped definition,
    // and the scope guard verifies existing assignments against the current rows.
    db.prepare("UPDATE policies SET availability_scope=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
      .bind(scope, tenant, policyId),
  ];
  for (const locationId of toDelete) {
    statements.push(
      db.prepare("DELETE FROM policy_availability_locations WHERE tenant_id=?1 AND policy_id=?2 AND location_id=?3")
        .bind(tenant, policyId, locationId),
    );
  }
  for (const locationId of toInsert) {
    statements.push(
      db.prepare("INSERT INTO policy_availability_locations(tenant_id,policy_id,location_id,enabled) VALUES(?1,?2,?3,1)")
        .bind(tenant, policyId, locationId),
    );
  }
  try {
    await db.batch(statements);
  } catch (error) {
    const message = String(error);
    if (/policy_availability_in_use|policy_not_location_scoped|policy_assignments_require_availability/.test(message)) {
      return respond({ error: "policy_availability_conflict" }, 409);
    }
    throw error;
  }
  return getAdminPolicy(ctx, policyId, authorizeFn);
}

// ============================================================================
// Assignments
// ============================================================================

function assignmentInput(body: Record<string, unknown>): PolicyAssignmentInput {
  return {
    targetType: (text(body.targetType) ?? text(body.target_type) ?? "global") as PolicyTargetType,
    targetId: text(body.targetId) ?? text(body.target_id) ?? text(body.locationId) ?? text(body.location_id)
      ?? text(body.roomTypeId) ?? text(body.room_type_id) ?? text(body.rateId) ?? text(body.rate_id),
    enabled: body.enabled === undefined ? true : bool(body.enabled, true),
    memberOnly: bool(body.memberOnly ?? body.member_only, false),
    displayOrder: int(body.displayOrder ?? body.display_order, 0),
    overridePriority: int(body.overridePriority ?? body.override_priority, 0),
    bookingStartDate: text(body.bookingStartDate) ?? text(body.booking_start_date),
    bookingStartTime: text(body.bookingStartTime) ?? text(body.booking_start_time),
    bookingEndDate: text(body.bookingEndDate) ?? text(body.booking_end_date),
    bookingEndTime: text(body.bookingEndTime) ?? text(body.booking_end_time),
    stayStartDate: text(body.stayStartDate) ?? text(body.stay_start_date),
    stayStartTime: text(body.stayStartTime) ?? text(body.stay_start_time),
    stayEndDate: text(body.stayEndDate) ?? text(body.stay_end_date),
    stayEndTime: text(body.stayEndTime) ?? text(body.stay_end_time),
  };
}

async function priorityConflict(
  db: D1Database,
  tenant: string,
  input: PolicyAssignmentInput,
  policyId: string,
  excludeAssignmentId: string | null,
): Promise<{ id: string; policy_id: string } | null> {
  const target = targetColumns(input.targetType, input.targetId ?? null);
  return (await db
    .prepare(
      `SELECT id,policy_id FROM policy_assignments o
       WHERE o.tenant_id=?1 AND o.enabled=1 AND (?2=1 OR o.enabled=1)
         AND o.override_priority=?3 AND o.is_global=?4
         AND COALESCE(o.location_id,'')=COALESCE(?5,'')
         AND COALESCE(o.room_type_id,'')=COALESCE(?6,'')
         AND COALESCE(o.rate_id,'')=COALESCE(?7,'')
         AND o.policy_id<>?8 AND (?9 IS NULL OR o.id<>?9)
         AND (o.booking_start_date IS NULL OR ?10 IS NULL OR o.booking_start_date<=?10)
         AND (?11 IS NULL OR o.booking_end_date IS NULL OR ?11<=o.booking_end_date)
         AND (o.stay_start_date IS NULL OR ?12 IS NULL OR o.stay_start_date<=?12)
         AND (?13 IS NULL OR o.stay_end_date IS NULL OR ?13<=o.stay_end_date)
       LIMIT 1`,
    )
    .bind(
      tenant, input.enabled === false ? 0 : 1, input.overridePriority ?? 0, target.isGlobal,
      target.locationId, target.roomTypeId, target.rateId, policyId, excludeAssignmentId,
      input.bookingEndDate ?? null, input.bookingStartDate ?? null,
      input.stayEndDate ?? null, input.stayStartDate ?? null,
    )
    .first()) as { id: string; policy_id: string } | null;
}

async function validateAssignmentForPolicy(
  auth: Authorized,
  policy: Record<string, unknown>,
  input: PolicyAssignmentInput,
  excludeAssignmentId: string | null = null,
  checkPriority = true,
): Promise<Response | null> {
  const issues = validatePolicyAssignment(String(policy.type_id), input);
  if (issues.length) return respond({ error: "invalid_policy_assignment", issues }, 400);
  const target = await targetProperty(auth.db, auth.tenant, input.targetType, input.targetId ?? null);
  if (target instanceof Response) return target;
  const denied = authorizeTarget(auth.principal, input.targetType, target.locationId);
  if (denied) return denied;
  if (policy.availability_scope === "location") {
    if (input.targetType === "global") return respond({ error: "global_assignment_requires_tenant_availability" }, 409);
    const available = target.locationId
      ? await auth.db
        .prepare("SELECT 1 AS n FROM policy_availability_locations WHERE tenant_id=?1 AND policy_id=?2 AND location_id=?3 AND enabled=1")
        .bind(auth.tenant, policy.id, target.locationId)
        .first()
      : null;
    if (!available) return respond({ error: "policy_not_available_at_target_property" }, 409);
  }
  const conflict = checkPriority && input.enabled !== false
    ? await priorityConflict(auth.db, auth.tenant, input, String(policy.id), excludeAssignmentId)
    : null;
  if (conflict) return respond({ error: "ambiguous_policy_priority", conflictingAssignmentId: conflict.id, conflictingPolicyId: conflict.policy_id }, 409);
  return null;
}

async function assignmentRow(db: D1Database, tenant: string, policyId: string, assignmentId: string) {
  return (await db
    .prepare("SELECT * FROM policy_assignments WHERE tenant_id=?1 AND policy_id=?2 AND id=?3")
    .bind(tenant, policyId, assignmentId)
    .first()) as Record<string, unknown> | null;
}

export async function listPolicyAssignments(
  ctx: PoliciesAdminCtx,
  policyId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "viewer", authorizeFn);
  if (auth instanceof Response) return auth;
  const policy = await policyRow(auth.db, auth.tenant, policyId);
  if (!policy) return respond({ error: "policy_not_found" }, 404);
  const rows = await auth.db
    .prepare(
      `SELECT a.*, COALESCE(l.name, rt.name, r.name) AS target_name
       FROM policy_assignments a
       LEFT JOIN locations l ON l.tenant_id=a.tenant_id AND l.id=a.location_id
       LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
       LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
       WHERE a.tenant_id=?1 AND a.policy_id=?2
       ORDER BY a.override_priority DESC, a.display_order, a.id`,
    )
    .bind(auth.tenant, policyId)
    .all();
  const items = (rows.results ?? []).map((row) => ({
    ...camel(row as Record<string, unknown>),
    ...targetFromRow(row as Record<string, unknown>),
  }));
  return respond({ items, assignments: items });
}

export async function createPolicyAssignment(
  ctx: PoliciesAdminCtx,
  policyId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const policy = await policyRow(auth.db, auth.tenant, policyId);
  if (!policy) return respond({ error: "policy_not_found" }, 404);
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const input = assignmentInput(body);
  const invalid = await validateAssignmentForPolicy(auth, policy, input);
  if (invalid) return invalid;
  const target = targetColumns(input.targetType, input.targetId ?? null);
  const id = crypto.randomUUID();
  try {
    await auth.db
      .prepare(
        `INSERT INTO policy_assignments
          (id,tenant_id,policy_id,policy_type_id,location_id,room_type_id,rate_id,is_global,enabled,
           member_only,display_order,override_priority,booking_start_date,booking_start_time,
           booking_end_date,booking_end_time,stay_start_date,stay_start_time,stay_end_date,stay_end_time)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)`,
      )
      .bind(
        id, auth.tenant, policyId, policy.type_id, target.locationId, target.roomTypeId, target.rateId,
        target.isGlobal, input.enabled === false ? 0 : 1, input.memberOnly ? 1 : 0,
        input.displayOrder ?? 0, input.overridePriority ?? 0,
        input.bookingStartDate ?? null, input.bookingStartTime ?? null,
        input.bookingEndDate ?? null, input.bookingEndTime ?? null,
        input.stayStartDate ?? null, input.stayStartTime ?? null,
        input.stayEndDate ?? null, input.stayEndTime ?? null,
      )
      .run();
  } catch (error) {
    const message = String(error);
    if (/UNIQUE/.test(message)) return respond({ error: "policy_target_already_assigned" }, 409);
    if (/policy_not_available_at_target_property|invalid_policy_assignment_window|ambiguous_policy_priority/.test(message)) {
      return respond({ error: message.replace(/.*: */, "") }, 409);
    }
    throw error;
  }
  const row = await assignmentRow(auth.db, auth.tenant, policyId, id);
  return respond({ ...camel(row ?? {}), ...targetFromRow(row ?? {}) }, 201);
}

export async function updatePolicyAssignment(
  ctx: PoliciesAdminCtx,
  policyId: string,
  assignmentId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const policy = await policyRow(auth.db, auth.tenant, policyId);
  if (!policy) return respond({ error: "policy_not_found" }, 404);
  const existing = await assignmentRow(auth.db, auth.tenant, policyId, assignmentId);
  if (!existing) return respond({ error: "assignment_not_found" }, 404);
  // Authorize the existing assignment's target before allowing update.
  const previousTarget = targetFromRow(existing);
  const oldTarget = await targetProperty(auth.db, auth.tenant, previousTarget.targetType, previousTarget.targetId);
  if (oldTarget instanceof Response) return oldTarget;
  const denied = authorizeTarget(auth.principal, previousTarget.targetType, oldTarget.locationId);
  if (denied) return denied;
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const merged = assignmentInput({
    ...camel(existing),
    targetType: body.targetType ?? body.target_type ?? previousTarget.targetType,
    targetId: body.targetId ?? body.target_id ?? previousTarget.targetId,
    ...body,
  });
  const invalid = await validateAssignmentForPolicy(auth, policy, merged, assignmentId);
  if (invalid) return invalid;
  const target = targetColumns(merged.targetType, merged.targetId ?? null);
  try {
    await auth.db
      .prepare(
        `UPDATE policy_assignments SET
           location_id=?1,room_type_id=?2,rate_id=?3,is_global=?4,enabled=?5,member_only=?6,
           display_order=?7,override_priority=?8,booking_start_date=?9,booking_start_time=?10,
           booking_end_date=?11,booking_end_time=?12,stay_start_date=?13,stay_start_time=?14,
           stay_end_date=?15,stay_end_time=?16,updated_at=datetime('now')
         WHERE tenant_id=?17 AND policy_id=?18 AND id=?19`,
      )
      .bind(
        target.locationId, target.roomTypeId, target.rateId, target.isGlobal,
        merged.enabled === false ? 0 : 1, merged.memberOnly ? 1 : 0,
        merged.displayOrder ?? 0, merged.overridePriority ?? 0,
        merged.bookingStartDate ?? null, merged.bookingStartTime ?? null,
        merged.bookingEndDate ?? null, merged.bookingEndTime ?? null,
        merged.stayStartDate ?? null, merged.stayStartTime ?? null,
        merged.stayEndDate ?? null, merged.stayEndTime ?? null,
        auth.tenant, policyId, assignmentId,
      )
      .run();
  } catch (error) {
    const message = String(error);
    if (/UNIQUE/.test(message)) return respond({ error: "policy_target_already_assigned" }, 409);
    if (/policy_not_available_at_target_property|invalid_policy_assignment_window|ambiguous_policy_priority/.test(message)) {
      return respond({ error: message.replace(/.*: */, "") }, 409);
    }
    throw error;
  }
  const row = await assignmentRow(auth.db, auth.tenant, policyId, assignmentId);
  return respond({ ...camel(row ?? {}), ...targetFromRow(row ?? {}) });
}

export async function deletePolicyAssignment(
  ctx: PoliciesAdminCtx,
  policyId: string,
  assignmentId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const existing = await assignmentRow(auth.db, auth.tenant, policyId, assignmentId);
  if (!existing) return respond({ error: "assignment_not_found" }, 404);
  // Authorize the existing assignment's target before allowing deletion.
  const oldTarget = targetFromRow(existing);
  const target = await targetProperty(auth.db, auth.tenant, oldTarget.targetType, oldTarget.targetId);
  if (target instanceof Response) return target;
  const denied = authorizeTarget(auth.principal, oldTarget.targetType, target.locationId);
  if (denied) return denied;
  await auth.db
    .prepare("DELETE FROM policy_assignments WHERE tenant_id=?1 AND policy_id=?2 AND id=?3")
    .bind(auth.tenant, policyId, assignmentId)
    .run();
  return respond({ success: true, id: assignmentId });
}

// ============================================================================
// Contextual target assignments (Locations, Rooms, Rates)
// ============================================================================

const TARGET_TABLES: Record<string, PolicyTargetType> = {
  locations: "property",
  property: "property",
  rooms: "room_type",
  room_type: "room_type",
  "room-types": "room_type",
  rates: "rate",
  rate: "rate",
};

function targetTypeFromSegment(segment: string): PolicyTargetType | null {
  return TARGET_TABLES[segment] ?? null;
}

export async function getTargetPolicyAssignments(
  ctx: PoliciesAdminCtx,
  targetSegment: string,
  targetId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "viewer", authorizeFn);
  if (auth instanceof Response) return auth;
  const targetType = targetTypeFromSegment(targetSegment);
  if (!targetType) return respond({ error: "invalid_target_type" }, 400);
  const target = await targetProperty(auth.db, auth.tenant, targetType, targetId);
  if (target instanceof Response) return target;
  const denied = authorizeTarget(auth.principal, targetType, target.locationId);
  if (denied) return denied;
  const targetColumn = targetType === "property" ? "location_id" : targetType === "room_type" ? "room_type_id" : "rate_id";
  const selectAssignments = (where: string) => auth.db
    .prepare(
      `SELECT a.*, p.name AS policy_name, p.type_id, p.slug, p.short_description,
         p.availability_scope,
         COALESCE(l.name, rt.name, r.name) AS target_name
       FROM policy_assignments a
       JOIN policies p ON p.tenant_id=a.tenant_id AND p.id=a.policy_id
       LEFT JOIN locations l ON l.tenant_id=a.tenant_id AND l.id=a.location_id
       LEFT JOIN room_types rt ON rt.tenant_id=a.tenant_id AND rt.id=a.room_type_id
       LEFT JOIN rates r ON r.tenant_id=a.tenant_id AND r.id=a.rate_id
       WHERE ${where}
       ORDER BY a.override_priority DESC, a.display_order, a.id`,
    );
  // Direct assignments are editable at this target; global and property rows
  // are inherited context only.
  const [direct, inherited] = await Promise.all([
    selectAssignments(`a.tenant_id=?1 AND a.${targetColumn}=?2`).bind(auth.tenant, targetId).all(),
    selectAssignments(
      `a.tenant_id=?1 AND (a.is_global=1 OR (a.location_id IS NOT NULL AND a.location_id=?2))`,
    ).bind(auth.tenant, target.locationId).all(),
  ]);
  const mapRows = (rows: unknown[] | undefined) => (rows ?? []).map((row) => ({
    ...camel(row as Record<string, unknown>),
    ...targetFromRow(row as Record<string, unknown>),
  }));
  const items = mapRows(direct.results as unknown[] | undefined);
  const inheritedItems = mapRows(inherited.results as unknown[] | undefined)
    .filter((row) => !items.some((directRow) => (directRow as { policyId?: string }).policyId === (row as { policyId?: string }).policyId));
  return respond({
    targetType,
    targetId,
    locationId: target.locationId,
    items,
    assignments: items,
    inherited: inheritedItems,
  });
}

export async function replaceTargetPolicyAssignments(
  ctx: PoliciesAdminCtx,
  targetSegment: string,
  targetId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const targetType = targetTypeFromSegment(targetSegment);
  if (!targetType) return respond({ error: "invalid_target_type" }, 400);
  const target = await targetProperty(auth.db, auth.tenant, targetType, targetId);
  if (target instanceof Response) return target;
  const denied = authorizeTarget(auth.principal, targetType, target.locationId);
  if (denied) return denied;
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const rawItems = Array.isArray(body.items) ? body.items : Array.isArray(body.policies) ? body.policies : null;
  if (!rawItems) return respond({ error: "items_required" }, 400);
  const targetColumn = targetType === "property" ? "location_id" : targetType === "room_type" ? "room_type_id" : "rate_id";
  const existing = (await auth.db
    .prepare(`SELECT * FROM policy_assignments WHERE tenant_id=?1 AND ${targetColumn}=?2`)
    .bind(auth.tenant, targetId)
    .all()) as { results?: Array<Record<string, unknown>> };
  const existingByPolicy = new Map((existing.results ?? []).map((row) => [String(row.policy_id), row]));
  const seen = new Set<string>();
  const prepared: Array<{ policyId: string; input: PolicyAssignmentInput; policy: Record<string, unknown> }> = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") return respond({ error: "invalid_assignment" }, 400);
    const item = raw as Record<string, unknown>;
    const policyId = text(item.policyId) ?? text(item.policy_id);
    if (!policyId) return respond({ error: "policy_id_required" }, 400);
    if (seen.has(policyId)) return respond({ error: "duplicate_policy", policyId }, 400);
    seen.add(policyId);
    const policy = await policyRow(auth.db, auth.tenant, policyId);
    if (!policy) return respond({ error: "policy_not_found", policyId }, 404);
    // A partial editor save only changes what it sends; every other stored
    // assignment field is carried over for that policy.
    const previous = existingByPolicy.get(policyId);
    const input: PolicyAssignmentInput = {
      targetType,
      targetId,
      enabled: item.enabled === undefined ? (previous ? previous.enabled === 1 : true) : bool(item.enabled, true),
      memberOnly: item.memberOnly === undefined && item.member_only === undefined
        ? (previous ? previous.member_only === 1 : false)
        : bool(item.memberOnly ?? item.member_only, false),
      displayOrder: item.displayOrder === undefined && item.display_order === undefined
        ? (previous ? Number(previous.display_order) : prepared.length)
        : int(item.displayOrder ?? item.display_order, prepared.length),
      overridePriority: item.overridePriority === undefined && item.override_priority === undefined
        ? (previous ? Number(previous.override_priority) : 0)
        : int(item.overridePriority ?? item.override_priority, 0),
      bookingStartDate: text(item.bookingStartDate) ?? text(item.booking_start_date) ?? (previous?.booking_start_date as string | null) ?? null,
      bookingStartTime: text(item.bookingStartTime) ?? text(item.booking_start_time) ?? (previous?.booking_start_time as string | null) ?? null,
      bookingEndDate: text(item.bookingEndDate) ?? text(item.booking_end_date) ?? (previous?.booking_end_date as string | null) ?? null,
      bookingEndTime: text(item.bookingEndTime) ?? text(item.booking_end_time) ?? (previous?.booking_end_time as string | null) ?? null,
      stayStartDate: text(item.stayStartDate) ?? text(item.stay_start_date) ?? (previous?.stay_start_date as string | null) ?? null,
      stayStartTime: text(item.stayStartTime) ?? text(item.stay_start_time) ?? (previous?.stay_start_time as string | null) ?? null,
      stayEndDate: text(item.stayEndDate) ?? text(item.stay_end_date) ?? (previous?.stay_end_date as string | null) ?? null,
      stayEndTime: text(item.stayEndTime) ?? text(item.stay_end_time) ?? (previous?.stay_end_time as string | null) ?? null,
    };
    const invalid = await validateAssignmentForPolicy(auth, policy, input, null, false);
    if (invalid) return invalid;
    prepared.push({ policyId, input, policy });
  }
  // Priorities must stay unambiguous inside the replacement set as a whole.
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const a = prepared[i].input;
      const b = prepared[j].input;
      if (a.overridePriority === b.overridePriority && prepared[i].policyId !== prepared[j].policyId) {
        const overlap =
          (!a.bookingStartDate || !b.bookingEndDate || a.bookingStartDate <= b.bookingEndDate) &&
          (!b.bookingStartDate || !a.bookingEndDate || b.bookingStartDate <= a.bookingEndDate) &&
          (!a.stayStartDate || !b.stayEndDate || a.stayStartDate <= b.stayEndDate) &&
          (!b.stayStartDate || !a.stayEndDate || b.stayStartDate <= a.stayEndDate);
        if (overlap) {
          return respond({ error: "ambiguous_policy_priority", conflictingPolicyIds: [prepared[i].policyId, prepared[j].policyId] }, 409);
        }
      }
    }
  }
  const statements: D1PreparedStatement[] = [
    auth.db.prepare(`DELETE FROM policy_assignments WHERE tenant_id=?1 AND ${targetColumn}=?2`).bind(auth.tenant, targetId),
  ];
  for (const entry of prepared) {
    const target2 = targetColumns(targetType, targetId);
    statements.push(
      auth.db
        .prepare(
          `INSERT INTO policy_assignments
            (id,tenant_id,policy_id,policy_type_id,location_id,room_type_id,rate_id,is_global,enabled,
             member_only,display_order,override_priority,booking_start_date,booking_start_time,
             booking_end_date,booking_end_time,stay_start_date,stay_start_time,stay_end_date,stay_end_time)
           VALUES (?1,?2,?3,?4,?5,?6,?7,0,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)`,
        )
        .bind(
          (existingByPolicy.get(entry.policyId)?.id as string | undefined) ?? crypto.randomUUID(), auth.tenant, entry.policyId, entry.policy.type_id,
          target2.locationId, target2.roomTypeId, target2.rateId,
          entry.input.enabled === false ? 0 : 1, entry.input.memberOnly ? 1 : 0,
          entry.input.displayOrder ?? 0, entry.input.overridePriority ?? 0,
          entry.input.bookingStartDate ?? null, entry.input.bookingStartTime ?? null,
          entry.input.bookingEndDate ?? null, entry.input.bookingEndTime ?? null,
          entry.input.stayStartDate ?? null, entry.input.stayStartTime ?? null,
          entry.input.stayEndDate ?? null, entry.input.stayEndTime ?? null,
        ),
    );
  }
  try {
    await auth.db.batch(statements);
  } catch (error) {
    const message = String(error);
    if (/policy_not_available_at_target_property|invalid_policy_assignment_window|ambiguous_policy_priority|UNIQUE/.test(message)) {
      return respond({ error: message.replace(/.*: */, "") }, 409);
    }
    throw error;
  }
  return getTargetPolicyAssignments(ctx, targetSegment, targetId, authorizeFn);
}

// ============================================================================
// Rate geo targeting
// ============================================================================

async function rateRow(db: D1Database, tenant: string, rateId: string) {
  return (await db.prepare("SELECT id,name,location_id FROM rates WHERE tenant_id=?1 AND id=?2").bind(tenant, rateId).first()) as
    | { id: string; name: string; location_id: string | null }
    | null;
}

export async function getRateGeoTargeting(
  ctx: PoliciesAdminCtx,
  rateId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "viewer", authorizeFn);
  if (auth instanceof Response) return auth;
  const rate = await rateRow(auth.db, auth.tenant, rateId);
  if (!rate) return respond({ error: "rate_not_found" }, 404);
  const denied = authorizeTarget(auth.principal, "rate", rate.location_id);
  if (denied) return denied;
  const [rule, regions, enabled] = await Promise.all([
    auth.db.prepare("SELECT mode FROM ref_geo_rules WHERE tenant_id=?1 AND rate_id=?2").bind(auth.tenant, rateId).first(),
    auth.db
      .prepare(
        `SELECT rr.region_id, g.name FROM ref_geo_rule_regions rr
         JOIN sys_geo_regions g ON g.code=rr.region_id
         WHERE rr.tenant_id=?1 AND rr.rate_id=?2 ORDER BY g.sort_order, rr.region_id`,
      )
      .bind(auth.tenant, rateId)
      .all(),
    engineOptionState(auth.db, auth.tenant, "booking.rate_geo_targeting", rate.location_id),
  ]);
  const regionItems = (regions.results ?? []) as Array<{ region_id: string; name: string }>;
  return respond({
    rateId,
    rateName: rate.name,
    locationId: rate.location_id,
    enabled: enabled.value === true,
    enabledSource: enabled.source,
    mode: (rule as { mode?: string } | null)?.mode ?? "none",
    regionIds: regionItems.map((row) => row.region_id),
    regions: regionItems,
  });
}

export async function updateRateGeoTargeting(
  ctx: PoliciesAdminCtx,
  rateId: string,
  authorizeFn: PoliciesAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const auth = await authorize(ctx, "admin", authorizeFn);
  if (auth instanceof Response) return auth;
  const rate = await rateRow(auth.db, auth.tenant, rateId);
  if (!rate) return respond({ error: "rate_not_found" }, 404);
  const denied = authorizeTarget(auth.principal, "rate", rate.location_id);
  if (denied) return denied;
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  const mode = text(body.mode) ?? "none";
  const rawRegions = Array.isArray(body.regionIds) ? body.regionIds : Array.isArray(body.region_ids) ? body.region_ids : [];
  const regionIds = rawRegions.map((value) => String(value).trim()).filter(Boolean);
  const available = (await auth.db.prepare("SELECT code FROM sys_geo_regions").all()) as { results?: Array<{ code: string }> };
  const allowed = (available.results ?? []).map((row) => row.code);
  const issues = validateGeoRule({ mode, regionIds }, allowed);
  if (issues.length) return respond({ error: "invalid_geo_rule", issues }, 400);
  const statements: D1PreparedStatement[] = [
    auth.db.prepare("DELETE FROM ref_geo_rule_regions WHERE tenant_id=?1 AND rate_id=?2").bind(auth.tenant, rateId),
    auth.db
      .prepare(
        `INSERT INTO ref_geo_rules(tenant_id,rate_id,mode) VALUES(?1,?2,?3)
         ON CONFLICT(tenant_id,rate_id) DO UPDATE SET mode=excluded.mode,updated_at=datetime('now')`,
      )
      .bind(auth.tenant, rateId, mode),
  ];
  if (mode === "international_selected") {
    for (const regionId of regionIds) {
      statements.push(
        auth.db
          .prepare("INSERT INTO ref_geo_rule_regions(tenant_id,rate_id,region_id,mode) VALUES(?1,?2,?3,'international_selected')")
          .bind(auth.tenant, rateId, regionId),
      );
    }
  }
  try {
    await auth.db.batch(statements);
  } catch (error) {
    const message = String(error);
    if (/FOREIGN KEY|invalid_geo_region_mode/.test(message)) return respond({ error: "invalid_geo_rule" }, 409);
    throw error;
  }
  return getRateGeoTargeting(ctx, rateId, authorizeFn);
}
