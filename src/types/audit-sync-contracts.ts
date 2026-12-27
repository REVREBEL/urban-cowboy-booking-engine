/**
 * Contracts for Audit Log and Data Sync (COW-166).
 *
 * Enforces:
 *   • Read-only administrative audit ledger (`audit_logs`) with recursive
 *     secret and PII redaction on `metadata_json`.
 *   • Tenant- and property-scoped visibility for both audit history and
 *     Mews reference sync status (`mews_reference_sync`, `mews_mappings`).
 *   • Stale and failure visibility across synced references, mappings, and
 *     canonical D1 bindings.
 *   • Idempotent Mews reference synchronization strictly limited to stable
 *     reference types (`hotel`, `rate_group`, `product`, `room_category`,
 *     `age_category`) without altering Mews transactional authority for live
 *     availability, rates, pricing, restrictions, reservations, or payments.
 */
import { z } from "zod";
import { mewsReferenceTypeSchema, type MewsReferenceType } from "./d1-contracts.ts";

export const STABLE_MEWS_REFERENCE_TYPES = [
  "hotel",
  "rate_group",
  "product",
  "room_category",
  "age_category",
] as const satisfies readonly MewsReferenceType[];

/**
 * Operational / transactional Mews domains that are strictly prohibited from
 * being mirrored or mutated through Data Sync. Mews remains the transactional
 * authority for ARI, pricing, restrictions, reservations, and payments.
 */
export const FORBIDDEN_TRANSACTIONAL_TYPES = [
  "availability",
  "inventory",
  "pricing",
  "rate_price",
  "price",
  "restriction",
  "restrictions",
  "service_restriction",
  "reservation",
  "reservations",
  "payment",
  "payment_link",
  "voucher",
  "block",
  "availability_block",
  "ari",
] as const;

export const SYNC_AUDIT_ACTIONS = [
  "mews_reference_synced",
  "mews_reference_sync_failed",
  "cdn_images_synced",
  "cdn_images_sync_failed",
  "snapshot_refreshed",
  "snapshot_refresh_failed",
] as const;
export type SyncAuditAction = (typeof SYNC_AUDIT_ACTIONS)[number];

export const DEFAULT_STALE_SYNC_THRESHOLD_HOURS = 24;

export const SYNC_HEALTH_STATES = [
  "healthy",
  "stale",
  "unreconciled",
  "failed",
] as const;
export type SyncHealthState = (typeof SYNC_HEALTH_STATES)[number];

// ---------------------------------------------------------------------------
// Metadata Redaction (no raw secrets, credentials, tokens, or guest/user PII)
// ---------------------------------------------------------------------------

const REDACTED_MARKER = "[REDACTED]";

/**
 * Normalized key names (lowercase, non-alphanumeric collapsed to `_`) that must
 * never be exposed in audit log metadata.
 */
const SENSITIVE_KEY_EXACT = new Set([
  "password",
  "passwd",
  "pwd",
  "secret",
  "client_secret",
  "webhook_secret",
  "encryption_secret",
  "hmac_secret",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "raw_token",
  "token_hash",
  "client_token",
  "api_key",
  "apikey",
  "private_key",
  "encryption_key",
  "hmac_key",
  "mews_client",
  "client",
  "authorization",
  "cookie",
  "set_cookie",
  "cf_access_jwt_assertion",
  "jwt",
  "assertion",
  "signature",
  "ciphertext",
  "email_ciphertext",
  "email_nonce",
  "email_hmac",
  "nonce",
  "hmac",
  "card_number",
  "credit_card",
  "cvv",
  "cvc",
  "ssn",
  "tax_id",
  "payment_link",
  "account_number",
  // Identity & PII keys
  "email",
  "actor_email",
  "guest_email",
  "known_email",
  "fenced_email",
  "customer_email",
  "recipient_email",
  "target_email",
  "user_email",
  "sub",
  "actor_sub",
  "external_subject",
  "subject",
  "phone",
  "phone_number",
  "primary_phone",
  "guest_phone",
  "customer_phone",
  "first_name",
  "last_name",
  "guest_name",
  "customer_name",
  "recipient_name",
  "address",
  "street_address",
  "address_line_1",
  "address_line_2",
  "ip",
  "ip_address",
  "client_ip",
  "remote_ip",
  "user_agent",
  "anonymous_id",
  "session_id",
  "contact_id",
]);

const SENSITIVE_KEY_SUBSTRINGS = [
  "secret",
  "password",
  "passwd",
  "token",
  "apikey",
  "api_key",
  "private_key",
  "ciphertext",
  "nonce",
  "hmac",
  "jwt",
  "assertion",
  "cookie",
  "authorization",
  "credit_card",
  "card_number",
  "email",
  "phone",
  "external_subject",
  "actor_sub",
];

const JWT_VALUE_PATTERN = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/;
const AUTH_SCHEME_VALUE_PATTERN = /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/i;
const EMAIL_VALUE_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_VALUE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/;

function normalizeKeyName(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function isSensitiveMetadataKey(key: string): boolean {
  const normalized = normalizeKeyName(key);
  if (!normalized) return false;
  if (SENSITIVE_KEY_EXACT.has(normalized)) return true;
  return SENSITIVE_KEY_SUBSTRINGS.some((sub) => normalized.includes(sub));
}

function redactStringValue(value: string): { value: string; redacted: boolean } {
  if (
    JWT_VALUE_PATTERN.test(value) ||
    AUTH_SCHEME_VALUE_PATTERN.test(value) ||
    EMAIL_VALUE_PATTERN.test(value) ||
    PHONE_VALUE_PATTERN.test(value)
  ) {
    return { value: REDACTED_MARKER, redacted: true };
  }
  return { value, redacted: false };
}

export interface RedactedMetadataResult {
  metadata: Record<string, unknown>;
  redacted: boolean;
  redactedKeys: string[];
  valid: boolean;
}

export function redactAuditMetadata(
  rawInput: string | Record<string, unknown> | null | undefined,
): RedactedMetadataResult {
  if (rawInput === null || rawInput === undefined || rawInput === "") {
    return { metadata: {}, redacted: false, redactedKeys: [], valid: true };
  }

  let parsed: unknown = rawInput;
  if (typeof rawInput === "string") {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return {
        metadata: {},
        redacted: true,
        redactedKeys: ["<malformed_json>"],
        valid: false,
      };
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      metadata: {},
      redacted: true,
      redactedKeys: ["<non_object_metadata>"],
      valid: false,
    };
  }

  const redactedKeys: string[] = [];

  function walk(node: unknown, pathPrefix: string, depth: number): unknown {
    if (depth > 6) {
      redactedKeys.push(pathPrefix || "<max_depth>");
      return REDACTED_MARKER;
    }
    if (node === null || node === undefined) return node;
    if (typeof node === "string") {
      const checked = redactStringValue(node);
      if (checked.redacted && pathPrefix) {
        redactedKeys.push(pathPrefix);
      }
      return checked.value;
    }
    if (typeof node === "number" || typeof node === "boolean") {
      return node;
    }
    if (Array.isArray(node)) {
      return node.map((item, idx) => walk(item, `${pathPrefix}[${idx}]`, depth + 1));
    }
    if (typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const keyPath = pathPrefix ? `${pathPrefix}.${k}` : k;
        if (isSensitiveMetadataKey(k)) {
          redactedKeys.push(keyPath);
          out[k] = REDACTED_MARKER;
        } else {
          out[k] = walk(v, keyPath, depth + 1);
        }
      }
      return out;
    }
    return REDACTED_MARKER;
  }

  const sanitized = walk(parsed, "", 0) as Record<string, unknown>;
  const uniqueRedactedKeys = [...new Set(redactedKeys)];
  return {
    metadata: sanitized,
    redacted: uniqueRedactedKeys.length > 0,
    redactedKeys: uniqueRedactedKeys,
    valid: true,
  };
}

// ---------------------------------------------------------------------------
// Mews Reference Payload Sanitizer (strips commercial / ARI / secret fields)
// ---------------------------------------------------------------------------

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  "prices",
  "pricing",
  "gross_value",
  "net_value",
  "tax_values",
  "tax_rate_code",
  "breakdown",
  "amount",
  "base_amount",
  "availability",
  "available_count",
  "restrictions",
  "service_restrictions",
  "payment_gateway",
  "credit_card",
  "reservation_id",
  "customer_id",
  "client",
  "client_token",
  "access_token",
  "token",
  "secret",
]);

export function sanitizeMewsReferencePayload(
  rawPayload: string | Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!rawPayload) return {};
  let parsed: unknown = rawPayload;
  if (typeof rawPayload === "string") {
    try {
      parsed = JSON.parse(rawPayload);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }

  function scrub(obj: Record<string, unknown>, depth: number): Record<string, unknown> {
    if (depth > 4) return {};
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      const norm = normalizeKeyName(key);
      if (FORBIDDEN_PAYLOAD_KEYS.has(norm) || isSensitiveMetadataKey(key)) {
        continue;
      }
      if (value && typeof value === "object" && !Array.isArray(value)) {
        out[key] = scrub(value as Record<string, unknown>, depth + 1);
      } else if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value === null
      ) {
        out[key] = value;
      }
    }
    return out;
  }

  return scrub(parsed as Record<string, unknown>, 0);
}

// ---------------------------------------------------------------------------
// Request & Response Schemas
// ---------------------------------------------------------------------------

/** POST /api/admin/data-sync/mews-references request body. */
export const triggerMewsReferenceSyncSchema = z
  .object({
    locationId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .nullish()
      .transform((v) => (v && v !== "all" ? v : null)),
    referenceTypes: z
      .array(z.string().trim().min(1))
      .max(10)
      .optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .nullish()
      .transform((v) => v ?? null),
    reconcileMappings: z.boolean().default(true),
  })
  .strict();

export type TriggerMewsReferenceSyncInput = z.infer<typeof triggerMewsReferenceSyncSchema>;

export const auditLogEntryDtoSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  actor: z.string().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  targetLabel: z.string().nullable(),
  targetExists: z.boolean(),
  locationId: z.string().nullable(),
  locationName: z.string().nullable(),
  createdAt: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  metadataRedacted: z.boolean(),
  redactedKeys: z.array(z.string()),
  metadataValid: z.boolean(),
});
export type AuditLogEntryDto = z.infer<typeof auditLogEntryDtoSchema>;

export const auditLogPageResponseSchema = z.object({
  tenantId: z.string(),
  scope: z.enum(["portfolio", "locations"]),
  requestedLocationId: z.string().nullable(),
  readOnly: z.literal(true),
  caller: z.object({
    email: z.string(),
    directoryRole: z.enum(["viewer", "editor", "admin"]).nullable(),
    authorizedLocations: z.array(z.string()).nullable(),
  }),
  filters: z.object({
    actions: z.array(z.string()),
    targetTypes: z.array(z.string()),
  }),
  items: z.array(auditLogEntryDtoSchema),
  nextCursor: z.string().nullable(),
});
export type AuditLogPageResponse = z.infer<typeof auditLogPageResponseSchema>;

export const mewsReferenceSyncItemDtoSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  locationId: z.string().nullable(),
  locationName: z.string().nullable(),
  referenceType: mewsReferenceTypeSchema,
  referenceId: z.string(),
  referenceName: z.string().nullable(),
  sourceSystem: z.literal("mews"),
  status: z.enum(["active", "retired"]),
  healthState: z.enum(SYNC_HEALTH_STATES),
  isStale: z.boolean(),
  isReconciled: z.boolean(),
  staleReasons: z.array(z.string()),
  syncedAt: z.string(),
  reconciledAt: z.string().nullable(),
  sourceUpdatedAt: z.string().nullable(),
  ageHours: z.number().nullable(),
  linkedEntity: z
    .object({
      table: z.string(),
      id: z.string(),
      name: z.string().nullable(),
    })
    .nullable(),
  payload: z.record(z.string(), z.unknown()),
});
export type MewsReferenceSyncItemDto = z.infer<typeof mewsReferenceSyncItemDtoSchema>;

export const mewsMappingItemDtoSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  locationId: z.string(),
  locationName: z.string().nullable(),
  type: z.string(),
  mewsId: z.string(),
  mewsName: z.string(),
  internalId: z.string(),
  internalName: z.string(),
  mappingStatus: z.enum(["mapped", "stale"]),
  lastSyncedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type MewsMappingItemDto = z.infer<typeof mewsMappingItemDtoSchema>;

export const unsyncedCanonicalItemDtoSchema = z.object({
  table: z.enum(["locations", "room_types", "rates", "extras"]),
  entityId: z.string(),
  entityName: z.string(),
  locationId: z.string().nullable(),
  locationName: z.string().nullable(),
  referenceType: mewsReferenceTypeSchema,
  mewsReferenceId: z.string(),
  issue: z.enum(["missing_sync_row", "retired_in_source", "mapping_stale"]),
});
export type UnsyncedCanonicalItemDto = z.infer<typeof unsyncedCanonicalItemDtoSchema>;

export const dataSyncStatusResponseSchema = z.object({
  tenantId: z.string(),
  scope: z.enum(["portfolio", "locations"]),
  requestedLocationId: z.string().nullable(),
  transactionalAuthority: z.literal("mews"),
  caller: z.object({
    email: z.string(),
    canTriggerSync: z.boolean(),
    directoryRole: z.enum(["viewer", "editor", "admin"]).nullable(),
    authorizedLocations: z.array(z.string()).nullable(),
  }),
  summary: z.object({
    totalReferences: z.number().int().nonnegative(),
    healthyCount: z.number().int().nonnegative(),
    staleCount: z.number().int().nonnegative(),
    unreconciledCount: z.number().int().nonnegative(),
    failedCount: z.number().int().nonnegative(),
    staleMappingsCount: z.number().int().nonnegative(),
    unsyncedCanonicalCount: z.number().int().nonnegative(),
    staleThresholdHours: z.number().positive(),
    lastSyncedAt: z.string().nullable(),
    lastReconciledAt: z.string().nullable(),
    lastFailureAt: z.string().nullable(),
    lastFailureCode: z.string().nullable(),
  }),
  items: z.array(mewsReferenceSyncItemDtoSchema),
  mappings: z.array(mewsMappingItemDtoSchema),
  unsyncedCanonical: z.array(unsyncedCanonicalItemDtoSchema),
  recentSyncEvents: z.array(auditLogEntryDtoSchema),
});
export type DataSyncStatusResponse = z.infer<typeof dataSyncStatusResponseSchema>;
