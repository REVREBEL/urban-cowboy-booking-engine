-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-164: Messaging and Booking Recovery.
-- Implements encrypted guest_contacts, controlled legacy plaintext fencing/reconciliation,
-- upgraded guest_sessions (no plaintext known_email), email_captures (no plaintext email, composite FKs),
-- saved_room_matches (NOT NULL tenant/location/session, contact_id, composite FKs),
-- purpose-specific guest_consent_events, recovery_campaigns with purpose/status constraints,
-- booking_carts lifecycle with mutation_version CAS, booking_cart_rooms, booking_cart_extras,
-- hashed booking_recovery_tokens with redemption_id, encrypted booking_reservation_links,
-- and idempotent guest_email_deliveries with durable claim leases.

-- 0. Rollback control gate (closed by default; requires explicit operator approval after verified encrypted backup)
CREATE TABLE IF NOT EXISTS cow164_rollback_control (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  allow_rollback INTEGER NOT NULL DEFAULT 0 CHECK(allow_rollback IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO cow164_rollback_control (id, allow_rollback) VALUES (1, 0);
UPDATE cow164_rollback_control SET allow_rollback = 0, updated_at = datetime('now') WHERE id = 1;

-- 1. Encrypted Guest Contacts (no plaintext email persisted)
CREATE TABLE IF NOT EXISTS guest_contacts (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  email_ciphertext BLOB NOT NULL CHECK(length(email_ciphertext) > 16),
  email_nonce BLOB NOT NULL CHECK(length(email_nonce) = 12),
  encryption_key_version TEXT NOT NULL,
  email_hmac BLOB NOT NULL CHECK(length(email_hmac) = 32),
  hmac_key_version TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, hmac_key_version, email_hmac),
  UNIQUE(encryption_key_version, email_nonce),
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

-- 2. Controlled Legacy Fencing & Reconciliation Queue
-- Fences any legacy plaintext email or unmapped match rows off active tables so they
-- can be encrypted via the Worker's configured high-entropy secrets without data loss.
CREATE TABLE IF NOT EXISTS cow164_legacy_guest_reconciliation_queue (
  id TEXT PRIMARY KEY NOT NULL,
  legacy_table TEXT NOT NULL CHECK(legacy_table IN ('guest_sessions', 'email_captures', 'saved_room_matches')),
  legacy_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  location_id TEXT,
  session_id TEXT,
  fenced_email TEXT,
  source TEXT,
  consent_provenance TEXT,
  legacy_payload_json TEXT,
  reconciliation_status TEXT NOT NULL DEFAULT 'fenced_pending_encryption'
    CHECK(reconciliation_status IN ('fenced_pending_encryption', 'reconciled', 'unmapped_fenced')),
  reconciled_contact_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reconciled_at TEXT,
  UNIQUE(legacy_table, legacy_id)
);

-- Fence legacy guest_sessions rows with plaintext known_email or unmapped/cross-tenant location_id
INSERT OR IGNORE INTO cow164_legacy_guest_reconciliation_queue (
  id, legacy_table, legacy_id, tenant_id, location_id, session_id,
  fenced_email, source, legacy_payload_json, reconciliation_status, created_at
)
SELECT
  'leg_gs_' || gs.id,
  'guest_sessions',
  gs.id,
  gs.tenant_id,
  gs.location_id,
  gs.id,
  CASE
    WHEN gs.known_email IS NOT NULL AND trim(gs.known_email) <> ''
    THEN trim(lower(gs.known_email))
    ELSE NULL
  END,
  'legacy_guest_session',
  json_object(
    'original_location_id', gs.location_id,
    'anonymous_id', gs.anonymous_id,
    'consent_status', gs.consent_status
  ),
  CASE
    WHEN gs.known_email IS NOT NULL AND trim(gs.known_email) <> ''
    THEN 'fenced_pending_encryption'
    ELSE 'unmapped_fenced'
  END,
  COALESCE(gs.created_at, datetime('now'))
FROM guest_sessions gs
WHERE (gs.known_email IS NOT NULL AND trim(gs.known_email) <> '')
   OR (
     gs.location_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM locations l
       WHERE l.tenant_id = gs.tenant_id AND l.id = gs.location_id
     )
   );

-- Fence legacy email_captures rows (backfilling tenant_id and location_id from guest_sessions)
INSERT OR IGNORE INTO cow164_legacy_guest_reconciliation_queue (
  id, legacy_table, legacy_id, tenant_id, location_id, session_id,
  fenced_email, source, consent_provenance, reconciliation_status, created_at
)
SELECT
  'leg_ec_' || ec.id,
  'email_captures',
  ec.id,
  gs.tenant_id,
  gs.location_id,
  ec.session_id,
  trim(lower(ec.email)),
  COALESCE(ec.source, 'legacy_email_capture'),
  ec.consent_provenance,
  'fenced_pending_encryption',
  COALESCE(ec.created_at, datetime('now'))
FROM email_captures ec
JOIN guest_sessions gs ON gs.id = ec.session_id
WHERE ec.email IS NOT NULL AND trim(ec.email) <> '';

-- Fence any legacy saved_room_matches rows whose parent session lacks a valid tenant-owned location_id
-- or whose booking dates / guest counts are missing or invalid (never invent booking intent)
INSERT OR IGNORE INTO cow164_legacy_guest_reconciliation_queue (
  id, legacy_table, legacy_id, tenant_id, location_id, session_id,
  legacy_payload_json, reconciliation_status, created_at
)
SELECT
  'leg_srm_' || srm.id,
  'saved_room_matches',
  srm.id,
  gs.tenant_id,
  gs.location_id,
  srm.session_id,
  json_object(
    'room_category_id', srm.room_category_id,
    'check_in', srm.check_in,
    'check_out', srm.check_out,
    'adults', srm.adults,
    'children', srm.children
  ),
  'unmapped_fenced',
  COALESCE(srm.created_at, datetime('now'))
FROM saved_room_matches srm
JOIN guest_sessions gs ON gs.id = srm.session_id
WHERE gs.location_id IS NULL
   OR NOT EXISTS (
     SELECT 1 FROM locations l
     WHERE l.tenant_id = gs.tenant_id AND l.id = gs.location_id
   )
   OR srm.check_in IS NULL
   OR date(srm.check_in) IS NULL
   OR srm.check_in <> date(srm.check_in)
   OR srm.check_out IS NULL
   OR date(srm.check_out) IS NULL
   OR srm.check_out <> date(srm.check_out)
   OR srm.check_out <= srm.check_in
   OR (srm.adults IS NOT NULL AND srm.adults < 1)
   OR (srm.children IS NOT NULL AND srm.children < 0);

-- Park child tables before rebuilding guest_sessions, email_captures, and saved_room_matches
CREATE TABLE IF NOT EXISTS cow164_cart_abandonments_parked AS SELECT * FROM cart_abandonments;
CREATE TABLE IF NOT EXISTS cow164_saved_room_matches_parked AS
SELECT
  srm.id,
  gs.tenant_id AS tenant_id,
  gs.location_id AS location_id,
  srm.session_id,
  srm.room_category_id,
  srm.check_in AS check_in,
  srm.check_out AS check_out,
  COALESCE(srm.adults, 2) AS adults,
  COALESCE(srm.children, 0) AS children,
  COALESCE(CASE WHEN julianday(srm.created_at) IS NOT NULL THEN srm.created_at END, datetime('now')) AS created_at,
  datetime(COALESCE(CASE WHEN julianday(srm.created_at) IS NOT NULL THEN srm.created_at END, datetime('now')), '+30 days') AS expires_at
FROM saved_room_matches srm
JOIN guest_sessions gs ON gs.id = srm.session_id
WHERE gs.location_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM locations l
    WHERE l.tenant_id = gs.tenant_id AND l.id = gs.location_id
  )
  AND srm.check_in IS NOT NULL
  AND date(srm.check_in) IS NOT NULL
  AND srm.check_in = date(srm.check_in)
  AND srm.check_out IS NOT NULL
  AND date(srm.check_out) IS NOT NULL
  AND srm.check_out = date(srm.check_out)
  AND srm.check_out > srm.check_in
  AND (srm.adults IS NULL OR srm.adults >= 1)
  AND (srm.children IS NULL OR srm.children >= 0);

DELETE FROM cart_abandonments;
DROP TABLE email_captures;
DROP TABLE saved_room_matches;

-- Rebuild guest_sessions without plaintext known_email
CREATE TABLE IF NOT EXISTS new_guest_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  anonymous_id TEXT NOT NULL,
  consent_status TEXT NOT NULL DEFAULT 'unknown',
  contact_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id),
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

INSERT INTO new_guest_sessions (
  id, tenant_id, location_id, anonymous_id, consent_status,
  contact_id, created_at, updated_at, expires_at
)
SELECT
  gs.id,
  gs.tenant_id,
  CASE
    WHEN gs.location_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM locations l
       WHERE l.tenant_id = gs.tenant_id AND l.id = gs.location_id
     )
    THEN gs.location_id
    ELSE NULL
  END,
  gs.anonymous_id,
  COALESCE(gs.consent_status, 'unknown'),
  NULL,
  COALESCE(CASE WHEN julianday(gs.created_at) IS NOT NULL THEN gs.created_at END, datetime('now')),
  COALESCE(CASE WHEN julianday(gs.updated_at) IS NOT NULL THEN gs.updated_at END, datetime('now')),
  datetime(COALESCE(CASE WHEN julianday(gs.created_at) IS NOT NULL THEN gs.created_at END, datetime('now')), '+30 days')
FROM guest_sessions gs;

DROP TABLE guest_sessions;
ALTER TABLE new_guest_sessions RENAME TO guest_sessions;

CREATE INDEX IF NOT EXISTS ix_fk_guest_sessions_tenant_id_contact_id
  ON guest_sessions(tenant_id, contact_id);

-- Rebuild email_captures with NOT NULL tenant_id/session_id/contact_id, no plaintext email, and composite FKs
CREATE TABLE IF NOT EXISTS email_captures (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, session_id) REFERENCES guest_sessions(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_fk_email_captures_tenant_id_contact_id
  ON email_captures(tenant_id, contact_id);
CREATE INDEX IF NOT EXISTS ix_fk_email_captures_tenant_id_session_id
  ON email_captures(tenant_id, session_id);

-- Rebuild saved_room_matches with NOT NULL tenant_id/location_id/session_id, contact_id, and composite FKs
CREATE TABLE IF NOT EXISTS saved_room_matches (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  contact_id TEXT,
  room_category_id TEXT,
  check_in TEXT NOT NULL CHECK(date(check_in) IS NOT NULL AND check_in = date(check_in)),
  check_out TEXT NOT NULL CHECK(date(check_out) IS NOT NULL AND check_out = date(check_out) AND check_out > check_in),
  adults INTEGER NOT NULL DEFAULT 2 CHECK(adults >= 1),
  children INTEGER NOT NULL DEFAULT 0 CHECK(children >= 0),
  party_type TEXT NOT NULL DEFAULT 'partner' CHECK(party_type IN ('partner','friends','family','solo')),
  dog INTEGER NOT NULL DEFAULT 0 CHECK(dog IN (0,1)),
  algorithm_version TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, id),
  FOREIGN KEY(tenant_id) REFERENCES tenants(id),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, location_id, session_id) REFERENCES guest_sessions(tenant_id, location_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id) ON DELETE SET NULL,
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE INDEX IF NOT EXISTS ix_fk_saved_room_matches_tenant_id_contact_id
  ON saved_room_matches(tenant_id, contact_id);
CREATE INDEX IF NOT EXISTS ix_fk_saved_room_matches_tenant_location_session
  ON saved_room_matches(tenant_id, location_id, session_id);

INSERT INTO cart_abandonments SELECT * FROM cow164_cart_abandonments_parked;
INSERT INTO saved_room_matches (
  id, tenant_id, location_id, session_id, contact_id, room_category_id,
  check_in, check_out, adults, children, party_type, dog, created_at, expires_at
)
SELECT
  id, tenant_id, location_id, session_id, NULL, room_category_id,
  check_in, check_out, adults, children, 'partner', 0, created_at, expires_at
FROM cow164_saved_room_matches_parked;

DROP TABLE cow164_cart_abandonments_parked;
DROP TABLE cow164_saved_room_matches_parked;

-- 3. Purpose-Specific Guest Consent Events
CREATE TABLE IF NOT EXISTS guest_consent_events (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  session_id TEXT,
  purpose TEXT NOT NULL CHECK(purpose IN ('saved_match_email', 'booking_recovery', 'marketing', 'analytics')),
  decision TEXT NOT NULL CHECK(decision IN ('granted', 'withdrawn', 'denied')),
  notice_version TEXT NOT NULL,
  source TEXT NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, session_id) REFERENCES guest_sessions(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_guest_consent_latest
  ON guest_consent_events(tenant_id, contact_id, purpose, occurred_at DESC, id);
CREATE INDEX IF NOT EXISTS ix_fk_guest_consent_events_tenant_id_session_id
  ON guest_consent_events(tenant_id, session_id);

-- 4. Recovery Campaigns (purpose-specific template and campaign lifecycle)
CREATE TABLE IF NOT EXISTS new_recovery_campaigns (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  template_key TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'booking_recovery' CHECK(purpose IN ('saved_match_email', 'booking_recovery', 'marketing')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'paused', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id)
);

INSERT INTO new_recovery_campaigns (
  updated_at, id, tenant_id, template_key, purpose, status, created_at
)
SELECT
  COALESCE(created_at, datetime('now')),
  id,
  tenant_id,
  template_key,
  'booking_recovery',
  CASE WHEN status IN ('draft', 'active', 'paused', 'archived') THEN status ELSE 'draft' END,
  COALESCE(created_at, datetime('now'))
FROM recovery_campaigns;

DROP TABLE recovery_campaigns;
ALTER TABLE new_recovery_campaigns RENAME TO recovery_campaigns;

-- 5. Booking Carts, Rooms, Extras, Hashed Recovery Tokens & Encrypted Reservation Links
CREATE TABLE IF NOT EXISTS booking_carts (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'abandoned', 'recovered', 'completed', 'expired')),
  last_step TEXT,
  check_in TEXT,
  check_out TEXT,
  adults INTEGER CHECK(adults IS NULL OR adults >= 1),
  children INTEGER CHECK(children IS NULL OR children >= 0),
  locale TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_term TEXT,
  utm_content TEXT,
  gclid TEXT,
  fbclid TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  mutation_version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, id),
  UNIQUE(tenant_id, location_id, session_id, id),
  FOREIGN KEY(tenant_id, location_id, session_id) REFERENCES guest_sessions(tenant_id, location_id, id) ON DELETE CASCADE,
  CHECK(check_in IS NULL OR (date(check_in) IS NOT NULL AND check_in = date(check_in))),
  CHECK(check_out IS NULL OR (date(check_out) IS NOT NULL AND check_out = date(check_out) AND (check_in IS NULL OR check_out > check_in))),
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE TRIGGER booking_carts_rotate_mutation_version
AFTER UPDATE ON booking_carts
WHEN NEW.mutation_version = OLD.mutation_version
BEGIN
  UPDATE booking_carts SET mutation_version = lower(hex(randomblob(16)))
  WHERE id = NEW.id AND tenant_id = NEW.tenant_id;
END;

CREATE TABLE IF NOT EXISTS booking_cart_rooms (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position >= 1),
  mews_room_category_id TEXT NOT NULL,
  mews_rate_id TEXT,
  adults INTEGER NOT NULL CHECK(adults >= 1),
  children INTEGER NOT NULL DEFAULT 0 CHECK(children >= 0),
  PRIMARY KEY(tenant_id, cart_id, position),
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS booking_cart_extras (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  mews_product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  PRIMARY KEY(tenant_id, cart_id, mews_product_id),
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS booking_recovery_tokens (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  token_hash BLOB NOT NULL UNIQUE CHECK(length(token_hash) = 32),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  redemption_id TEXT,
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE,
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

CREATE INDEX IF NOT EXISTS ix_fk_booking_recovery_tokens_tenant_id_cart_id
  ON booking_recovery_tokens(tenant_id, cart_id);

CREATE TABLE IF NOT EXISTS booking_reservation_links (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tenant_id TEXT NOT NULL,
  cart_id TEXT NOT NULL,
  reservation_group_ciphertext BLOB NOT NULL CHECK(length(reservation_group_ciphertext) > 16),
  nonce BLOB NOT NULL CHECK(length(nonce) = 12),
  key_version TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(tenant_id, cart_id),
  UNIQUE(key_version, nonce),
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE,
  CHECK(julianday(expires_at) IS NOT NULL AND julianday(expires_at) > julianday(created_at))
);

-- 6. Idempotent Guest Email Deliveries with Durable Exclusive Claim Lease
CREATE TABLE IF NOT EXISTS guest_email_deliveries (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  match_id TEXT,
  cart_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'simulated', 'sent', 'failed', 'cancelled')),
  idempotency_key TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  sent_at TEXT,
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  expires_at TEXT NOT NULL,
  claim_token TEXT,
  claimed_at TEXT,
  lease_expires_at TEXT,
  last_error_code TEXT,
  UNIQUE(tenant_id, idempotency_key),
  FOREIGN KEY(tenant_id, contact_id) REFERENCES guest_contacts(tenant_id, id),
  FOREIGN KEY(tenant_id, campaign_id) REFERENCES recovery_campaigns(tenant_id, id),
  FOREIGN KEY(tenant_id, match_id) REFERENCES saved_room_matches(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id, cart_id) REFERENCES booking_carts(tenant_id, id) ON DELETE CASCADE,
  CHECK((match_id IS NOT NULL) + (cart_id IS NOT NULL) <= 1)
);

CREATE INDEX IF NOT EXISTS ix_fk_guest_email_deliveries_tenant_id_campaign_id
  ON guest_email_deliveries(tenant_id, campaign_id);
CREATE INDEX IF NOT EXISTS ix_fk_guest_email_deliveries_tenant_id_cart_id
  ON guest_email_deliveries(tenant_id, cart_id);
CREATE INDEX IF NOT EXISTS ix_fk_guest_email_deliveries_tenant_id_contact_id
  ON guest_email_deliveries(tenant_id, contact_id);
CREATE INDEX IF NOT EXISTS ix_fk_guest_email_deliveries_tenant_id_match_id
  ON guest_email_deliveries(tenant_id, match_id);

-- 7. Lossless Restore from Encrypted Rollback Archives (if re-applying after 0023_down.sql)
CREATE TABLE IF NOT EXISTS cow164_rollback_backup_guest_contacts (
  updated_at TEXT, id TEXT, tenant_id TEXT, email_ciphertext BLOB, email_nonce BLOB,
  encryption_key_version TEXT, email_hmac BLOB, hmac_key_version TEXT, verified_at TEXT,
  created_at TEXT, expires_at TEXT
);
INSERT OR IGNORE INTO guest_contacts (
  updated_at, id, tenant_id, email_ciphertext, email_nonce, encryption_key_version,
  email_hmac, hmac_key_version, verified_at, created_at, expires_at
) SELECT
  updated_at, id, tenant_id, email_ciphertext, email_nonce, encryption_key_version,
  email_hmac, hmac_key_version, verified_at, created_at, expires_at
FROM cow164_rollback_backup_guest_contacts;
DROP TABLE cow164_rollback_backup_guest_contacts;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_guest_sessions (
  id TEXT, tenant_id TEXT, contact_id TEXT, expires_at TEXT
);
UPDATE guest_sessions
SET contact_id = (
      SELECT b.contact_id FROM cow164_rollback_backup_guest_sessions b
      WHERE b.tenant_id = guest_sessions.tenant_id AND b.id = guest_sessions.id
    ),
    expires_at = COALESCE(
      (SELECT b.expires_at FROM cow164_rollback_backup_guest_sessions b
       WHERE b.tenant_id = guest_sessions.tenant_id AND b.id = guest_sessions.id),
      guest_sessions.expires_at
    )
WHERE EXISTS (
  SELECT 1 FROM cow164_rollback_backup_guest_sessions b
  WHERE b.tenant_id = guest_sessions.tenant_id AND b.id = guest_sessions.id
);
DROP TABLE cow164_rollback_backup_guest_sessions;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_email_captures (
  id TEXT, tenant_id TEXT, session_id TEXT, contact_id TEXT, source TEXT, created_at TEXT
);
INSERT OR IGNORE INTO email_captures (id, tenant_id, session_id, contact_id, source, created_at)
SELECT id, tenant_id, session_id, contact_id, source, created_at
FROM cow164_rollback_backup_email_captures;
DROP TABLE cow164_rollback_backup_email_captures;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_saved_room_matches (
  id TEXT, tenant_id TEXT, location_id TEXT, session_id TEXT, contact_id TEXT,
  room_category_id TEXT, check_in TEXT, check_out TEXT, adults INTEGER, children INTEGER,
  party_type TEXT, dog INTEGER, algorithm_version TEXT, created_at TEXT, expires_at TEXT
);
INSERT OR REPLACE INTO saved_room_matches (
  id, tenant_id, location_id, session_id, contact_id, room_category_id,
  check_in, check_out, adults, children, party_type, dog, algorithm_version, created_at, expires_at
) SELECT
  id, tenant_id, location_id, session_id, contact_id, room_category_id,
  check_in, check_out, adults, children, party_type, dog, algorithm_version, created_at, expires_at
FROM cow164_rollback_backup_saved_room_matches;
DROP TABLE cow164_rollback_backup_saved_room_matches;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_guest_consent_events (
  id TEXT, tenant_id TEXT, contact_id TEXT, session_id TEXT, purpose TEXT,
  decision TEXT, notice_version TEXT, source TEXT, occurred_at TEXT, expires_at TEXT
);
INSERT OR IGNORE INTO guest_consent_events (
  id, tenant_id, contact_id, session_id, purpose, decision, notice_version, source, occurred_at, expires_at
) SELECT
  id, tenant_id, contact_id, session_id, purpose, decision, notice_version, source, occurred_at, expires_at
FROM cow164_rollback_backup_guest_consent_events;
DROP TABLE cow164_rollback_backup_guest_consent_events;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_recovery_campaigns (
  updated_at TEXT, id TEXT, tenant_id TEXT, purpose TEXT
);
UPDATE recovery_campaigns
SET purpose = COALESCE(
      (SELECT b.purpose FROM cow164_rollback_backup_recovery_campaigns b
       WHERE b.tenant_id = recovery_campaigns.tenant_id AND b.id = recovery_campaigns.id),
      recovery_campaigns.purpose
    ),
    updated_at = COALESCE(
      (SELECT b.updated_at FROM cow164_rollback_backup_recovery_campaigns b
       WHERE b.tenant_id = recovery_campaigns.tenant_id AND b.id = recovery_campaigns.id),
      recovery_campaigns.updated_at
    )
WHERE EXISTS (
  SELECT 1 FROM cow164_rollback_backup_recovery_campaigns b
  WHERE b.tenant_id = recovery_campaigns.tenant_id AND b.id = recovery_campaigns.id
);
DROP TABLE cow164_rollback_backup_recovery_campaigns;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_booking_carts (
  updated_at TEXT, id TEXT, tenant_id TEXT, location_id TEXT, session_id TEXT,
  status TEXT, last_step TEXT, check_in TEXT, check_out TEXT, adults INTEGER, children INTEGER,
  locale TEXT, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_term TEXT,
  utm_content TEXT, gclid TEXT, fbclid TEXT, created_at TEXT, last_seen_at TEXT,
  expires_at TEXT, mutation_version TEXT
);
INSERT OR IGNORE INTO booking_carts (
  updated_at, id, tenant_id, location_id, session_id, status, last_step,
  check_in, check_out, adults, children, locale, utm_source, utm_medium,
  utm_campaign, utm_term, utm_content, gclid, fbclid, created_at,
  last_seen_at, expires_at, mutation_version
) SELECT
  updated_at, id, tenant_id, location_id, session_id, status, last_step,
  check_in, check_out, adults, children, locale, utm_source, utm_medium,
  utm_campaign, utm_term, utm_content, gclid, fbclid, created_at,
  last_seen_at, expires_at, mutation_version
FROM cow164_rollback_backup_booking_carts;
DROP TABLE cow164_rollback_backup_booking_carts;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_booking_cart_rooms (
  updated_at TEXT, tenant_id TEXT, cart_id TEXT, position INTEGER,
  mews_room_category_id TEXT, mews_rate_id TEXT, adults INTEGER, children INTEGER
);
INSERT OR IGNORE INTO booking_cart_rooms (
  updated_at, tenant_id, cart_id, position, mews_room_category_id, mews_rate_id, adults, children
) SELECT
  updated_at, tenant_id, cart_id, position, mews_room_category_id, mews_rate_id, adults, children
FROM cow164_rollback_backup_booking_cart_rooms;
DROP TABLE cow164_rollback_backup_booking_cart_rooms;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_booking_cart_extras (
  updated_at TEXT, tenant_id TEXT, cart_id TEXT, mews_product_id TEXT, quantity INTEGER
);
INSERT OR IGNORE INTO booking_cart_extras (
  updated_at, tenant_id, cart_id, mews_product_id, quantity
) SELECT
  updated_at, tenant_id, cart_id, mews_product_id, quantity
FROM cow164_rollback_backup_booking_cart_extras;
DROP TABLE cow164_rollback_backup_booking_cart_extras;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_booking_recovery_tokens (
  updated_at TEXT, id TEXT, tenant_id TEXT, cart_id TEXT, token_hash BLOB,
  created_at TEXT, expires_at TEXT, used_at TEXT, revoked_at TEXT, redemption_id TEXT
);
INSERT OR IGNORE INTO booking_recovery_tokens (
  updated_at, id, tenant_id, cart_id, token_hash, created_at, expires_at, used_at, revoked_at, redemption_id
) SELECT
  updated_at, id, tenant_id, cart_id, token_hash, created_at, expires_at, used_at, revoked_at, redemption_id
FROM cow164_rollback_backup_booking_recovery_tokens;
DROP TABLE cow164_rollback_backup_booking_recovery_tokens;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_booking_reservation_links (
  updated_at TEXT, tenant_id TEXT, cart_id TEXT, reservation_group_ciphertext BLOB,
  nonce BLOB, key_version TEXT, expires_at TEXT, created_at TEXT
);
INSERT OR IGNORE INTO booking_reservation_links (
  updated_at, tenant_id, cart_id, reservation_group_ciphertext, nonce, key_version, expires_at, created_at
) SELECT
  updated_at, tenant_id, cart_id, reservation_group_ciphertext, nonce, key_version, expires_at, created_at
FROM cow164_rollback_backup_booking_reservation_links;
DROP TABLE cow164_rollback_backup_booking_reservation_links;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_guest_email_deliveries (
  updated_at TEXT, id TEXT, tenant_id TEXT, contact_id TEXT, campaign_id TEXT,
  match_id TEXT, cart_id TEXT, status TEXT, idempotency_key TEXT, scheduled_at TEXT,
  sent_at TEXT, provider_message_id TEXT, attempts INTEGER, expires_at TEXT,
  claim_token TEXT, claimed_at TEXT, lease_expires_at TEXT, last_error_code TEXT
);
INSERT OR IGNORE INTO guest_email_deliveries (
  updated_at, id, tenant_id, contact_id, campaign_id, match_id, cart_id,
  status, idempotency_key, scheduled_at, sent_at, provider_message_id,
  attempts, expires_at, claim_token, claimed_at, lease_expires_at, last_error_code
) SELECT
  updated_at, id, tenant_id, contact_id, campaign_id, match_id, cart_id,
  status, idempotency_key, scheduled_at, sent_at, provider_message_id,
  attempts, expires_at, claim_token, claimed_at, lease_expires_at, last_error_code
FROM cow164_rollback_backup_guest_email_deliveries;
DROP TABLE cow164_rollback_backup_guest_email_deliveries;

CREATE TABLE IF NOT EXISTS cow164_rollback_backup_reconciliation_queue (
  id TEXT, legacy_table TEXT, legacy_id TEXT, tenant_id TEXT, location_id TEXT,
  session_id TEXT, fenced_email TEXT, source TEXT, consent_provenance TEXT,
  legacy_payload_json TEXT, reconciliation_status TEXT, reconciled_contact_id TEXT,
  created_at TEXT, reconciled_at TEXT
);
INSERT OR IGNORE INTO cow164_legacy_guest_reconciliation_queue (
  id, legacy_table, legacy_id, tenant_id, location_id, session_id,
  fenced_email, source, consent_provenance, legacy_payload_json,
  reconciliation_status, reconciled_contact_id, created_at, reconciled_at
) SELECT
  id, legacy_table, legacy_id, tenant_id, location_id, session_id,
  fenced_email, source, consent_provenance, legacy_payload_json,
  reconciliation_status, reconciled_contact_id, created_at, reconciled_at
FROM cow164_rollback_backup_reconciliation_queue;
DROP TABLE cow164_rollback_backup_reconciliation_queue;
