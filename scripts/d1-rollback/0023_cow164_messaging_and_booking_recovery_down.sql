-- Rollback for 0023_cow164_messaging_and_booking_recovery.sql (COW-164)

DROP TABLE IF EXISTS guest_email_deliveries;
DROP TABLE IF EXISTS booking_reservation_links;
DROP TABLE IF EXISTS booking_recovery_tokens;
DROP TABLE IF EXISTS booking_cart_extras;
DROP TABLE IF EXISTS booking_cart_rooms;
DROP TRIGGER IF EXISTS booking_carts_rotate_mutation_version;
DROP TABLE IF EXISTS booking_carts;
DROP TABLE IF EXISTS guest_consent_events;

-- Restore recovery_campaigns to baseline 5-column structure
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

-- Park child tables referencing guest_sessions
CREATE TABLE IF NOT EXISTS cow164_down_cart_abandonments AS SELECT id, session_id, reservation_id, status, recovered_value, created_at, updated_at FROM cart_abandonments;
CREATE TABLE IF NOT EXISTS cow164_down_email_captures AS SELECT id, session_id, email, source, consent_provenance, created_at FROM email_captures;
CREATE TABLE IF NOT EXISTS cow164_down_saved_room_matches AS SELECT id, session_id, room_category_id, check_in, check_out, adults, children, created_at FROM saved_room_matches;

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
SELECT id, tenant_id, location_id, anonymous_id, known_email, consent_status, created_at, updated_at FROM guest_sessions;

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
INSERT INTO email_captures SELECT * FROM cow164_down_email_captures;
INSERT INTO saved_room_matches SELECT * FROM cow164_down_saved_room_matches;

DROP TABLE cow164_down_cart_abandonments;
DROP TABLE cow164_down_email_captures;
DROP TABLE cow164_down_saved_room_matches;
DROP TABLE IF EXISTS guest_contacts;
