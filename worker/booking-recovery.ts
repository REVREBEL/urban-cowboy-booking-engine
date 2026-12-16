/**
 * Messaging and Booking Recovery endpoints & services (COW-164).
 *
 * Implements:
 * - Encrypted guest contacts (AES-GCM ciphertext + 12-byte nonce, 32-byte HMAC-SHA256 lookup)
 * - Purpose-specific consent tracking & expiry enforcement (guest_consent_events)
 * - Recovery campaigns CRUD (recovery_campaigns)
 * - Booking cart lifecycle, rooms & extras with atomic CAS guards (booking_carts, booking_cart_rooms, booking_cart_extras)
 * - Hashed capability tokens (booking_recovery_tokens) & encrypted reservation links (booking_reservation_links)
 * - Idempotent email delivery queueing, consent re-verification, and safe bounded retries (guest_email_deliveries)
 * - Mews live revalidation on cart recovery and token redemption
 */
import type { Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  requestedProperty,
  type Principal,
} from "./auth.ts";
import {
  bookingCartPayloadSchema,
  guestConsentEventSchema,
  guestContactCaptureSchema,
  issueRecoveryTokenSchema,
  queueDeliveryPayloadSchema,
  recoveryCampaignPayloadSchema,
  redeemRecoveryTokenSchema,
  saveReservationLinkSchema,
  type ConsentPurpose,
} from "../src/types/recovery-contracts.ts";

export type RecoveryAuthorize = (
  request: Request,
  env: Env,
  role: "admin" | "viewer",
) => Promise<Principal | Response>;

export interface SimulatedEmailSendRequest {
  deliveryId: string;
  tenantId: string;
  contactId: string;
  campaignId: string;
  templateKey: string;
  purpose: string;
  recipientEmail: string;
  cartId: string | null;
  matchId: string | null;
  idempotencyKey: string;
}

export type EmailDispatchProvider = (
  req: SimulatedEmailSendRequest,
) => Promise<{ ok: boolean; providerMessageId?: string; error?: string }>;

export interface MewsRoomValidationInput {
  position: number;
  mewsRoomCategoryId: string;
  mewsRateId: string | null;
  adults: number;
  children: number;
  checkIn: string | null;
  checkOut: string | null;
  locationId: string;
}

export interface MewsRoomValidationResult {
  available: boolean;
  quotedAmountMinor?: number | null;
  currency?: string | null;
  reason?: string;
}

export type MewsCartValidator = (
  input: MewsRoomValidationInput,
) => Promise<MewsRoomValidationResult>;

export const MAX_DELIVERY_ATTEMPTS = 3;

const NO_STORE: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: NO_STORE });

const SECRET_KEYS = new Set([
  "email_ciphertext",
  "emailCiphertext",
  "email_nonce",
  "emailNonce",
  "email_hmac",
  "emailHmac",
  "token_hash",
  "tokenHash",
  "reservation_group_ciphertext",
  "reservationGroupCiphertext",
  "nonce",
  "known_email",
  "knownEmail",
  "mutation_version",
  "mutationVersion",
]);

/** Strips raw encrypted blobs, nonces, hashes, and secret fields from API responses. */
export function sanitizeRecoveryRecord<T extends Record<string, unknown>>(
  row: T | null | undefined,
): Record<string, unknown> | null {
  if (!row || typeof row !== "object") return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (SECRET_KEYS.has(k)) continue;
    if (v instanceof Uint8Array || v instanceof ArrayBuffer) continue;
    clean[k] = v;
  }
  if ("idempotency_key" in clean && "status" in clean) {
    clean.simulated = clean.status === "simulated";
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Cryptographic Helpers (Web Crypto API)
// ---------------------------------------------------------------------------

export class RecoveryConfigError extends Error {
  constructor(message = "Recovery secrets are misconfigured or missing") {
    super(message);
    this.name = "RecoveryConfigError";
  }
}

export function getRecoverySecrets(env: Env): {
  encryptionSecret: string;
  hmacSecret: string;
} {
  const enc = (env as any)?.RECOVERY_ENCRYPTION_SECRET;
  const hmac = (env as any)?.RECOVERY_HMAC_SECRET;
  if (
    typeof enc !== "string" ||
    typeof hmac !== "string" ||
    enc.trim().length < 16 ||
    hmac.trim().length < 16 ||
    enc.trim() === hmac.trim()
  ) {
    throw new RecoveryConfigError(
      "RECOVERY_ENCRYPTION_SECRET and RECOVERY_HMAC_SECRET must be explicitly configured as distinct strings of at least 16 characters",
    );
  }
  return {
    encryptionSecret: enc.trim(),
    hmacSecret: hmac.trim(),
  };
}

async function importAesKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", keyMaterial, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

export async function computeEmailHmac(
  email: string,
  secret: string,
): Promise<Uint8Array> {
  const normalized = email.trim().toLowerCase();
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(normalized),
  );
  return new Uint8Array(sig); // 32 bytes
}

export async function encryptSecretPayload(
  plaintext: string,
  secret: string,
): Promise<{ ciphertext: Uint8Array; nonce: Uint8Array }> {
  const key = await importAesKey(secret);
  const nonce = crypto.getRandomValues(new Uint8Array(12)); // 12 bytes
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    key,
    encoded,
  );
  return {
    ciphertext: new Uint8Array(encrypted), // length = plaintext + 16 (> 16 for non-empty plaintext)
    nonce,
  };
}

export async function decryptSecretPayload(
  ciphertext: Uint8Array | ArrayBuffer,
  nonce: Uint8Array | ArrayBuffer,
  secret: string,
): Promise<string> {
  const key = await importAesKey(secret);
  const iv = nonce instanceof Uint8Array ? nonce : new Uint8Array(nonce);
  const data =
    ciphertext instanceof Uint8Array ? ciphertext : new Uint8Array(ciphertext);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    data,
  );
  return new TextDecoder().decode(decrypted);
}

export async function hashRecoveryToken(rawToken: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(rawToken.trim()),
  );
  return new Uint8Array(digest); // 32 bytes
}

export async function generateRecoveryTokenPair(): Promise<{
  rawToken: string;
  tokenHash: Uint8Array;
}> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const rawToken = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const tokenHash = await hashRecoveryToken(rawToken);
  return { rawToken, tokenHash };
}

function futureIso(daysFromNow: number, baseMs = Date.now()): string {
  return new Date(baseMs + daysFromNow * 86_400_000).toISOString();
}

function isExpiredAt(expiresAt: string | null | undefined, nowIso: string): boolean {
  if (!expiresAt) return false;
  const expMs = Date.parse(expiresAt);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(expMs) || Number.isNaN(nowMs)) return true;
  return expMs <= nowMs;
}

// ---------------------------------------------------------------------------
// Purpose-Specific Consent Evaluation
// ---------------------------------------------------------------------------

export interface ConsentEvaluation {
  allowed: boolean;
  decision: "granted" | "withdrawn" | "denied" | "expired" | "unknown";
  reason: string;
  noticeVersion: string | null;
  occurredAt: string | null;
}

export async function evaluateContactConsent(
  db: D1Database,
  tenantId: string,
  contactId: string,
  purpose: ConsentPurpose,
  nowIso = new Date().toISOString(),
): Promise<ConsentEvaluation> {
  const contact = (await db
    .prepare(
      "SELECT id, expires_at FROM guest_contacts WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(tenantId, contactId)
    .first()) as { id: string; expires_at: string } | null;

  if (!contact) {
    return {
      allowed: false,
      decision: "unknown",
      reason: "contact_not_found",
      noticeVersion: null,
      occurredAt: null,
    };
  }

  if (isExpiredAt(contact.expires_at, nowIso)) {
    return {
      allowed: false,
      decision: "expired",
      reason: "contact_retention_expired",
      noticeVersion: null,
      occurredAt: null,
    };
  }

  const latestEvent = (await db
    .prepare(
      `SELECT id, decision, notice_version, occurred_at, expires_at
       FROM guest_consent_events
       WHERE tenant_id = ?1 AND contact_id = ?2 AND purpose = ?3
       ORDER BY julianday(occurred_at) DESC, occurred_at DESC, rowid DESC
       LIMIT 1`,
    )
    .bind(tenantId, contactId, purpose)
    .first()) as {
    id: string;
    decision: "granted" | "withdrawn" | "denied";
    notice_version: string;
    occurred_at: string;
    expires_at: string | null;
  } | null;

  if (!latestEvent) {
    return {
      allowed: false,
      decision: "unknown",
      reason: "no_consent_for_purpose",
      noticeVersion: null,
      occurredAt: null,
    };
  }

  if (latestEvent.decision !== "granted") {
    return {
      allowed: false,
      decision: latestEvent.decision,
      reason: `consent_${latestEvent.decision}`,
      noticeVersion: latestEvent.notice_version,
      occurredAt: latestEvent.occurred_at,
    };
  }

  if (latestEvent.expires_at && isExpiredAt(latestEvent.expires_at, nowIso)) {
    return {
      allowed: false,
      decision: "expired",
      reason: "consent_expired",
      noticeVersion: latestEvent.notice_version,
      occurredAt: latestEvent.occurred_at,
    };
  }

  return {
    allowed: true,
    decision: "granted",
    reason: "granted",
    noticeVersion: latestEvent.notice_version,
    occurredAt: latestEvent.occurred_at,
  };
}

// ---------------------------------------------------------------------------
// 1. Guest Contact Capture & Consent Events Endpoints
// ---------------------------------------------------------------------------

export async function captureGuestContactAndConsent(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = guestContactCaptureSchema.safeParse(rawBody);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;
  if (!isPropertyAuthorized(principal, input.locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  const nowIso = new Date().toISOString();
  const expiresAt = input.expiresAt ?? futureIso(90);
  if (Date.parse(expiresAt) <= Date.parse(nowIso)) {
    return json({ error: "invalid_expiry", message: "expiresAt must be in the future" }, 400);
  }

  let secrets: { encryptionSecret: string; hmacSecret: string };
  try {
    secrets = getRecoverySecrets(env);
  } catch (err) {
    return json(
      {
        error: "configuration_error",
        message: err instanceof Error ? err.message : "Recovery secrets unconfigured",
      },
      500,
    );
  }

  const emailHmac = await computeEmailHmac(input.email, secrets.hmacSecret);
  const { ciphertext, nonce } = await encryptSecretPayload(
    input.email.trim().toLowerCase(),
    secrets.encryptionSecret,
  );

  // Validate existing session BEFORE mutating guest_contacts or guest_sessions
  const existingSession = (await db
    .prepare(
      "SELECT id, location_id, contact_id FROM guest_sessions WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(principal.tenantId, input.sessionId)
    .first()) as {
    id: string;
    location_id: string | null;
    contact_id: string | null;
  } | null;

  if (existingSession) {
    if (existingSession.location_id === null) {
      if (principal.authorizedProperties !== "all") {
        return json(
          {
            error: "forbidden",
            message: "Portfolio authority required to adopt an unscoped session",
          },
          403,
        );
      }
    } else if (existingSession.location_id !== input.locationId) {
      if (!isPropertyAuthorized(principal, existingSession.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "session_location_mismatch" }, 400);
    }
  }

  // Check if contact with same (tenant_id, hmac_key_version, email_hmac) already exists
  const existingContact = (await db
    .prepare(
      "SELECT id FROM guest_contacts WHERE tenant_id = ?1 AND hmac_key_version = 'v1' AND email_hmac = ?2",
    )
    .bind(principal.tenantId, emailHmac)
    .first()) as { id: string } | null;

  if (input.contactId) {
    if (existingContact && existingContact.id !== input.contactId) {
      return json({ error: "contact_id_conflict" }, 409);
    }
    if (!existingContact) {
      const idTaken = await db
        .prepare("SELECT id FROM guest_contacts WHERE tenant_id = ?1 AND id = ?2")
        .bind(principal.tenantId, input.contactId)
        .first();
      if (idTaken) {
        return json({ error: "contact_id_conflict" }, 409);
      }
    }
  }

  if (existingContact && principal.authorizedProperties !== "all") {
    const contactSessions = await db
      .prepare(
        "SELECT id, location_id FROM guest_sessions WHERE tenant_id = ?1 AND contact_id = ?2",
      )
      .bind(principal.tenantId, existingContact.id)
      .all();
    const rows = (contactSessions.results ?? []) as Array<{
      id: string;
      location_id: string | null;
    }>;
    if (rows.length > 0) {
      const hasAuthorizedSession = rows.some(
        (s) => s.location_id !== null && isPropertyAuthorized(principal, s.location_id),
      );
      if (!hasAuthorizedSession) {
        return json({ error: "forbidden" }, 403);
      }
    }
  }

  const contactId = existingContact?.id ?? input.contactId ?? `gc_${crypto.randomUUID()}`;

  if (existingContact) {
    await db
      .prepare(
        `UPDATE guest_contacts SET
           email_ciphertext = ?3,
           email_nonce = ?4,
           encryption_key_version = 'v1',
           verified_at = COALESCE(?5, verified_at),
           expires_at = ?6,
           updated_at = ?7
         WHERE tenant_id = ?1 AND id = ?2`,
      )
      .bind(
        principal.tenantId,
        contactId,
        ciphertext,
        nonce,
        input.verifiedAt ?? null,
        expiresAt,
        nowIso,
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO guest_contacts (
           id, tenant_id, email_ciphertext, email_nonce, encryption_key_version,
           email_hmac, hmac_key_version, verified_at, created_at, updated_at, expires_at
         ) VALUES (?1, ?2, ?3, ?4, 'v1', ?5, 'v1', ?6, ?7, ?7, ?8)`,
      )
      .bind(
        contactId,
        principal.tenantId,
        ciphertext,
        nonce,
        emailHmac,
        input.verifiedAt ?? null,
        nowIso,
        expiresAt,
      )
      .run();
  }

  // Upsert guest_sessions without storing plaintext email
  if (existingSession) {
    await db
      .prepare(
        `UPDATE guest_sessions SET
           location_id = ?3,
           contact_id = ?4,
           updated_at = ?5
         WHERE tenant_id = ?1 AND id = ?2`,
      )
      .bind(principal.tenantId, input.sessionId, input.locationId, contactId, nowIso)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO guest_sessions (
           id, tenant_id, location_id, anonymous_id, contact_id, created_at, updated_at, expires_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)`,
      )
      .bind(
        input.sessionId,
        principal.tenantId,
        input.locationId,
        input.anonymousId,
        contactId,
        nowIso,
        expiresAt,
      )
      .run();
  }

  // Record email_captures provenance (redacted marker in legacy email column, contact_id for encrypted link)
  const captureId = `ec_${crypto.randomUUID()}`;
  await db
    .prepare(
      `INSERT INTO email_captures (
         id, tenant_id, session_id, contact_id, source, created_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(
      captureId,
      principal.tenantId,
      input.sessionId,
      contactId,
      input.source,
      nowIso,
    )
    .run();

  let consentEvent: Record<string, unknown> | null = null;
  if (input.consent) {
    const consentId = `gce_${crypto.randomUUID()}`;
    const occurredAt = input.consent.occurredAt ?? nowIso;
    await db
      .prepare(
        `INSERT INTO guest_consent_events (
           id, tenant_id, contact_id, session_id, purpose, decision,
           notice_version, source, occurred_at, expires_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(
        consentId,
        principal.tenantId,
        contactId,
        input.sessionId,
        input.consent.purpose,
        input.consent.decision,
        input.consent.noticeVersion,
        input.consent.source ?? input.source,
        occurredAt,
        input.consent.expiresAt ?? null,
      )
      .run();

    if (input.consent.decision !== "granted") {
      await cancelQueuedDeliveriesForPurpose(
        db,
        principal.tenantId,
        contactId,
        input.consent.purpose,
      );
    }

    consentEvent = {
      id: consentId,
      contactId,
      sessionId: input.sessionId,
      purpose: input.consent.purpose,
      decision: input.consent.decision,
      noticeVersion: input.consent.noticeVersion,
      occurredAt,
      expiresAt: input.consent.expiresAt ?? null,
    };
  }

  return json(
    {
      contact: {
        id: contactId,
        tenantId: principal.tenantId,
        sessionId: input.sessionId,
        locationId: input.locationId,
        hasEncryptedEmail: true,
        encryptionKeyVersion: "v1",
        hmacKeyVersion: "v1",
        verifiedAt: input.verifiedAt ?? null,
        expiresAt,
      },
      consent: consentEvent,
    },
    201,
  );
}

async function isContactCurrentlyLinkedToSession(
  db: D1Database,
  tenantId: string,
  sessionId: string | null | undefined,
  expectedLocationId: string | null | undefined,
  contactId: string,
): Promise<boolean> {
  if (!sessionId) return false;
  const sess = (await db
    .prepare(
      "SELECT id, location_id, contact_id FROM guest_sessions WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(tenantId, sessionId)
    .first()) as {
    id: string;
    location_id: string | null;
    contact_id: string | null;
  } | null;

  if (!sess) return false;
  if (expectedLocationId !== undefined && expectedLocationId !== null) {
    if (sess.location_id !== expectedLocationId) return false;
  }
  if (sess.contact_id !== null) {
    return sess.contact_id === contactId;
  }
  const latestCapture = (await db
    .prepare(
      `SELECT contact_id FROM email_captures
       WHERE tenant_id = ?1 AND session_id = ?2 AND contact_id IS NOT NULL
       ORDER BY julianday(created_at) DESC, created_at DESC, rowid DESC
       LIMIT 1`,
    )
    .bind(tenantId, sessionId)
    .first()) as { contact_id: string } | null;
  return Boolean(latestCapture && latestCapture.contact_id === contactId);
}

async function cancelQueuedDeliveriesForPurpose(
  db: D1Database,
  tenantId: string,
  contactId: string,
  purpose: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE guest_email_deliveries
       SET status = 'cancelled', updated_at = datetime('now')
       WHERE tenant_id = ?1
         AND contact_id = ?2
         AND status IN ('queued', 'failed')
         AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday('now'))
         AND campaign_id IN (
           SELECT id FROM recovery_campaigns WHERE tenant_id = ?1 AND purpose = ?3
         )`,
    )
    .bind(tenantId, contactId, purpose)
    .run();
}

export async function recordGuestConsentEvent(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = guestConsentEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const input = parsed.data;
  const contact = (await db
    .prepare("SELECT id FROM guest_contacts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, input.contactId)
    .first()) as { id: string } | null;

  if (!contact) {
    return json({ error: "contact_not_found" }, 404);
  }

  if (!input.sessionId) {
    if (principal.authorizedProperties !== "all") {
      return json(
        {
          error: "forbidden",
          message: "Portfolio authority required for unscoped consent operations",
        },
        403,
      );
    }
  } else {
    const sess = (await db
      .prepare(
        "SELECT id, location_id, contact_id FROM guest_sessions WHERE tenant_id = ?1 AND id = ?2",
      )
      .bind(principal.tenantId, input.sessionId)
      .first()) as {
      id: string;
      location_id: string | null;
      contact_id: string | null;
    } | null;
    if (!sess) {
      return json({ error: "session_not_found" }, 404);
    }
    if (!sess.location_id) {
      if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
    } else if (!isPropertyAuthorized(principal, sess.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
    const linked = await isContactCurrentlyLinkedToSession(
      db,
      principal.tenantId,
      input.sessionId,
      sess.location_id,
      input.contactId,
    );
    if (!linked) {
      return json({ error: "contact_not_associated_with_session" }, 403);
    }
  }

  const eventId = input.id ?? `gce_${crypto.randomUUID()}`;
  const occurredAt = input.occurredAt ?? new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO guest_consent_events (
         id, tenant_id, contact_id, session_id, purpose, decision,
         notice_version, source, occurred_at, expires_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
    .bind(
      eventId,
      principal.tenantId,
      input.contactId,
      input.sessionId ?? null,
      input.purpose,
      input.decision,
      input.noticeVersion,
      input.source,
      occurredAt,
      input.expiresAt ?? null,
    )
    .run();

  if (input.decision !== "granted") {
    await cancelQueuedDeliveriesForPurpose(
      db,
      principal.tenantId,
      input.contactId,
      input.purpose,
    );
  }

  const evaluation = await evaluateContactConsent(
    db,
    principal.tenantId,
    input.contactId,
    input.purpose,
  );

  return json(
    {
      consentEvent: {
        id: eventId,
        tenantId: principal.tenantId,
        contactId: input.contactId,
        sessionId: input.sessionId ?? null,
        purpose: input.purpose,
        decision: input.decision,
        noticeVersion: input.noticeVersion,
        source: input.source,
        occurredAt,
        expiresAt: input.expiresAt ?? null,
      },
      effectiveConsent: evaluation,
    },
    201,
  );
}

// ---------------------------------------------------------------------------
// 2. Recovery Campaigns CRUD (recovery_campaigns)
// ---------------------------------------------------------------------------

function normalizeCampaignInput(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  return {
    id: raw.id,
    templateKey: raw.templateKey ?? raw.template_key,
    purpose: raw.purpose ?? "booking_recovery",
    status: raw.status ?? "draft",
  };
}

export async function listRecoveryCampaigns(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const result = await db
    .prepare(
      "SELECT * FROM recovery_campaigns WHERE tenant_id = ?1 ORDER BY created_at DESC, id",
    )
    .bind(principal.tenantId)
    .all();

  return json({ campaigns: result.results ?? [] });
}

export async function getRecoveryCampaign(
  request: Request,
  env: Env,
  campaignId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const campaign = await db
    .prepare("SELECT * FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, campaignId)
    .first();

  if (!campaign) return json({ error: "campaign_not_found" }, 404);
  return json({ campaign });
}

export async function saveRecoveryCampaign(
  request: Request,
  env: Env,
  campaignId?: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (principal.authorizedProperties !== "all") {
    return json(
      {
        error: "forbidden",
        message: "Portfolio authorization required to modify tenant-wide recovery campaigns",
      },
      403,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = recoveryCampaignPayloadSchema.safeParse(
    normalizeCampaignInput(rawBody),
  );
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const nowIso = new Date().toISOString();

  if (!campaignId) {
    const targetId = value.id || `rc_${crypto.randomUUID()}`;
    const existing = await db
      .prepare("SELECT id FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, targetId)
      .first();
    if (existing) {
      return json({ error: "conflict", message: "Campaign already exists" }, 409);
    }

    await db
      .prepare(
        `INSERT INTO recovery_campaigns (
           updated_at, id, tenant_id, template_key, purpose, status, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?1)`,
      )
      .bind(
        nowIso,
        targetId,
        principal.tenantId,
        value.templateKey,
        value.purpose,
        value.status,
      )
      .run();

    const saved = await db
      .prepare("SELECT * FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, targetId)
      .first();

    return json({ campaign: saved }, 201);
  }

  const existing = await db
    .prepare("SELECT id FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, campaignId)
    .first();
  if (!existing) {
    return json({ error: "campaign_not_found" }, 404);
  }

  await db
    .prepare(
      `UPDATE recovery_campaigns SET
         template_key = ?3,
         purpose = ?4,
         status = ?5,
         updated_at = ?6
       WHERE tenant_id = ?1 AND id = ?2`,
    )
    .bind(
      principal.tenantId,
      campaignId,
      value.templateKey,
      value.purpose,
      value.status,
      nowIso,
    )
    .run();

  if (value.status === "archived" || value.status === "paused") {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'cancelled', updated_at = datetime('now')
         WHERE tenant_id = ?1
           AND campaign_id = ?2
           AND status IN ('queued', 'failed')
           AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday('now'))`,
      )
      .bind(principal.tenantId, campaignId)
      .run();
  }

  const saved = await db
    .prepare("SELECT * FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, campaignId)
    .first();

  return json({ campaign: saved }, 200);
}

export async function deleteRecoveryCampaign(
  request: Request,
  env: Env,
  campaignId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  const existing = await db
    .prepare("SELECT id FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, campaignId)
    .first();
  if (!existing) return json({ error: "campaign_not_found" }, 404);

  const hasDeliveries = await db
    .prepare(
      "SELECT 1 FROM guest_email_deliveries WHERE tenant_id = ?1 AND campaign_id = ?2 LIMIT 1",
    )
    .bind(principal.tenantId, campaignId)
    .first();

  if (hasDeliveries) {
    await db
      .prepare(
        "UPDATE recovery_campaigns SET status = 'archived', updated_at = datetime('now') WHERE tenant_id = ?1 AND id = ?2",
      )
      .bind(principal.tenantId, campaignId)
      .run();
    return json({ success: true, id: campaignId, status: "archived" });
  }

  await db
    .prepare("DELETE FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, campaignId)
    .run();

  return json({ success: true, id: campaignId });
}

// ---------------------------------------------------------------------------
// 3. Booking Carts Lifecycle, Rooms, Extras, Tokens & Reservation Links
// ---------------------------------------------------------------------------

function normalizeCartInput(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  return {
    id: raw.id,
    locationId: raw.locationId ?? raw.location_id,
    sessionId: raw.sessionId ?? raw.session_id,
    status: raw.status ?? "open",
    lastStep: raw.lastStep ?? raw.last_step ?? null,
    checkIn: raw.checkIn ?? raw.check_in ?? null,
    checkOut: raw.checkOut ?? raw.check_out ?? null,
    adults: raw.adults !== undefined && raw.adults !== null ? Number(raw.adults) : null,
    children:
      raw.children !== undefined && raw.children !== null ? Number(raw.children) : null,
    locale: raw.locale ?? null,
    utmSource: raw.utmSource ?? raw.utm_source ?? null,
    utmMedium: raw.utmMedium ?? raw.utm_medium ?? null,
    utmCampaign: raw.utmCampaign ?? raw.utm_campaign ?? null,
    utmTerm: raw.utmTerm ?? raw.utm_term ?? null,
    utmContent: raw.utmContent ?? raw.utm_content ?? null,
    gclid: raw.gclid ?? null,
    fbclid: raw.fbclid ?? null,
    lastSeenAt: raw.lastSeenAt ?? raw.last_seen_at,
    expiresAt: raw.expiresAt ?? raw.expires_at,
    rooms: Array.isArray(raw.rooms)
      ? raw.rooms.map((r: any, idx: number) => ({
          position: r.position !== undefined ? Number(r.position) : idx + 1,
          mewsRoomCategoryId: r.mewsRoomCategoryId ?? r.mews_room_category_id,
          mewsRateId: r.mewsRateId ?? r.mews_rate_id ?? null,
          adults: r.adults !== undefined ? Number(r.adults) : 2,
          children: r.children !== undefined ? Number(r.children) : 0,
        }))
      : undefined,
    extras: Array.isArray(raw.extras)
      ? raw.extras.map((e: any) => ({
          mewsProductId: e.mewsProductId ?? e.mews_product_id,
          quantity: Number(e.quantity ?? 1),
        }))
      : undefined,
  };
}

export async function listBookingCarts(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const reqLoc = requestedProperty(request);
  if (reqLoc instanceof Response) return reqLoc;
  const url = new URL(request.url);
  const locationId =
    reqLoc && reqLoc !== "all"
      ? reqLoc
      : url.searchParams.get("locationId") || url.searchParams.get("location_id");

  if (locationId && !isPropertyAuthorized(principal, locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  let scopeClause = "";
  const params: unknown[] = [principal.tenantId];

  if (locationId) {
    scopeClause = " AND c.location_id = ?2";
    params.push(locationId);
  } else if (principal.authorizedProperties !== "all") {
    if (principal.authorizedProperties.length === 0) {
      return json({ carts: [] });
    }
    const placeholders = principal.authorizedProperties
      .map((_, i) => `?${i + 2}`)
      .join(", ");
    scopeClause = ` AND c.location_id IN (${placeholders})`;
    params.push(...principal.authorizedProperties);
  }

  const cartsRes = await db
    .prepare(
      `SELECT
         c.*,
         gs.contact_id,
         CASE WHEN gs.contact_id IS NOT NULL THEN 1 ELSE 0 END AS has_encrypted_contact,
         CASE WHEN brl.cart_id IS NOT NULL THEN 1 ELSE 0 END AS has_reservation_link
       FROM booking_carts c
       LEFT JOIN guest_sessions gs
         ON gs.tenant_id = c.tenant_id AND gs.location_id = c.location_id AND gs.id = c.session_id
       LEFT JOIN booking_reservation_links brl
         ON brl.tenant_id = c.tenant_id AND brl.cart_id = c.id
       WHERE c.tenant_id = ?1${scopeClause}
       ORDER BY c.created_at DESC, c.id`,
    )
    .bind(...params)
    .all();

  const carts = (cartsRes.results ?? []) as any[];
  if (carts.length === 0) {
    return json({ carts: [] });
  }

  const roomsRes = await db
    .prepare(
      `SELECT r.*
       FROM booking_cart_rooms r
       JOIN booking_carts c ON c.tenant_id = r.tenant_id AND c.id = r.cart_id
       WHERE r.tenant_id = ?1${scopeClause}
       ORDER BY r.cart_id, r.position`,
    )
    .bind(...params)
    .all();

  const extrasRes = await db
    .prepare(
      `SELECT x.*
       FROM booking_cart_extras x
       JOIN booking_carts c ON c.tenant_id = x.tenant_id AND c.id = x.cart_id
       WHERE x.tenant_id = ?1${scopeClause}
       ORDER BY x.cart_id, x.mews_product_id`,
    )
    .bind(...params)
    .all();

  const roomsByCart = new Map<string, any[]>();
  for (const row of (roomsRes.results ?? []) as any[]) {
    const list = roomsByCart.get(row.cart_id) || [];
    list.push(row);
    roomsByCart.set(row.cart_id, list);
  }

  const extrasByCart = new Map<string, any[]>();
  for (const row of (extrasRes.results ?? []) as any[]) {
    const list = extrasByCart.get(row.cart_id) || [];
    list.push(row);
    extrasByCart.set(row.cart_id, list);
  }

  const enriched = carts.map((c) => ({
    ...sanitizeRecoveryRecord(c),
    hasEncryptedContact: Boolean(c.has_encrypted_contact),
    hasReservationLink: Boolean(c.has_reservation_link),
    rooms: roomsByCart.get(c.id) || [],
    extras: extrasByCart.get(c.id) || [],
  }));

  return json({ carts: enriched });
}

export async function getBookingCart(
  request: Request,
  env: Env,
  cartId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const cart = (await db
    .prepare(
      `SELECT
         c.*,
         gs.contact_id,
         CASE WHEN gs.contact_id IS NOT NULL THEN 1 ELSE 0 END AS has_encrypted_contact
       FROM booking_carts c
       LEFT JOIN guest_sessions gs
         ON gs.tenant_id = c.tenant_id AND gs.location_id = c.location_id AND gs.id = c.session_id
       WHERE c.tenant_id = ?1 AND c.id = ?2`,
    )
    .bind(principal.tenantId, cartId)
    .first()) as any;

  if (!cart) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, cart.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  const [roomsRes, extrasRes, tokensRes, linkRow] = await Promise.all([
    db
      .prepare(
        "SELECT * FROM booking_cart_rooms WHERE tenant_id = ?1 AND cart_id = ?2 ORDER BY position",
      )
      .bind(principal.tenantId, cartId)
      .all(),
    db
      .prepare(
        "SELECT * FROM booking_cart_extras WHERE tenant_id = ?1 AND cart_id = ?2 ORDER BY mews_product_id",
      )
      .bind(principal.tenantId, cartId)
      .all(),
    db
      .prepare(
        "SELECT id, tenant_id, cart_id, created_at, expires_at, used_at, revoked_at FROM booking_recovery_tokens WHERE tenant_id = ?1 AND cart_id = ?2 ORDER BY created_at DESC",
      )
      .bind(principal.tenantId, cartId)
      .all(),
    db
      .prepare(
        "SELECT tenant_id, cart_id, key_version, created_at, expires_at, updated_at FROM booking_reservation_links WHERE tenant_id = ?1 AND cart_id = ?2",
      )
      .bind(principal.tenantId, cartId)
      .first(),
  ]);

  return json({
    cart: {
      ...sanitizeRecoveryRecord(cart),
      hasEncryptedContact: Boolean(cart.has_encrypted_contact),
      hasReservationLink: Boolean(linkRow),
      reservationLinkMeta: linkRow ? sanitizeRecoveryRecord(linkRow as any) : null,
      rooms: roomsRes.results ?? [],
      extras: extrasRes.results ?? [],
      tokens: (tokensRes.results ?? []).map((t: any) => sanitizeRecoveryRecord(t)),
    },
  });
}

export async function saveBookingCart(
  request: Request,
  env: Env,
  cartId?: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const normalized = normalizeCartInput(rawBody);
  const parsed = bookingCartPayloadSchema.safeParse(normalized);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const nowIso = new Date().toISOString();
  const mutationVersion = crypto.randomUUID();

  if (!cartId) {
    // POST (insert-only)
    const targetId = value.id || `cart_${crypto.randomUUID()}`;
    if (!isPropertyAuthorized(principal, value.locationId)) {
      return json({ error: "forbidden" }, 403);
    }

    const existing = (await db
      .prepare("SELECT location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, targetId)
      .first()) as { location_id: string } | null;

    if (existing) {
      if (!isPropertyAuthorized(principal, existing.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
      return json({ error: "conflict", message: "A cart with this ID already exists" }, 409);
    }

    const expiresAt = value.expiresAt ?? futureIso(14);
    if (Date.parse(expiresAt) <= Date.parse(nowIso)) {
      return json({ error: "invalid_expiry", message: "expiresAt must be after createdAt" }, 400);
    }

    // Ensure session exists for (tenant_id, location_id, session_id)
    const sess = (await db
      .prepare("SELECT location_id FROM guest_sessions WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, value.sessionId)
      .first()) as { location_id: string | null } | null;

    if (!sess) {
      await db
        .prepare(
          `INSERT INTO guest_sessions (
             id, tenant_id, location_id, anonymous_id, created_at, updated_at, expires_at
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)`,
        )
        .bind(
          value.sessionId,
          principal.tenantId,
          value.locationId,
          `anon_${value.sessionId}`,
          nowIso,
          expiresAt,
        )
        .run();
    } else if (sess.location_id !== value.locationId) {
      return json({ error: "session_location_mismatch" }, 400);
    }

    const insertCartStmt = db
      .prepare(
        `INSERT INTO booking_carts (
           updated_at, id, tenant_id, location_id, session_id, status, last_step,
           check_in, check_out, adults, children, locale,
           utm_source, utm_medium, utm_campaign, utm_term, utm_content,
           gclid, fbclid, created_at, last_seen_at, expires_at, mutation_version
         ) VALUES (
           ?1, ?2, ?3, ?4, ?5, ?6, ?7,
           ?8, ?9, ?10, ?11, ?12,
           ?13, ?14, ?15, ?16, ?17,
           ?18, ?19, ?20, ?21, ?22, ?23
         )`,
      )
      .bind(
        nowIso,
        targetId,
        principal.tenantId,
        value.locationId,
        value.sessionId,
        value.status,
        value.lastStep ?? null,
        value.checkIn ?? null,
        value.checkOut ?? null,
        value.adults ?? null,
        value.children ?? null,
        value.locale ?? null,
        value.utmSource ?? null,
        value.utmMedium ?? null,
        value.utmCampaign ?? null,
        value.utmTerm ?? null,
        value.utmContent ?? null,
        value.gclid ?? null,
        value.fbclid ?? null,
        nowIso,
        value.lastSeenAt ?? nowIso,
        expiresAt,
        mutationVersion,
      );

    const childStmts: D1PreparedStatement[] = [];
    for (const room of value.rooms ?? []) {
      childStmts.push(
        db
          .prepare(
            `INSERT INTO booking_cart_rooms (
               updated_at, tenant_id, cart_id, position, mews_room_category_id, mews_rate_id, adults, children
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
          )
          .bind(
            nowIso,
            principal.tenantId,
            targetId,
            room.position,
            room.mewsRoomCategoryId,
            room.mewsRateId ?? null,
            room.adults,
            room.children,
          ),
      );
    }
    for (const extra of value.extras ?? []) {
      childStmts.push(
        db
          .prepare(
            `INSERT INTO booking_cart_extras (
               updated_at, tenant_id, cart_id, mews_product_id, quantity
             ) VALUES (?1, ?2, ?3, ?4, ?5)`,
          )
          .bind(nowIso, principal.tenantId, targetId, extra.mewsProductId, extra.quantity),
      );
    }

    if (
      value.status === "abandoned" ||
      value.status === "recovered" ||
      value.status === "expired"
    ) {
      const legacyStatus = value.status === "abandoned" ? "open" : value.status;
      childStmts.push(
        db
          .prepare(
            `INSERT INTO cart_abandonments (id, session_id, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
          )
          .bind(targetId, value.sessionId, legacyStatus, nowIso),
      );
    }

    await db.batch([insertCartStmt, ...childStmts]);
    return getBookingCart(request, env, targetId, () => Promise.resolve(principal)).then(
      async (res) => json(await res.json(), 201),
    );
  }

  // PUT / PATCH (update): atomic old-scope and CAS guard
  const existing = (await db
    .prepare(
      "SELECT location_id, session_id, created_at, expires_at, mutation_version FROM booking_carts WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(principal.tenantId, cartId)
    .first()) as {
    location_id: string;
    session_id: string;
    created_at: string;
    expires_at: string;
    mutation_version: string;
  } | null;

  if (!existing) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, existing.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  const finalLocationId = value.locationId || existing.location_id;
  if (!isPropertyAuthorized(principal, finalLocationId)) {
    return json({ error: "forbidden" }, 403);
  }

  const finalSessionId = value.sessionId || existing.session_id;
  const expiresAt = value.expiresAt ?? existing.expires_at;
  if (Date.parse(expiresAt) <= Date.parse(existing.created_at)) {
    return json({ error: "invalid_expiry", message: "expiresAt must be after createdAt" }, 400);
  }

  if (finalSessionId !== existing.session_id || finalLocationId !== existing.location_id) {
    const sess = (await db
      .prepare("SELECT location_id FROM guest_sessions WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, finalSessionId)
      .first()) as { location_id: string | null } | null;
    if (!sess) {
      await db
        .prepare(
          `INSERT INTO guest_sessions (
             id, tenant_id, location_id, anonymous_id, created_at, updated_at, expires_at
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)`,
        )
        .bind(
          finalSessionId,
          principal.tenantId,
          finalLocationId,
          `anon_${finalSessionId}`,
          nowIso,
          expiresAt,
        )
        .run();
    } else if (sess.location_id !== finalLocationId) {
      return json({ error: "session_location_mismatch" }, 400);
    }
  }

  const updateCartStmt = db
    .prepare(
      `UPDATE booking_carts SET
         location_id = ?3,
         session_id = ?4,
         status = ?5,
         last_step = ?6,
         check_in = ?7,
         check_out = ?8,
         adults = ?9,
         children = ?10,
         locale = ?11,
         utm_source = ?12,
         utm_medium = ?13,
         utm_campaign = ?14,
         utm_term = ?15,
         utm_content = ?16,
         gclid = ?17,
         fbclid = ?18,
         last_seen_at = ?19,
         expires_at = ?20,
         updated_at = ?21,
         mutation_version = ?22
       WHERE tenant_id = ?1 AND id = ?2 AND location_id = ?23 AND mutation_version = ?24`,
    )
    .bind(
      principal.tenantId,
      cartId,
      finalLocationId,
      value.sessionId || existing.session_id,
      value.status,
      value.lastStep ?? null,
      value.checkIn ?? null,
      value.checkOut ?? null,
      value.adults ?? null,
      value.children ?? null,
      value.locale ?? null,
      value.utmSource ?? null,
      value.utmMedium ?? null,
      value.utmCampaign ?? null,
      value.utmTerm ?? null,
      value.utmContent ?? null,
      value.gclid ?? null,
      value.fbclid ?? null,
      value.lastSeenAt ?? nowIso,
      expiresAt,
      nowIso,
      mutationVersion,
      existing.location_id,
      existing.mutation_version,
    );

  const batchStmts: D1PreparedStatement[] = [updateCartStmt];

  if (value.rooms !== undefined) {
    batchStmts.push(
      db
        .prepare(
          `DELETE FROM booking_cart_rooms
           WHERE tenant_id = ?1 AND cart_id = ?2
             AND EXISTS (
               SELECT 1 FROM booking_carts c
               WHERE c.tenant_id = ?1 AND c.id = ?2 AND c.location_id = ?3 AND c.mutation_version = ?4
             )`,
        )
        .bind(principal.tenantId, cartId, finalLocationId, mutationVersion),
    );
    for (const room of value.rooms) {
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO booking_cart_rooms (
               updated_at, tenant_id, cart_id, position, mews_room_category_id, mews_rate_id, adults, children
             )
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
             WHERE EXISTS (
               SELECT 1 FROM booking_carts c
               WHERE c.tenant_id = ?2 AND c.id = ?3 AND c.location_id = ?9 AND c.mutation_version = ?10
             )`,
          )
          .bind(
            nowIso,
            principal.tenantId,
            cartId,
            room.position,
            room.mewsRoomCategoryId,
            room.mewsRateId ?? null,
            room.adults,
            room.children,
            finalLocationId,
            mutationVersion,
          ),
      );
    }
  }

  if (value.extras !== undefined) {
    batchStmts.push(
      db
        .prepare(
          `DELETE FROM booking_cart_extras
           WHERE tenant_id = ?1 AND cart_id = ?2
             AND EXISTS (
               SELECT 1 FROM booking_carts c
               WHERE c.tenant_id = ?1 AND c.id = ?2 AND c.location_id = ?3 AND c.mutation_version = ?4
             )`,
        )
        .bind(principal.tenantId, cartId, finalLocationId, mutationVersion),
    );
    for (const extra of value.extras) {
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO booking_cart_extras (
               updated_at, tenant_id, cart_id, mews_product_id, quantity
             )
             SELECT ?1, ?2, ?3, ?4, ?5
             WHERE EXISTS (
               SELECT 1 FROM booking_carts c
               WHERE c.tenant_id = ?2 AND c.id = ?3 AND c.location_id = ?6 AND c.mutation_version = ?7
             )`,
          )
          .bind(
            nowIso,
            principal.tenantId,
            cartId,
            extra.mewsProductId,
            extra.quantity,
            finalLocationId,
            mutationVersion,
          ),
      );
    }
  }

  if (
    value.status === "abandoned" ||
    value.status === "recovered" ||
    value.status === "expired"
  ) {
    const legacyStatus = value.status === "abandoned" ? "open" : value.status;
    batchStmts.push(
      db
        .prepare(
          `INSERT INTO cart_abandonments (id, session_id, status, created_at, updated_at)
           SELECT ?1, ?2, ?3, ?4, ?4
           WHERE EXISTS (
             SELECT 1 FROM booking_carts c
             WHERE c.tenant_id = ?5 AND c.id = ?1 AND c.location_id = ?6 AND c.mutation_version = ?7
           )
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
        )
        .bind(
          cartId,
          value.sessionId || existing.session_id,
          legacyStatus,
          nowIso,
          principal.tenantId,
          finalLocationId,
          mutationVersion,
        ),
    );
  }

  const batchResults = (await db.batch(batchStmts)) as Array<{
    meta?: { changes?: number };
  }>;

  if ((batchResults[0]?.meta?.changes ?? 0) === 0) {
    const current = (await db
      .prepare("SELECT location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, cartId)
      .first()) as { location_id: string } | null;
    if (!current) return json({ error: "cart_not_found" }, 404);
    if (!isPropertyAuthorized(principal, current.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Cart was modified concurrently" }, 409);
  }

  return getBookingCart(request, env, cartId, () => Promise.resolve(principal));
}

export async function deleteBookingCart(
  request: Request,
  env: Env,
  cartId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const existing = (await db
    .prepare("SELECT location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, cartId)
    .first()) as { location_id: string } | null;

  if (!existing) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, existing.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  const delRes = (await db
    .prepare(
      "DELETE FROM booking_carts WHERE tenant_id = ?1 AND id = ?2 AND location_id = ?3",
    )
    .bind(principal.tenantId, cartId, existing.location_id)
    .run()) as { meta?: { changes?: number } };

  if ((delRes.meta?.changes ?? 0) === 0) {
    const current = (await db
      .prepare("SELECT location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, cartId)
      .first()) as { location_id: string } | null;
    if (!current) return json({ error: "cart_not_found" }, 404);
    if (!isPropertyAuthorized(principal, current.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
    return json({ error: "conflict", message: "Cart scope changed concurrently" }, 409);
  }

  return json({ success: true, id: cartId });
}

export async function issueCartRecoveryToken(
  request: Request,
  env: Env,
  cartId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const cart = (await db
    .prepare(
      "SELECT id, location_id, status, expires_at FROM booking_carts WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(principal.tenantId, cartId)
    .first()) as {
    id: string;
    location_id: string;
    status: string;
    expires_at: string;
  } | null;

  if (!cart) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, cart.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  const nowIso = new Date().toISOString();
  if (
    cart.status === "completed" ||
    cart.status === "recovered" ||
    cart.status === "expired" ||
    isExpiredAt(cart.expires_at, nowIso)
  ) {
    return json(
      { error: "cart_not_recoverable", message: "Cannot issue token for completed, recovered, or expired cart" },
      409,
    );
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {}
  const parsed = issueRecoveryTokenSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const expiresAt = parsed.data.expiresAt ?? futureIso(7);
  if (Date.parse(expiresAt) <= Date.parse(nowIso)) {
    return json({ error: "invalid_expiry", message: "expiresAt must be after createdAt" }, 400);
  }

  if (parsed.data.revokeExisting) {
    await db
      .prepare(
        `UPDATE booking_recovery_tokens
         SET revoked_at = ?3, updated_at = ?3
         WHERE tenant_id = ?1 AND cart_id = ?2 AND used_at IS NULL AND revoked_at IS NULL`,
      )
      .bind(principal.tenantId, cartId, nowIso)
      .run();
  }

  const { rawToken, tokenHash } = await generateRecoveryTokenPair();
  const tokenId = `brt_${crypto.randomUUID()}`;

  await db
    .prepare(
      `INSERT INTO booking_recovery_tokens (
         updated_at, id, tenant_id, cart_id, token_hash, created_at, expires_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?1, ?6)`,
    )
    .bind(nowIso, tokenId, principal.tenantId, cartId, tokenHash, expiresAt)
    .run();

  return json(
    {
      token: {
        id: tokenId,
        cartId,
        createdAt: nowIso,
        expiresAt,
      },
      // Raw capability returned ONLY at issuance; only the 32-byte SHA-256 hash is stored in D1.
      recoveryToken: rawToken,
    },
    201,
  );
}

export async function revokeCartRecoveryToken(
  request: Request,
  env: Env,
  cartId: string,
  tokenId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const cart = (await db
    .prepare("SELECT location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, cartId)
    .first()) as { location_id: string } | null;

  if (!cart) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, cart.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  const nowIso = new Date().toISOString();
  const res = (await db
    .prepare(
      `UPDATE booking_recovery_tokens
       SET revoked_at = ?4, updated_at = ?4
       WHERE tenant_id = ?1 AND cart_id = ?2 AND id = ?3`,
    )
    .bind(principal.tenantId, cartId, tokenId, nowIso)
    .run()) as { meta?: { changes?: number } };

  if ((res.meta?.changes ?? 0) === 0) {
    return json({ error: "token_not_found" }, 404);
  }

  return json({ success: true, id: tokenId, revokedAt: nowIso });
}

export async function saveCartReservationLink(
  request: Request,
  env: Env,
  cartId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const cart = (await db
    .prepare("SELECT location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, cartId)
    .first()) as { location_id: string } | null;

  if (!cart) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, cart.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = saveReservationLinkSchema.safeParse(rawBody);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const nowIso = new Date().toISOString();
  const expiresAt = parsed.data.expiresAt ?? futureIso(30);
  if (Date.parse(expiresAt) <= Date.parse(nowIso)) {
    return json({ error: "invalid_expiry" }, 400);
  }

  let secrets: { encryptionSecret: string; hmacSecret: string };
  try {
    secrets = getRecoverySecrets(env);
  } catch (err) {
    return json(
      {
        error: "configuration_error",
        message: err instanceof Error ? err.message : "Recovery secrets unconfigured",
      },
      500,
    );
  }

  const { ciphertext, nonce } = await encryptSecretPayload(
    parsed.data.reservationGroupId,
    secrets.encryptionSecret,
  );

  const keyVersion =
    parsed.data.keyVersion ?? (env.RECOVERY_ENCRYPTION_KEY_VERSION?.trim() || "v1");

  await db
    .prepare(
      `INSERT INTO booking_reservation_links (
         updated_at, tenant_id, cart_id, reservation_group_ciphertext, nonce, key_version, expires_at, created_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?1)
       ON CONFLICT(tenant_id, cart_id) DO UPDATE SET
         reservation_group_ciphertext = excluded.reservation_group_ciphertext,
         nonce = excluded.nonce,
         key_version = excluded.key_version,
         expires_at = excluded.expires_at,
         updated_at = excluded.updated_at`,
    )
    .bind(
      nowIso,
      principal.tenantId,
      cartId,
      ciphertext,
      nonce,
      keyVersion,
      expiresAt,
    )
    .run();

  return json(
    {
      reservationLink: {
        cartId,
        tenantId: principal.tenantId,
        keyVersion,
        createdAt: nowIso,
        expiresAt,
        hasReservationLink: true,
      },
    },
    201,
  );
}

// ---------------------------------------------------------------------------
// 4. Idempotent Delivery Queueing & Safe Consent-Aware Retries
// ---------------------------------------------------------------------------

function normalizeDeliveryInput(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  return {
    id: raw.id,
    contactId: raw.contactId ?? raw.contact_id,
    campaignId: raw.campaignId ?? raw.campaign_id,
    cartId: raw.cartId ?? raw.cart_id ?? null,
    matchId: raw.matchId ?? raw.match_id ?? null,
    idempotencyKey: raw.idempotencyKey ?? raw.idempotency_key,
    scheduledAt: raw.scheduledAt ?? raw.scheduled_at,
    expiresAt: raw.expiresAt ?? raw.expires_at,
  };
}

export async function listEmailDeliveries(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const reqLoc = requestedProperty(request);
  if (reqLoc instanceof Response) return reqLoc;
  const url = new URL(request.url);
  const locationId =
    reqLoc && reqLoc !== "all"
      ? reqLoc
      : url.searchParams.get("locationId") || url.searchParams.get("location_id");

  if (locationId && !isPropertyAuthorized(principal, locationId)) {
    return json({ error: "forbidden" }, 403);
  }

  let scopeClause = "";
  const params: unknown[] = [principal.tenantId];

  if (locationId) {
    scopeClause =
      " AND (bc.location_id = ?2 OR sm.location_id = ?2)";
    params.push(locationId);
  } else if (principal.authorizedProperties !== "all") {
    if (principal.authorizedProperties.length === 0) {
      return json({ deliveries: [] });
    }
    const placeholders = principal.authorizedProperties
      .map((_, i) => `?${i + 2}`)
      .join(", ");
    scopeClause = ` AND (bc.location_id IN (${placeholders}) OR sm.location_id IN (${placeholders}))`;
    params.push(...principal.authorizedProperties);
  }

  const res = await db
    .prepare(
      `SELECT
         d.*,
         rc.template_key,
         rc.purpose AS campaign_purpose,
         COALESCE(bc.location_id, sm.location_id) AS location_id
       FROM guest_email_deliveries d
       JOIN recovery_campaigns rc ON rc.tenant_id = d.tenant_id AND rc.id = d.campaign_id
       LEFT JOIN booking_carts bc ON bc.tenant_id = d.tenant_id AND bc.id = d.cart_id
       LEFT JOIN saved_room_matches sm ON sm.tenant_id = d.tenant_id AND sm.id = d.match_id
       WHERE d.tenant_id = ?1${scopeClause}
       ORDER BY d.scheduled_at DESC, d.id`,
    )
    .bind(...params)
    .all();

  const deliveries = (res.results ?? []).map((d: any) => sanitizeRecoveryRecord(d));
  return json({ deliveries });
}

export async function queueRecoveryDelivery(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = queueDeliveryPayloadSchema.safeParse(normalizeDeliveryInput(rawBody));
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const value = parsed.data;
  const nowIso = new Date().toISOString();

  // 1. Idempotency check by (tenant_id, idempotency_key)
  const existingDelivery = (await db
    .prepare(
      `SELECT
         d.*,
         COALESCE(bc.location_id, sm.location_id) AS location_id
       FROM guest_email_deliveries d
       LEFT JOIN booking_carts bc ON bc.tenant_id = d.tenant_id AND bc.id = d.cart_id
       LEFT JOIN saved_room_matches sm ON sm.tenant_id = d.tenant_id AND sm.id = d.match_id
       WHERE d.tenant_id = ?1 AND d.idempotency_key = ?2`,
    )
    .bind(principal.tenantId, value.idempotencyKey)
    .first()) as any;

  if (existingDelivery) {
    if (existingDelivery.location_id) {
      if (!isPropertyAuthorized(principal, existingDelivery.location_id)) {
        return json({ error: "forbidden" }, 403);
      }
    } else if (principal.authorizedProperties !== "all") {
      return json({ error: "forbidden" }, 403);
    }
    return json(
      {
        delivery: sanitizeRecoveryRecord(existingDelivery),
        idempotentReplay: true,
      },
      200,
    );
  }

  // 2. Verify contact exists and is not expired
  const contact = (await db
    .prepare("SELECT id, expires_at FROM guest_contacts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, value.contactId)
    .first()) as { id: string; expires_at: string } | null;
  if (!contact) {
    return json({ error: "contact_not_found" }, 404);
  }
  if (isExpiredAt(contact.expires_at, nowIso)) {
    return json({ error: "contact_expired" }, 410);
  }

  // 3. Verify campaign exists and is active
  const campaign = (await db
    .prepare(
      "SELECT id, purpose, status, template_key FROM recovery_campaigns WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(principal.tenantId, value.campaignId)
    .first()) as {
    id: string;
    purpose: ConsentPurpose;
    status: string;
    template_key: string;
  } | null;

  if (!campaign) return json({ error: "campaign_not_found" }, 404);
  if (campaign.status !== "active") {
    return json(
      { error: "campaign_not_active", status: campaign.status },
      409,
    );
  }

  // 4. Verify target cart or match scope, current contact association, and expiry
  if (value.cartId) {
    const cart = (await db
      .prepare(
        "SELECT id, location_id, status, expires_at, session_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2",
      )
      .bind(principal.tenantId, value.cartId)
      .first()) as {
      id: string;
      location_id: string;
      status: string;
      expires_at: string;
      session_id: string | null;
    } | null;
    if (!cart) return json({ error: "cart_not_found" }, 404);
    if (!isPropertyAuthorized(principal, cart.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
    const linked = await isContactCurrentlyLinkedToSession(
      db,
      principal.tenantId,
      cart.session_id,
      cart.location_id,
      value.contactId,
    );
    if (!linked) {
      return json({ error: "contact_not_associated_with_cart" }, 403);
    }
    if (
      cart.status === "completed" ||
      cart.status === "recovered" ||
      cart.status === "expired" ||
      isExpiredAt(cart.expires_at, nowIso)
    ) {
      return json(
        { error: "cart_not_eligible", status: cart.status },
        409,
      );
    }
  } else if (value.matchId) {
    const match = (await db
      .prepare(
        "SELECT id, location_id, expires_at, session_id FROM saved_room_matches WHERE tenant_id = ?1 AND id = ?2",
      )
      .bind(principal.tenantId, value.matchId)
      .first()) as {
      id: string;
      location_id: string | null;
      expires_at: string | null;
      session_id: string | null;
    } | null;
    if (!match) return json({ error: "match_not_found" }, 404);
    if (!match.location_id) {
      if (principal.authorizedProperties !== "all") {
        return json({ error: "forbidden" }, 403);
      }
    } else if (!isPropertyAuthorized(principal, match.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
    const linked = await isContactCurrentlyLinkedToSession(
      db,
      principal.tenantId,
      match.session_id,
      match.location_id,
      value.contactId,
    );
    if (!linked) {
      return json({ error: "contact_not_associated_with_match" }, 403);
    }
    if (match.expires_at && isExpiredAt(match.expires_at, nowIso)) {
      return json({ error: "match_expired" }, 410);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  // 5. Verify purpose-specific consent for campaign.purpose
  const consent = await evaluateContactConsent(
    db,
    principal.tenantId,
    value.contactId,
    campaign.purpose,
    nowIso,
  );
  if (!consent.allowed) {
    return json(
      {
        error: "consent_required",
        purpose: campaign.purpose,
        reason: consent.reason,
        decision: consent.decision,
      },
      403,
    );
  }

  const deliveryId = value.id || `ged_${crypto.randomUUID()}`;
  const scheduledAt = value.scheduledAt ?? nowIso;
  const expiresAt =
    value.expiresAt ??
    new Date(Date.parse(scheduledAt) + 7 * 86400 * 1000).toISOString();
  if (Date.parse(expiresAt) <= Date.parse(scheduledAt)) {
    return json({ error: "invalid_expiry" }, 400);
  }

  await db
    .prepare(
      `INSERT INTO guest_email_deliveries (
         updated_at, id, tenant_id, contact_id, campaign_id, match_id, cart_id,
         status, idempotency_key, scheduled_at, attempts, expires_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'queued', ?8, ?9, 0, ?10)`,
    )
    .bind(
      nowIso,
      deliveryId,
      principal.tenantId,
      value.contactId,
      value.campaignId,
      value.matchId ?? null,
      value.cartId ?? null,
      value.idempotencyKey,
      scheduledAt,
      expiresAt,
    )
    .run();

  const saved = await db
    .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, deliveryId)
    .first();

  return json(
    {
      delivery: sanitizeRecoveryRecord(saved as any),
      idempotentReplay: false,
    },
    201,
  );
}

/**
 * Default simulated dry-run email provider.
 * Never performs external network requests in tests or unconfigured environments.
 */
const defaultSimulatedProvider: EmailDispatchProvider = async (req) => ({
  ok: true,
  providerMessageId: `sim_msg_${req.deliveryId}_attempt`,
  simulated: true,
});

export async function dispatchRecoveryDelivery(
  request: Request,
  env: Env,
  deliveryId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
  provider: EmailDispatchProvider = defaultSimulatedProvider,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const row = (await db
    .prepare(
      `SELECT
         d.*,
         rc.template_key,
         rc.purpose AS campaign_purpose,
         rc.status AS campaign_status,
         bc.location_id AS cart_location_id,
         bc.session_id AS cart_session_id,
         bc.status AS cart_status,
         bc.expires_at AS cart_expires_at,
         sm.location_id AS match_location_id,
         sm.session_id AS match_session_id,
         sm.expires_at AS match_expires_at
       FROM guest_email_deliveries d
       JOIN recovery_campaigns rc ON rc.tenant_id = d.tenant_id AND rc.id = d.campaign_id
       LEFT JOIN booking_carts bc ON bc.tenant_id = d.tenant_id AND bc.id = d.cart_id
       LEFT JOIN saved_room_matches sm ON sm.tenant_id = d.tenant_id AND sm.id = d.match_id
       WHERE d.tenant_id = ?1 AND d.id = ?2`,
    )
    .bind(principal.tenantId, deliveryId)
    .first()) as any;

  if (!row) return json({ error: "delivery_not_found" }, 404);

  const targetLocationId = row.cart_location_id ?? row.match_location_id ?? null;
  if (targetLocationId) {
    if (!isPropertyAuthorized(principal, targetLocationId)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (principal.authorizedProperties !== "all") {
    return json({ error: "forbidden" }, 403);
  }

  // 1. Idempotent already-sent / already-simulated guards
  if (row.status === "sent") {
    return json({
      delivery: sanitizeRecoveryRecord(row),
      alreadySent: true,
      simulated: false,
    });
  }

  if (row.status === "simulated" && provider === defaultSimulatedProvider) {
    return json({
      delivery: sanitizeRecoveryRecord(row),
      alreadySent: false,
      alreadySimulated: true,
      simulated: true,
    });
  }

  if (row.status === "cancelled") {
    return json({ error: "delivery_cancelled", delivery: sanitizeRecoveryRecord(row) }, 409);
  }

  const nowIso = new Date().toISOString();

  // Do not interfere with or release an active in-flight claim lease
  if (row.claim_token && row.lease_expires_at && !isExpiredAt(row.lease_expires_at, nowIso)) {
    return json(
      {
        error: "delivery_claim_conflict",
        status: row.status,
        attempts: Number(row.attempts),
      },
      409,
    );
  }

  // 1b. Scheduled time check
  if (row.scheduled_at && Date.parse(row.scheduled_at) > Date.parse(nowIso)) {
    return json(
      {
        error: "delivery_not_yet_scheduled",
        scheduledAt: row.scheduled_at,
        now: nowIso,
      },
      409,
    );
  }

  // 2. Expiry check on delivery and associated cart/match
  if (
    isExpiredAt(row.expires_at, nowIso) ||
    (row.cart_id &&
      (!row.cart_location_id ||
        row.cart_status === "completed" ||
        row.cart_status === "recovered" ||
        row.cart_status === "expired" ||
        isExpiredAt(row.cart_expires_at, nowIso))) ||
    (row.match_id &&
      (!row.match_location_id ||
        (row.match_expires_at && isExpiredAt(row.match_expires_at, nowIso))))
  ) {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'cancelled', updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2
           AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday(?3))`,
      )
      .bind(principal.tenantId, deliveryId, nowIso)
      .run();
    const updated = await db
      .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, deliveryId)
      .first();
    return json(
      { error: "delivery_expired", delivery: sanitizeRecoveryRecord(updated as any) },
      410,
    );
  }

  // 2b. Re-verify current cart/match recipient association at dispatch time
  if (row.cart_id) {
    const linked = await isContactCurrentlyLinkedToSession(
      db,
      principal.tenantId,
      row.cart_session_id,
      row.cart_location_id,
      row.contact_id,
    );
    if (!linked) {
      await db
        .prepare(
          `UPDATE guest_email_deliveries
           SET status = 'cancelled', last_error_code = 'contact_not_associated_with_cart', updated_at = ?3
           WHERE tenant_id = ?1 AND id = ?2
             AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday(?3))`,
        )
        .bind(principal.tenantId, deliveryId, nowIso)
        .run();
      const updated = await db
        .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
        .bind(principal.tenantId, deliveryId)
        .first();
      return json(
        {
          error: "contact_not_associated_with_cart",
          delivery: sanitizeRecoveryRecord(updated as any),
        },
        403,
      );
    }
  } else if (row.match_id) {
    const linked = await isContactCurrentlyLinkedToSession(
      db,
      principal.tenantId,
      row.match_session_id,
      row.match_location_id,
      row.contact_id,
    );
    if (!linked) {
      await db
        .prepare(
          `UPDATE guest_email_deliveries
           SET status = 'cancelled', last_error_code = 'contact_not_associated_with_match', updated_at = ?3
           WHERE tenant_id = ?1 AND id = ?2
             AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday(?3))`,
        )
        .bind(principal.tenantId, deliveryId, nowIso)
        .run();
      const updated = await db
        .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
        .bind(principal.tenantId, deliveryId)
        .first();
      return json(
        {
          error: "contact_not_associated_with_match",
          delivery: sanitizeRecoveryRecord(updated as any),
        },
        403,
      );
    }
  }

  // 3. Campaign active check
  if (row.campaign_status !== "active") {
    return json(
      { error: "campaign_not_active", status: row.campaign_status },
      409,
    );
  }

  // 4. Re-verify purpose-specific consent at dispatch/retry time
  const consent = await evaluateContactConsent(
    db,
    principal.tenantId,
    row.contact_id,
    row.campaign_purpose as ConsentPurpose,
    nowIso,
  );
  if (!consent.allowed) {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'cancelled', updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2
           AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday(?3))`,
      )
      .bind(principal.tenantId, deliveryId, nowIso)
      .run();
    const updated = await db
      .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, deliveryId)
      .first();
    return json(
      {
        error: "consent_revoked_or_expired",
        reason: consent.reason,
        delivery: sanitizeRecoveryRecord(updated as any),
      },
      403,
    );
  }

  // 5. Bounded retry guard
  if (Number(row.attempts) >= MAX_DELIVERY_ATTEMPTS) {
    return json(
      {
        error: "max_attempts_exceeded",
        attempts: Number(row.attempts),
        maxAttempts: MAX_DELIVERY_ATTEMPTS,
      },
      409,
    );
  }

  let secrets: { encryptionSecret: string; hmacSecret: string };
  try {
    secrets = getRecoverySecrets(env);
  } catch (err) {
    return json(
      {
        error: "configuration_error",
        message: err instanceof Error ? err.message : "Recovery secrets unconfigured",
      },
      500,
    );
  }

  // 5b. Atomic claim reasserting live consent, active campaign, schedule/expiry, and target/recipient eligibility
  const commitNowIso = new Date().toISOString();
  const claimToken = `claim_${crypto.randomUUID()}`;
  const leaseExpiresAt = new Date(Date.parse(commitNowIso) + 60_000).toISOString();
  const claimRes = (await db
    .prepare(
      `UPDATE guest_email_deliveries
       SET claim_token = ?3,
           claimed_at = ?4,
           lease_expires_at = ?5,
           attempts = attempts + 1,
           updated_at = ?4
       WHERE tenant_id = ?1
         AND id = ?2
         AND status IN ('queued', 'failed', 'simulated')
         AND attempts < ?6
         AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday(?4))
         AND julianday(scheduled_at) <= julianday(?4)
         AND julianday(expires_at) > julianday(?4)
         AND EXISTS (
           SELECT 1 FROM recovery_campaigns rc
           WHERE rc.tenant_id = guest_email_deliveries.tenant_id
             AND rc.id = guest_email_deliveries.campaign_id
             AND rc.status = 'active'
         )
         AND EXISTS (
           SELECT 1 FROM guest_contacts gc
           WHERE gc.tenant_id = guest_email_deliveries.tenant_id
             AND gc.id = guest_email_deliveries.contact_id
             AND julianday(gc.expires_at) > julianday(?4)
         )
         AND COALESCE((
           SELECT gce.decision
           FROM guest_consent_events gce
           JOIN recovery_campaigns rc
             ON rc.tenant_id = gce.tenant_id AND rc.id = guest_email_deliveries.campaign_id
           WHERE gce.tenant_id = guest_email_deliveries.tenant_id
             AND gce.contact_id = guest_email_deliveries.contact_id
             AND gce.purpose = rc.purpose
           ORDER BY julianday(gce.occurred_at) DESC, gce.occurred_at DESC, gce.rowid DESC
           LIMIT 1
         ), '') = 'granted'
         AND COALESCE((
           SELECT CASE
             WHEN gce.expires_at IS NULL THEN 1
             WHEN julianday(gce.expires_at) > julianday(?4) THEN 1
             ELSE 0
           END
           FROM guest_consent_events gce
           JOIN recovery_campaigns rc
             ON rc.tenant_id = gce.tenant_id AND rc.id = guest_email_deliveries.campaign_id
           WHERE gce.tenant_id = guest_email_deliveries.tenant_id
             AND gce.contact_id = guest_email_deliveries.contact_id
             AND gce.purpose = rc.purpose
           ORDER BY julianday(gce.occurred_at) DESC, gce.occurred_at DESC, gce.rowid DESC
           LIMIT 1
         ), 0) = 1
         AND (
           guest_email_deliveries.cart_id IS NULL
           OR EXISTS (
             SELECT 1 FROM booking_carts bc
             JOIN guest_sessions gs
               ON gs.tenant_id = bc.tenant_id
              AND gs.id = bc.session_id
              AND gs.location_id = bc.location_id
             WHERE bc.tenant_id = guest_email_deliveries.tenant_id
               AND bc.id = guest_email_deliveries.cart_id
               AND bc.location_id = ?7
               AND bc.status IN ('open', 'abandoned')
               AND julianday(bc.expires_at) > julianday(?4)
               AND (
                 gs.contact_id = guest_email_deliveries.contact_id
                 OR (
                   gs.contact_id IS NULL
                   AND COALESCE((
                     SELECT ec.contact_id FROM email_captures ec
                     WHERE ec.tenant_id = bc.tenant_id
                       AND ec.session_id = bc.session_id
                       AND ec.contact_id IS NOT NULL
                     ORDER BY julianday(ec.created_at) DESC, ec.created_at DESC, ec.rowid DESC
                     LIMIT 1
                   ), '') = guest_email_deliveries.contact_id
                 )
               )
           )
         )
         AND (
           guest_email_deliveries.match_id IS NULL
           OR EXISTS (
             SELECT 1 FROM saved_room_matches sm
             JOIN guest_sessions gs
               ON gs.tenant_id = sm.tenant_id
              AND gs.id = sm.session_id
              AND gs.location_id = sm.location_id
             WHERE sm.tenant_id = guest_email_deliveries.tenant_id
               AND sm.id = guest_email_deliveries.match_id
               AND sm.location_id = ?7
               AND (sm.expires_at IS NULL OR julianday(sm.expires_at) > julianday(?4))
               AND (
                 gs.contact_id = guest_email_deliveries.contact_id
                 OR (
                   gs.contact_id IS NULL
                   AND COALESCE((
                     SELECT ec.contact_id FROM email_captures ec
                     WHERE ec.tenant_id = sm.tenant_id
                       AND ec.session_id = sm.session_id
                       AND ec.contact_id IS NOT NULL
                     ORDER BY julianday(ec.created_at) DESC, ec.created_at DESC, ec.rowid DESC
                     LIMIT 1
                   ), '') = guest_email_deliveries.contact_id
                 )
               )
           )
         )`,
    )
    .bind(
      principal.tenantId,
      deliveryId,
      claimToken,
      commitNowIso,
      leaseExpiresAt,
      MAX_DELIVERY_ATTEMPTS,
      targetLocationId,
    )
    .run()) as { meta?: { changes?: number } };

  if ((claimRes.meta?.changes ?? 0) === 0) {
    const current = (await db
      .prepare(
        `SELECT
           d.*,
           rc.purpose AS campaign_purpose,
           rc.status AS campaign_status,
           bc.location_id AS cart_location_id,
           bc.session_id AS cart_session_id,
           bc.status AS cart_status,
           bc.expires_at AS cart_expires_at,
           sm.location_id AS match_location_id,
           sm.session_id AS match_session_id,
           sm.expires_at AS match_expires_at
         FROM guest_email_deliveries d
         JOIN recovery_campaigns rc ON rc.tenant_id = d.tenant_id AND rc.id = d.campaign_id
         LEFT JOIN booking_carts bc ON bc.tenant_id = d.tenant_id AND bc.id = d.cart_id
         LEFT JOIN saved_room_matches sm ON sm.tenant_id = d.tenant_id AND sm.id = d.match_id
         WHERE d.tenant_id = ?1 AND d.id = ?2`,
      )
      .bind(principal.tenantId, deliveryId)
      .first()) as any;

    if (!current) return json({ error: "delivery_not_found" }, 404);
    if (current.status === "sent") {
      return json({
        delivery: sanitizeRecoveryRecord(current),
        alreadySent: true,
        simulated: false,
      });
    }
    if (current.claim_token && current.lease_expires_at && !isExpiredAt(current.lease_expires_at, commitNowIso)) {
      return json(
        {
          error: "delivery_claim_conflict",
          status: current.status,
          attempts: Number(current.attempts),
        },
        409,
      );
    }

    const liveConsent = await evaluateContactConsent(
      db,
      principal.tenantId,
      current.contact_id,
      current.campaign_purpose as ConsentPurpose,
      commitNowIso,
    );
    if (!liveConsent.allowed) {
      await db
        .prepare(
          `UPDATE guest_email_deliveries
           SET status = 'cancelled', updated_at = ?3
           WHERE tenant_id = ?1 AND id = ?2
             AND (claim_token IS NULL OR julianday(lease_expires_at) <= julianday(?3))`,
        )
        .bind(principal.tenantId, deliveryId, commitNowIso)
        .run();
      const cancelled = await db
        .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
        .bind(principal.tenantId, deliveryId)
        .first();
      return json(
        {
          error: "consent_revoked_or_expired",
          reason: liveConsent.reason,
          delivery: sanitizeRecoveryRecord(cancelled as any),
        },
        403,
      );
    }

    if (current.campaign_status !== "active") {
      return json(
        { error: "campaign_not_active", status: current.campaign_status },
        409,
      );
    }

    if (current.cart_id) {
      const linked = await isContactCurrentlyLinkedToSession(
        db,
        principal.tenantId,
        current.cart_session_id,
        current.cart_location_id,
        current.contact_id,
      );
      if (!linked) {
        return json({ error: "contact_not_associated_with_cart" }, 403);
      }
    } else if (current.match_id) {
      const linked = await isContactCurrentlyLinkedToSession(
        db,
        principal.tenantId,
        current.match_session_id,
        current.match_location_id,
        current.contact_id,
      );
      if (!linked) {
        return json({ error: "contact_not_associated_with_match" }, 403);
      }
    }

    if (
      isExpiredAt(current.expires_at, commitNowIso) ||
      (current.cart_id &&
        (current.cart_status === "completed" ||
          current.cart_status === "recovered" ||
          current.cart_status === "expired" ||
          isExpiredAt(current.cart_expires_at, commitNowIso))) ||
      (current.match_id &&
        current.match_expires_at &&
        isExpiredAt(current.match_expires_at, commitNowIso))
    ) {
      return json({ error: "delivery_expired" }, 410);
    }

    if (Number(current.attempts) >= MAX_DELIVERY_ATTEMPTS) {
      return json(
        {
          error: "max_attempts_exceeded",
          attempts: Number(current.attempts),
          maxAttempts: MAX_DELIVERY_ATTEMPTS,
        },
        409,
      );
    }

    return json(
      {
        error: "delivery_claim_conflict",
        status: current.status,
        attempts: Number(current.attempts),
      },
      409,
    );
  }

  // 6. Decrypt recipient email strictly in-memory for the dispatch provider
  const contactRow = (await db
    .prepare(
      "SELECT email_ciphertext, email_nonce FROM guest_contacts WHERE tenant_id = ?1 AND id = ?2",
    )
    .bind(principal.tenantId, row.contact_id)
    .first()) as { email_ciphertext: Uint8Array; email_nonce: Uint8Array } | null;

  if (!contactRow) {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'failed',
             last_error_code = 'contact_not_found',
             claim_token = NULL,
             claimed_at = NULL,
             lease_expires_at = NULL,
             updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2 AND claim_token = ?4`,
      )
      .bind(principal.tenantId, deliveryId, commitNowIso, claimToken)
      .run();
    return json({ error: "contact_not_found" }, 404);
  }

  let recipientEmail: string;
  try {
    recipientEmail = await decryptSecretPayload(
      contactRow.email_ciphertext,
      contactRow.email_nonce,
      secrets.encryptionSecret,
    );
  } catch (err) {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'failed',
             last_error_code = 'decryption_failed',
             claim_token = NULL,
             claimed_at = NULL,
             lease_expires_at = NULL,
             updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2 AND claim_token = ?4`,
      )
      .bind(principal.tenantId, deliveryId, commitNowIso, claimToken)
      .run();
    return json(
      {
        error: "configuration_error",
        message: err instanceof Error ? err.message : "Failed to decrypt recipient contact",
      },
      500,
    );
  }

  let sendResult: { ok: boolean; providerMessageId?: string; error?: string; simulated?: boolean };
  try {
    sendResult = await provider({
      deliveryId,
      tenantId: principal.tenantId,
      contactId: row.contact_id,
      campaignId: row.campaign_id,
      templateKey: row.template_key,
      purpose: row.campaign_purpose,
      recipientEmail,
      cartId: row.cart_id ?? null,
      matchId: row.match_id ?? null,
      idempotencyKey: row.idempotency_key,
    });
  } catch (err) {
    sendResult = {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  if (!sendResult.ok) {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'failed',
             last_error_code = ?4,
             claim_token = NULL,
             claimed_at = NULL,
             lease_expires_at = NULL,
             updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2 AND claim_token = ?5`,
      )
      .bind(
        principal.tenantId,
        deliveryId,
        commitNowIso,
        sendResult.error ?? "provider_failure",
        claimToken,
      )
      .run();
    const failed = await db
      .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
      .bind(principal.tenantId, deliveryId)
      .first();
    return json(
      {
        error: "delivery_send_failed",
        reason: sendResult.error ?? "provider_failure",
        delivery: sanitizeRecoveryRecord(failed as any),
      },
      502,
    );
  }

  const isSimulated =
    provider === defaultSimulatedProvider || Boolean((sendResult as any)?.simulated);
  const providerMessageId =
    sendResult.providerMessageId ??
    (isSimulated
      ? `sim_msg_${deliveryId}_${Number(row.attempts) + 1}`
      : `msg_${deliveryId}_${Number(row.attempts) + 1}`);

  if (isSimulated) {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'simulated',
             sent_at = NULL,
             provider_message_id = ?4,
             claim_token = NULL,
             claimed_at = NULL,
             lease_expires_at = NULL,
             last_error_code = 'simulated_dry_run',
             updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2 AND claim_token = ?5`,
      )
      .bind(principal.tenantId, deliveryId, commitNowIso, providerMessageId, claimToken)
      .run();
  } else {
    await db
      .prepare(
        `UPDATE guest_email_deliveries
         SET status = 'sent',
             sent_at = ?3,
             provider_message_id = ?4,
             claim_token = NULL,
             claimed_at = NULL,
             lease_expires_at = NULL,
             last_error_code = NULL,
             updated_at = ?3
         WHERE tenant_id = ?1 AND id = ?2 AND claim_token = ?5`,
      )
      .bind(principal.tenantId, deliveryId, commitNowIso, providerMessageId, claimToken)
      .run();
  }

  const updated = await db
    .prepare("SELECT * FROM guest_email_deliveries WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, deliveryId)
    .first();

  return json({
    delivery: sanitizeRecoveryRecord(updated as any),
    alreadySent: false,
    simulated: isSimulated,
  });
}

// ---------------------------------------------------------------------------
// 5. Mews Live Revalidation & Recovery Token Redemption
// ---------------------------------------------------------------------------

export async function evaluateCartMewsRevalidation(
  db: D1Database,
  tenantId: string,
  cart: any,
  mewsValidator?: MewsCartValidator,
) {
  const [roomsRes, extrasRes] = await Promise.all([
    db
      .prepare(
        "SELECT * FROM booking_cart_rooms WHERE tenant_id = ?1 AND cart_id = ?2 ORDER BY position",
      )
      .bind(tenantId, cart.id)
      .all(),
    db
      .prepare(
        "SELECT * FROM booking_cart_extras WHERE tenant_id = ?1 AND cart_id = ?2 ORDER BY mews_product_id",
      )
      .bind(tenantId, cart.id)
      .all(),
  ]);

  const rooms = (roomsRes.results ?? []) as any[];
  const extras = (extrasRes.results ?? []) as any[];
  const roomResults: any[] = [];
  const extraResults: any[] = [];
  const unavailableItems: any[] = [];

  let liveValidatedRoomCount = 0;
  let hadValidationError = false;

  if (rooms.length === 0) {
    unavailableItems.push({
      kind: "cart",
      valid: false,
      reason: "cart_has_no_rooms",
    });
  }

  for (const room of rooms) {
    const roomType = (await db
      .prepare(
        `SELECT id, name, active
         FROM room_types
         WHERE tenant_id = ?1 AND location_id = ?2 AND mews_room_category_id = ?3`,
      )
      .bind(tenantId, cart.location_id, room.mews_room_category_id)
      .first()) as { id: string; name: string; active: number | null } | null;

    if (!roomType || roomType.active === 0) {
      const item = {
        kind: "room",
        position: room.position,
        mewsRoomCategoryId: room.mews_room_category_id,
        mewsRateId: room.mews_rate_id ?? null,
        valid: false,
        reason: "room_category_unavailable",
      };
      roomResults.push(item);
      unavailableItems.push(item);
      continue;
    }

    if (room.mews_rate_id) {
      const rate = (await db
        .prepare(
          `SELECT id, status
           FROM rates
           WHERE tenant_id = ?1
             AND (location_id IS NULL OR location_id = ?2)
             AND (rate_product_id = ?3 OR id = ?3)`,
        )
        .bind(tenantId, cart.location_id, room.mews_rate_id)
        .first()) as { id: string; status: string } | null;

      if (rate && rate.status === "archived") {
        const item = {
          kind: "room",
          position: room.position,
          mewsRoomCategoryId: room.mews_room_category_id,
          mewsRateId: room.mews_rate_id,
          valid: false,
          reason: "rate_archived",
        };
        roomResults.push(item);
        unavailableItems.push(item);
        continue;
      }
    }

    if (mewsValidator) {
      try {
        const liveCheck = await mewsValidator({
          position: Number(room.position),
          mewsRoomCategoryId: room.mews_room_category_id,
          mewsRateId: room.mews_rate_id ?? null,
          adults: Number(room.adults),
          children: Number(room.children),
          checkIn: cart.check_in ?? null,
          checkOut: cart.check_out ?? null,
          locationId: cart.location_id,
        });

        if (!liveCheck || typeof liveCheck.available !== "boolean") {
          hadValidationError = true;
          const item = {
            kind: "room",
            position: room.position,
            mewsRoomCategoryId: room.mews_room_category_id,
            mewsRateId: room.mews_rate_id ?? null,
            valid: false,
            reason: "mews_validation_error",
          };
          roomResults.push(item);
          unavailableItems.push(item);
          continue;
        }

        liveValidatedRoomCount += 1;

        if (!liveCheck.available) {
          const item = {
            kind: "room",
            position: room.position,
            mewsRoomCategoryId: room.mews_room_category_id,
            mewsRateId: room.mews_rate_id ?? null,
            valid: false,
            reason: liveCheck.reason ?? "mews_inventory_unavailable",
          };
          roomResults.push(item);
          unavailableItems.push(item);
          continue;
        }

        roomResults.push({
          kind: "room",
          position: room.position,
          mewsRoomCategoryId: room.mews_room_category_id,
          mewsRateId: room.mews_rate_id ?? null,
          valid: true,
          quotedAmountMinor: liveCheck.quotedAmountMinor ?? null,
          currency: liveCheck.currency ?? "USD",
        });
      } catch (err) {
        hadValidationError = true;
        const item = {
          kind: "room",
          position: room.position,
          mewsRoomCategoryId: room.mews_room_category_id,
          mewsRateId: room.mews_rate_id ?? null,
          valid: false,
          reason: "mews_validation_error",
          error: err instanceof Error ? err.message : String(err),
        };
        roomResults.push(item);
        unavailableItems.push(item);
      }
    } else {
      const item = {
        kind: "room",
        position: room.position,
        mewsRoomCategoryId: room.mews_room_category_id,
        mewsRateId: room.mews_rate_id ?? null,
        valid: false,
        reason: "mews_validator_unconfigured",
      };
      roomResults.push(item);
      unavailableItems.push(item);
    }
  }

  for (const extra of extras) {
    const extraRow = (await db
      .prepare(
        `SELECT e.id, e.status, e.quantity_cap,
                EXISTS (
                  SELECT 1 FROM location_extras le
                  WHERE le.tenant_id = e.tenant_id AND le.extra_id = e.id AND le.location_id = ?2
                ) AS in_location,
                EXISTS (
                  SELECT 1 FROM location_extras le2
                  WHERE le2.tenant_id = e.tenant_id AND le2.extra_id = e.id
                ) AS has_any_location
         FROM extras e
         WHERE e.tenant_id = ?1 AND (e.mews_product_id = ?3 OR e.id = ?3)`,
      )
      .bind(tenantId, cart.location_id, extra.mews_product_id)
      .first()) as {
      id: string;
      status: string;
      quantity_cap: number | null;
      in_location: number;
      has_any_location: number;
    } | null;

    if (
      !extraRow ||
      extraRow.status !== "published" ||
      (extraRow.has_any_location === 1 && extraRow.in_location === 0)
    ) {
      const item = {
        kind: "extra",
        mewsProductId: extra.mews_product_id,
        quantity: extra.quantity,
        valid: false,
        reason: "extra_unavailable",
      };
      extraResults.push(item);
      unavailableItems.push(item);
      continue;
    }

    if (
      extraRow.quantity_cap !== null &&
      extraRow.quantity_cap !== undefined &&
      Number(extra.quantity) > Number(extraRow.quantity_cap)
    ) {
      const item = {
        kind: "extra",
        mewsProductId: extra.mews_product_id,
        quantity: extra.quantity,
        valid: false,
        reason: "extra_quantity_exceeds_cap",
      };
      extraResults.push(item);
      unavailableItems.push(item);
      continue;
    }

    extraResults.push({
      kind: "extra",
      mewsProductId: extra.mews_product_id,
      quantity: extra.quantity,
      valid: true,
    });
  }

  const isMewsLive =
    Boolean(mewsValidator) &&
    rooms.length > 0 &&
    liveValidatedRoomCount === rooms.length &&
    !hadValidationError;

  return {
    valid: isMewsLive && unavailableItems.length === 0,
    authority: isMewsLive ? ("mews_live" as const) : ("unverified" as const),
    cartId: cart.id,
    rooms: roomResults,
    extras: extraResults,
    unavailableItems,
    note: "D1 stores recovery intent only; live availability, pricing, and settlement are governed by Mews.",
  };
}

export async function revalidateBookingCart(
  request: Request,
  env: Env,
  cartId: string,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
  mewsValidator?: MewsCartValidator,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  const cart = (await db
    .prepare("SELECT * FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, cartId)
    .first()) as any;

  if (!cart) return json({ error: "cart_not_found" }, 404);
  if (!isPropertyAuthorized(principal, cart.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  const nowIso = new Date().toISOString();
  if (cart.status === "expired" || isExpiredAt(cart.expires_at, nowIso)) {
    if (cart.status !== "expired") {
      await db
        .prepare(
          "UPDATE booking_carts SET status = 'expired', updated_at = ?3 WHERE tenant_id = ?1 AND id = ?2",
        )
        .bind(principal.tenantId, cartId, nowIso)
        .run();
    }
    return json({ error: "cart_expired", cartId }, 410);
  }

  const revalidation = await evaluateCartMewsRevalidation(
    db,
    principal.tenantId,
    cart,
    mewsValidator,
  );

  return json({ revalidation });
}

export async function redeemRecoveryToken(
  request: Request,
  env: Env,
  authorize: RecoveryAuthorize = authorizeScopedRequest,
  mewsValidator?: MewsCartValidator,
): Promise<Response> {
  const principal = await authorize(request, env, "admin");
  if (principal instanceof Response) return principal;
  const db = env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = redeemRecoveryTokenSchema.safeParse(rawBody);
  if (!parsed.success) {
    return json({ error: "invalid_input", details: parsed.error.issues }, 400);
  }

  const nowIso = new Date().toISOString();
  const tokenHash = await hashRecoveryToken(parsed.data.token);

  const tokenRow = (await db
    .prepare(
      "SELECT id, tenant_id, cart_id, created_at, expires_at, used_at, revoked_at, redemption_id FROM booking_recovery_tokens WHERE tenant_id = ?1 AND token_hash = ?2",
    )
    .bind(principal.tenantId, tokenHash)
    .first()) as {
    id: string;
    tenant_id: string;
    cart_id: string;
    created_at: string;
    expires_at: string;
    used_at: string | null;
    revoked_at: string | null;
    redemption_id: string | null;
  } | null;

  if (!tokenRow) {
    return json({ error: "invalid_token" }, 404);
  }

  const cart = (await db
    .prepare("SELECT * FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, tokenRow.cart_id)
    .first()) as any;

  if (!cart) {
    return json({ error: "cart_not_found" }, 404);
  }

  if (!isPropertyAuthorized(principal, cart.location_id)) {
    return json({ error: "forbidden" }, 403);
  }

  if (tokenRow.revoked_at) {
    return json({ error: "token_revoked" }, 410);
  }

  if (tokenRow.used_at || tokenRow.redemption_id) {
    return json({ error: "token_already_used" }, 409);
  }

  if (isExpiredAt(tokenRow.expires_at, nowIso)) {
    return json({ error: "token_expired" }, 410);
  }

  if (cart.status === "completed") {
    return json({ error: "cart_already_completed" }, 409);
  }

  if (cart.status === "recovered") {
    return json({ error: "cart_already_recovered" }, 409);
  }

  if (cart.status === "expired" || isExpiredAt(cart.expires_at, nowIso)) {
    await db
      .prepare(
        "UPDATE booking_carts SET status = 'expired', updated_at = ?3 WHERE tenant_id = ?1 AND id = ?2 AND status IN ('open', 'abandoned')",
      )
      .bind(principal.tenantId, cart.id, nowIso)
      .run();
    return json({ error: "cart_expired" }, 410);
  }

  const revalidation = await evaluateCartMewsRevalidation(
    db,
    principal.tenantId,
    cart,
    mewsValidator,
  );

  if (!revalidation.valid || revalidation.authority !== "mews_live") {
    return json(
      {
        redeemed: false,
        error: "mews_revalidation_failed",
        cart: sanitizeRecoveryRecord(cart),
        revalidation,
      },
      409,
    );
  }

  // Atomically claim token with redemption_id and transition cart + legacy abandonment
  // using fresh commit server time and mutual WHERE guards so all 3 statements succeed or none do.
  const commitNowIso = new Date().toISOString();
  const redemptionId = `red_${crypto.randomUUID()}`;
  const nextMutationVersion = crypto.randomUUID();

  const consumeStmt = db
    .prepare(
      `UPDATE booking_recovery_tokens
       SET used_at = ?3,
           redemption_id = ?4,
           updated_at = ?3
       WHERE tenant_id = ?1
         AND id = ?2
         AND cart_id = ?5
         AND used_at IS NULL
         AND revoked_at IS NULL
         AND redemption_id IS NULL
         AND julianday(expires_at) > julianday(?3)
         AND EXISTS (
           SELECT 1 FROM booking_carts bc
           WHERE bc.tenant_id = booking_recovery_tokens.tenant_id
             AND bc.id = booking_recovery_tokens.cart_id
             AND bc.location_id = ?6
             AND bc.mutation_version = ?7
             AND bc.status IN ('open', 'abandoned')
             AND julianday(bc.expires_at) > julianday(?3)
         )`,
    )
    .bind(
      principal.tenantId,
      tokenRow.id,
      commitNowIso,
      redemptionId,
      cart.id,
      cart.location_id,
      cart.mutation_version,
    );

  const updateCartStmt = db
    .prepare(
      `UPDATE booking_carts
       SET status = 'recovered',
           last_seen_at = ?3,
           updated_at = ?3,
           mutation_version = ?8
       WHERE tenant_id = ?1
         AND id = ?2
         AND location_id = ?5
         AND mutation_version = ?6
         AND status IN ('open', 'abandoned')
         AND julianday(expires_at) > julianday(?3)
         AND EXISTS (
           SELECT 1 FROM booking_recovery_tokens brt
           WHERE brt.tenant_id = booking_carts.tenant_id
             AND brt.cart_id = booking_carts.id
             AND brt.id = ?7
             AND brt.redemption_id = ?4
             AND brt.used_at = ?3
             AND brt.revoked_at IS NULL
         )`,
    )
    .bind(
      principal.tenantId,
      cart.id,
      commitNowIso,
      redemptionId,
      cart.location_id,
      cart.mutation_version,
      tokenRow.id,
      nextMutationVersion,
    );

  const updateLegacyStmt = db
    .prepare(
      `UPDATE cart_abandonments
       SET status = 'recovered',
           updated_at = ?2
       WHERE id = ?1
         AND session_id = ?7
         AND EXISTS (
           SELECT 1 FROM booking_carts bc
           JOIN booking_recovery_tokens brt
             ON brt.tenant_id = bc.tenant_id
            AND brt.cart_id = bc.id
           JOIN guest_sessions gs
             ON gs.tenant_id = bc.tenant_id
            AND gs.location_id = bc.location_id
            AND gs.id = bc.session_id
           WHERE bc.tenant_id = ?3
             AND bc.id = cart_abandonments.id
             AND bc.session_id = cart_abandonments.session_id
             AND bc.location_id = ?5
             AND bc.status = 'recovered'
             AND bc.mutation_version = ?6
             AND brt.id = ?8
             AND brt.redemption_id = ?4
         )`,
    )
    .bind(
      cart.id,
      commitNowIso,
      principal.tenantId,
      redemptionId,
      cart.location_id,
      nextMutationVersion,
      cart.session_id,
      tokenRow.id,
    );

  const batchRes = (await db.batch([
    consumeStmt,
    updateCartStmt,
    updateLegacyStmt,
  ])) as Array<{ meta?: { changes?: number } }>;

  if ((batchRes[0]?.meta?.changes ?? 0) === 0 || (batchRes[1]?.meta?.changes ?? 0) === 0) {
    const [latestToken, latestCart] = (await Promise.all([
      db
        .prepare(
          "SELECT used_at, revoked_at, expires_at, redemption_id FROM booking_recovery_tokens WHERE tenant_id = ?1 AND id = ?2",
        )
        .bind(principal.tenantId, tokenRow.id)
        .first(),
      db
        .prepare(
          "SELECT status, expires_at, location_id FROM booking_carts WHERE tenant_id = ?1 AND id = ?2",
        )
        .bind(principal.tenantId, cart.id)
        .first(),
    ])) as [any, any];

    if (latestCart && !isPropertyAuthorized(principal, latestCart.location_id)) {
      return json({ error: "forbidden" }, 403);
    }
    if (latestToken?.revoked_at) {
      return json({ error: "token_revoked" }, 410);
    }
    if (latestToken && isExpiredAt(latestToken.expires_at, commitNowIso)) {
      return json({ error: "token_expired" }, 410);
    }
    if (latestCart && (latestCart.status === "expired" || isExpiredAt(latestCart.expires_at, commitNowIso))) {
      return json({ error: "cart_expired" }, 410);
    }
    return json({ error: "token_redemption_conflict" }, 409);
  }

  const updatedCart = await db
    .prepare("SELECT * FROM booking_carts WHERE tenant_id = ?1 AND id = ?2")
    .bind(principal.tenantId, cart.id)
    .first();

  return json({
    redeemed: true,
    redemptionId,
    cart: sanitizeRecoveryRecord(updatedCart as any),
    revalidation,
  });
}
