-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-164: Messaging and Booking Recovery.
-- Implements encrypted guest_contacts, purpose-specific guest_consent_events,
-- recovery_campaigns with purpose/status constraints, booking_carts lifecycle,
-- booking_cart_rooms, booking_cart_extras, hashed booking_recovery_tokens,
-- encrypted booking_reservation_links, and idempotent guest_email_deliveries.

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

-- 2. Upgrade guest_sessions with contact_id, expires_at, and composite uniqueness
-- while preserving legacy columns and child rows in cart_abandonments, email_captures, saved_room_matches.
CREATE TABLE IF NOT EXISTS cow164_cart_abandonments_parked AS SELECT * FROM cart_abandonments;
CREATE TABLE IF NOT EXISTS cow164_email_captures_parked AS SELECT * FROM email_captures;
CREATE TABLE IF NOT EXISTS cow164_saved_room_matches_parked AS SELECT * FROM saved_room_matches;

DELETE FROM cart_abandonments;
DELETE FROM email_captures;
DELETE FROM saved_room_matches;

CREATE TABLE IF NOT EXISTS new_guest_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT,
  anonymous_id TEXT NOT NULL,
  known_email TEXT,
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
  id, tenant_id, location_id, anonymous_id, known_email, consent_status,
  contact_id, created_at, updated_at, expires_at
)
SELECT
  id,
  tenant_id,
  location_id,
  anonymous_id,
  known_email,
  COALESCE(consent_status, 'unknown'),
  NULL,
  COALESCE(created_at, datetime('now')),
  COALESCE(updated_at, datetime('now')),
  datetime(COALESCE(created_at, datetime('now')), '+30 days')
FROM guest_sessions;

DROP TABLE guest_sessions;
ALTER TABLE new_guest_sessions RENAME TO guest_sessions;

CREATE INDEX IF NOT EXISTS ix_fk_guest_sessions_tenant_id_contact_id
  ON guest_sessions(tenant_id, contact_id);

-- Restore parked child tables and add tenant/contact columns to email_captures & saved_room_matches
INSERT INTO cart_abandonments SELECT * FROM cow164_cart_abandonments_parked;
INSERT INTO email_captures SELECT * FROM cow164_email_captures_parked;
INSERT INTO saved_room_matches SELECT * FROM cow164_saved_room_matches_parked;

DROP TABLE cow164_cart_abandonments_parked;
DROP TABLE cow164_email_captures_parked;
DROP TABLE cow164_saved_room_matches_parked;

ALTER TABLE email_captures ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
ALTER TABLE email_captures ADD COLUMN contact_id TEXT;

CREATE INDEX IF NOT EXISTS ix_fk_email_captures_tenant_id_contact_id
  ON email_captures(tenant_id, contact_id);
CREATE INDEX IF NOT EXISTS ix_fk_email_captures_tenant_id_session_id
  ON email_captures(tenant_id, session_id);

ALTER TABLE saved_room_matches ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
ALTER TABLE saved_room_matches ADD COLUMN location_id TEXT;
ALTER TABLE saved_room_matches ADD COLUMN party_type TEXT CHECK(party_type IS NULL OR party_type IN ('partner','friends','family','solo'));
ALTER TABLE saved_room_matches ADD COLUMN dog INTEGER CHECK(dog IS NULL OR dog IN (0,1));
ALTER TABLE saved_room_matches ADD COLUMN algorithm_version TEXT;
ALTER TABLE saved_room_matches ADD COLUMN expires_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_room_matches_tenant_id
  ON saved_room_matches(tenant_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_room_matches_tenant_location_id
  ON saved_room_matches(tenant_id, location_id, id);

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

-- 6. Idempotent Guest Email Deliveries
CREATE TABLE IF NOT EXISTS guest_email_deliveries (
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  match_id TEXT,
  cart_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'sent', 'failed', 'cancelled')),
  idempotency_key TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  sent_at TEXT,
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  expires_at TEXT NOT NULL,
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
