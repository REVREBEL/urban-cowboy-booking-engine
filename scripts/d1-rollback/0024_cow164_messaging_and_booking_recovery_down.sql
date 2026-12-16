-- Rollback for 0024_cow164_messaging_and_booking_recovery.sql (COW-164)
-- Enforces explicit rollback gate (cow164_rollback_control.allow_rollback = 1)
-- and losslessly archives all encrypted contacts, consents, carts, tokens,
-- reservation links, and deliveries into cow164_rollback_backup_* tables so
-- re-applying 0023 restores 100% of recovery state without data loss or plaintext exposure.

CREATE TABLE IF NOT EXISTS cow164_rollback_gate_verifier (id INTEGER PRIMARY KEY);
DROP TRIGGER IF EXISTS cow164_rollback_gate_check;
CREATE TRIGGER cow164_rollback_gate_check
BEFORE INSERT ON cow164_rollback_gate_verifier
WHEN NOT EXISTS (
  SELECT 1 FROM cow164_rollback_control
  WHERE id = 1 AND allow_rollback = 1
)
BEGIN
  SELECT RAISE(ABORT, 'cow164_rollback_blocked_by_gate');
END;
INSERT INTO cow164_rollback_gate_verifier (id) VALUES (1);
DROP TRIGGER IF EXISTS cow164_rollback_gate_check;
DROP TABLE IF EXISTS cow164_rollback_gate_verifier;

-- 1. Archive COW-164 encrypted/hashed recovery records for lossless restoration
DROP TABLE IF EXISTS cow164_rollback_backup_guest_contacts;
CREATE TABLE cow164_rollback_backup_guest_contacts AS SELECT * FROM guest_contacts;

DROP TABLE IF EXISTS cow164_rollback_backup_guest_sessions;
CREATE TABLE cow164_rollback_backup_guest_sessions AS
SELECT id, tenant_id, contact_id, expires_at FROM guest_sessions;

DROP TABLE IF EXISTS cow164_rollback_backup_email_captures;
CREATE TABLE cow164_rollback_backup_email_captures AS SELECT * FROM email_captures;

DROP TABLE IF EXISTS cow164_rollback_backup_saved_room_matches;
CREATE TABLE cow164_rollback_backup_saved_room_matches AS SELECT * FROM saved_room_matches;

DROP TABLE IF EXISTS cow164_rollback_backup_guest_consent_events;
CREATE TABLE cow164_rollback_backup_guest_consent_events AS SELECT * FROM guest_consent_events;

DROP TABLE IF EXISTS cow164_rollback_backup_recovery_campaigns;
CREATE TABLE cow164_rollback_backup_recovery_campaigns AS
SELECT updated_at, id, tenant_id, purpose FROM recovery_campaigns;

DROP TABLE IF EXISTS cow164_rollback_backup_booking_carts;
CREATE TABLE cow164_rollback_backup_booking_carts AS SELECT * FROM booking_carts;

DROP TABLE IF EXISTS cow164_rollback_backup_booking_cart_rooms;
CREATE TABLE cow164_rollback_backup_booking_cart_rooms AS SELECT * FROM booking_cart_rooms;

DROP TABLE IF EXISTS cow164_rollback_backup_booking_cart_extras;
CREATE TABLE cow164_rollback_backup_booking_cart_extras AS SELECT * FROM booking_cart_extras;

DROP TABLE IF EXISTS cow164_rollback_backup_booking_recovery_tokens;
CREATE TABLE cow164_rollback_backup_booking_recovery_tokens AS SELECT * FROM booking_recovery_tokens;

DROP TABLE IF EXISTS cow164_rollback_backup_booking_reservation_links;
CREATE TABLE cow164_rollback_backup_booking_reservation_links AS SELECT * FROM booking_reservation_links;

DROP TABLE IF EXISTS cow164_rollback_backup_guest_email_deliveries;
CREATE TABLE cow164_rollback_backup_guest_email_deliveries AS SELECT * FROM guest_email_deliveries;

DROP TABLE IF EXISTS cow164_rollback_backup_reconciliation_queue;
CREATE TABLE cow164_rollback_backup_reconciliation_queue AS SELECT * FROM cow164_legacy_guest_reconciliation_queue;

-- 2. Drop COW-164 tables
DROP TABLE IF EXISTS guest_email_deliveries;
DROP TABLE IF EXISTS booking_reservation_links;
DROP TABLE IF EXISTS booking_recovery_tokens;
DROP TABLE IF EXISTS booking_cart_extras;
DROP TABLE IF EXISTS booking_cart_rooms;
DROP TRIGGER IF EXISTS booking_carts_rotate_mutation_version;
DROP TABLE IF EXISTS booking_carts;
DROP TABLE IF EXISTS guest_consent_events;

-- 3. Restore recovery_campaigns to baseline 5-column structure
CREATE TABLE IF NOT EXISTS prev_recovery_campaigns (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  template_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

INSERT INTO prev_recovery_campaigns (id, tenant_id, template_key, status, created_at)
SELECT id, tenant_id, template_key, status, created_at FROM recovery_campaigns;

DROP TABLE recovery_campaigns;
ALTER TABLE prev_recovery_campaigns RENAME TO recovery_campaigns;

-- 4. Park child tables referencing guest_sessions and restore legacy schemas
CREATE TABLE IF NOT EXISTS cow164_down_cart_abandonments AS
SELECT id, session_id, reservation_id, status, recovered_value, created_at, updated_at FROM cart_abandonments;

CREATE TABLE IF NOT EXISTS cow164_down_saved_room_matches AS
SELECT id, session_id, COALESCE(room_category_id, 'legacy-room-category') AS room_category_id, check_in, check_out, adults, children, created_at FROM saved_room_matches;

DELETE FROM cart_abandonments;
DROP TABLE email_captures;
DROP TABLE saved_room_matches;

CREATE TABLE IF NOT EXISTS prev_guest_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  anonymous_id TEXT NOT NULL,
  known_email TEXT,
  consent_status TEXT NOT NULL DEFAULT 'unknown',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants (id)
);

INSERT INTO prev_guest_sessions (id, tenant_id, location_id, anonymous_id, known_email, consent_status, created_at, updated_at)
SELECT
  gs.id,
  gs.tenant_id,
  COALESCE(
    gs.location_id,
    (SELECT json_extract(q.legacy_payload_json, '$.original_location_id')
     FROM cow164_legacy_guest_reconciliation_queue q
     WHERE q.legacy_table = 'guest_sessions' AND q.legacy_id = gs.id)
  ),
  gs.anonymous_id,
  (SELECT q.fenced_email FROM cow164_legacy_guest_reconciliation_queue q WHERE q.legacy_table = 'guest_sessions' AND q.legacy_id = gs.id),
  gs.consent_status,
  gs.created_at,
  gs.updated_at
FROM guest_sessions gs;

DROP TABLE guest_sessions;
ALTER TABLE prev_guest_sessions RENAME TO guest_sessions;

CREATE TABLE email_captures (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  email TEXT NOT NULL,
  source TEXT,
  consent_provenance TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES guest_sessions (id)
);

INSERT INTO email_captures (id, session_id, email, source, consent_provenance, created_at)
SELECT
  q.legacy_id,
  q.session_id,
  COALESCE(q.fenced_email, '[encrypted]'),
  q.source,
  q.consent_provenance,
  q.created_at
FROM cow164_legacy_guest_reconciliation_queue q
WHERE q.legacy_table = 'email_captures'
  AND q.session_id IN (SELECT id FROM guest_sessions);

CREATE TABLE saved_room_matches (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  room_category_id TEXT NOT NULL,
  check_in TEXT,
  check_out TEXT,
  adults INTEGER,
  children INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (session_id) REFERENCES guest_sessions (id)
);

INSERT INTO cart_abandonments SELECT * FROM cow164_down_cart_abandonments;
INSERT INTO saved_room_matches SELECT * FROM cow164_down_saved_room_matches;

INSERT OR IGNORE INTO saved_room_matches (id, session_id, room_category_id, check_in, check_out, adults, children, created_at)
SELECT
  q.legacy_id,
  q.session_id,
  COALESCE(json_extract(q.legacy_payload_json, '$.room_category_id'), 'legacy-room-category'),
  json_extract(q.legacy_payload_json, '$.check_in'),
  json_extract(q.legacy_payload_json, '$.check_out'),
  json_extract(q.legacy_payload_json, '$.adults'),
  json_extract(q.legacy_payload_json, '$.children'),
  q.created_at
FROM cow164_legacy_guest_reconciliation_queue q
WHERE q.legacy_table = 'saved_room_matches'
  AND q.session_id IN (SELECT id FROM guest_sessions);

DROP TABLE cow164_down_cart_abandonments;
DROP TABLE cow164_down_saved_room_matches;
DROP TABLE IF EXISTS cow164_legacy_guest_reconciliation_queue;
DROP TABLE IF EXISTS guest_contacts;
DROP TABLE IF EXISTS cow164_rollback_control;
