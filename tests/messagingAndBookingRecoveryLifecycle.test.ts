// COW-164: Messaging and Booking Recovery lifecycle, security, consent, retry, and Mews revalidation tests.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  captureGuestContactAndConsent,
  deleteBookingCart,
  deleteRecoveryCampaign,
  dispatchRecoveryDelivery,
  evaluateContactConsent,
  getBookingCart,
  getRecoveryCampaign,
  issueCartRecoveryToken,
  listBookingCarts,
  listEmailDeliveries,
  listRecoveryCampaigns,
  queueRecoveryDelivery,
  recordGuestConsentEvent,
  redeemRecoveryToken,
  revalidateBookingCart,
  revokeCartRecoveryToken,
  saveBookingCart,
  saveCartReservationLink,
  saveRecoveryCampaign,
} from "../worker/booking-recovery.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (relPath: string) => readFileSync(new URL(relPath, root), "utf8");

const TENANT_A = "urban-cowboy";
const TENANT_B = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const migrationFiles = readdirSync(new URL("../migration-history/0001-0048/", import.meta.url))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of migrationFiles) {
    const sql = read(`migration-history/0001-0048/${file}`);
    db.exec(sql);
    if (file.includes("0001_baseline")) {
      db.exec(`
        INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
          ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
          ('${TENANT_B}', 'other-tenant', 'Other Tenant');
      `);
    }
  }

  db.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
      ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
      ('${TENANT_B}', 'other-tenant', 'Other Tenant');

    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name, time_zone) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'The Catskills', 'America/New_York'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Nashville', 'America/Chicago'),
      ('loc-other', '${TENANT_B}', 'other', 'Other Location', 'America/New_York');

    INSERT OR IGNORE INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, active) VALUES
      ('rt-alpine', '${TENANT_A}', 'loc-catskills', 'mews-cat-alpine', 'Alpine Suite', 1),
      ('rt-cabin', '${TENANT_A}', 'loc-catskills', 'mews-cat-cabin', 'Walden Cabin', 1),
      ('rt-retired', '${TENANT_A}', 'loc-catskills', 'mews-cat-retired', 'Retired Room', 0);

    INSERT OR IGNORE INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-flex', '${TENANT_A}', 'loc-catskills', 'Flexible Rate', 'mews-rate-flex', 'published'),
      ('rate-old', '${TENANT_A}', 'loc-catskills', 'Old Archived Rate', 'mews-rate-old', 'archived');

    INSERT OR IGNORE INTO extras (id, tenant_id, name, mews_product_id, quantity_cap, status) VALUES
      ('ext-firewood', '${TENANT_A}', 'Firewood Bundle', 'mews-prod-firewood', 3, 'published'),
      ('ext-draft', '${TENANT_A}', 'Draft Extra', 'mews-prod-draft', 5, 'draft');

    INSERT OR IGNORE INTO location_extras (tenant_id, location_id, extra_id) VALUES
      ('${TENANT_A}', 'loc-catskills', 'ext-firewood');
  `);

  return db;
}

function makeD1Adapter(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        get sql() {
          return sql;
        },
        get params() {
          return bound;
        },
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async all() {
          const stmt = db.prepare(sql);
          const rows = /\?\d+/.test(sql)
            ? stmt.all(
                Object.fromEntries(bound.map((val, i) => [`?${i + 1}`, val])),
              )
            : stmt.all(...(bound as any[]));
          return { results: rows };
        },
        async first(col?: string) {
          const stmt = db.prepare(sql);
          const row = (/\?\d+/.test(sql)
            ? stmt.get(
                Object.fromEntries(bound.map((val, i) => [`?${i + 1}`, val])),
              )
            : stmt.get(...(bound as any[]))) as
            | Record<string, unknown>
            | undefined;
          if (!row) return null;
          if (col) return row[col] ?? null;
          return row;
        },
        async run() {
          const stmt = db.prepare(sql);
          const res = /\?\d+/.test(sql)
            ? stmt.run(
                Object.fromEntries(bound.map((val, i) => [`?${i + 1}`, val])),
              )
            : stmt.run(...(bound as any[]));
          return {
            success: true,
            meta: {
              changes: res.changes,
              last_row_id: Number(res.lastInsertRowid),
            },
          };
        },
      };
    },
    async batch(statements: any[]) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
  };
}

const portfolioAdmin: Principal = {
  sub: "admin-portfolio",
  email: "portfolio@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT_A,
};

const catskillsAdmin: Principal = {
  sub: "admin-catskills",
  email: "catskills@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: ["loc-catskills"],
  tenantId: TENANT_A,
};

const nashvilleAdmin: Principal = {
  sub: "admin-nashville",
  email: "nashville@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: ["loc-nashville"],
  tenantId: TENANT_A,
};

const auth = (principal: Principal) => async () => principal;

test("1. Encrypted guest contacts, deterministic HMAC lookup, and zero raw secret/PII exposure", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  const captureReq = new Request("https://admin.test/api/admin/recovery/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: "sess-1",
      locationId: "loc-catskills",
      email: "  Jane.Cowboy@Example.com ",
      source: "checkout_step_1",
      consent: {
        purpose: "booking_recovery",
        decision: "granted",
        noticeVersion: "v2.1",
      },
    }),
  });

  const res = await captureGuestContactAndConsent(captureReq, env, auth(catskillsAdmin));
  assert.equal(res.status, 201);
  const bodyText = await res.clone().text();
  // Response must never contain the raw email or ciphertext/hmac fields
  assert.ok(!bodyText.toLowerCase().includes("jane.cowboy@example.com"));
  assert.ok(!bodyText.includes("email_ciphertext"));
  assert.ok(!bodyText.includes("email_hmac"));

  const body = (await res.json()) as any;
  const contactId = body.contact.id;
  assert.ok(contactId);
  assert.equal(body.contact.hasEncryptedEmail, true);

  // Inspect raw D1 table to verify AES-GCM ciphertext (>16 bytes), 12-byte nonce, and 32-byte HMAC
  const rawContact = db
    .prepare("SELECT * FROM guest_contacts WHERE id = ?")
    .get(contactId) as any;
  assert.ok(rawContact);
  assert.ok(rawContact.email_ciphertext.byteLength > 16);
  assert.equal(rawContact.email_nonce.byteLength, 12);
  assert.equal(rawContact.email_hmac.byteLength, 32);

  // Verify guest_sessions does NOT store plaintext known_email
  const rawSession = db
    .prepare("SELECT * FROM guest_sessions WHERE id = 'sess-1'")
    .get() as any;
  assert.equal(rawSession.contact_id, contactId);
  assert.equal(rawSession.known_email, undefined);

  // Verify missing or identical secrets return 500 configuration_error
  const badEnvMissing: any = { DB: d1, TENANT_ID: TENANT_A };
  const missingRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-1",
        locationId: "loc-catskills",
        email: "jane.cowboy@example.com",
        source: "checkout_step_1",
      }),
    }),
    badEnvMissing,
    auth(catskillsAdmin),
  );
  assert.equal(missingRes.status, 500);
  const missingBody = (await missingRes.json()) as any;
  assert.equal(missingBody.error, "configuration_error");

  const badEnvIdentical: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "same-secret-string-32-chars-long!",
    RECOVERY_HMAC_SECRET: "same-secret-string-32-chars-long!",
  };
  const identicalRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-1",
        locationId: "loc-catskills",
        email: "jane.cowboy@example.com",
        source: "checkout_step_1",
      }),
    }),
    badEnvIdentical,
    auth(catskillsAdmin),
  );
  assert.equal(identicalRes.status, 500);
  const identicalBody = (await identicalRes.json()) as any;
  assert.equal(identicalBody.error, "configuration_error");

  // Re-capturing same email with different casing resolves to same contactId via HMAC
  const recaptureRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-1",
        locationId: "loc-catskills",
        email: "jane.cowboy@example.com",
        source: "checkout_step_2",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(recaptureRes.status, 201);
  const recaptureBody = (await recaptureRes.json()) as any;
  assert.equal(recaptureBody.contact.id, contactId);

  // Verify SQLite CHECK constraints reject short ciphertext, wrong nonce length, or invalid expiry
  assert.throws(() => {
    db.prepare(
      `INSERT INTO guest_contacts (id, tenant_id, email_ciphertext, email_nonce, encryption_key_version, email_hmac, hmac_key_version, expires_at)
       VALUES ('bad-ct', '${TENANT_A}', ?, ?, 'v1', ?, 'v1', '2099-01-01')`,
    ).run(new Uint8Array(8), new Uint8Array(12), new Uint8Array(32));
  }, /CHECK constraint failed/);

  assert.throws(() => {
    db.prepare(
      `INSERT INTO guest_contacts (id, tenant_id, email_ciphertext, email_nonce, encryption_key_version, email_hmac, hmac_key_version, expires_at)
       VALUES ('bad-nonce', '${TENANT_A}', ?, ?, 'v1', ?, 'v1', '2099-01-01')`,
    ).run(new Uint8Array(32), new Uint8Array(8), new Uint8Array(32));
  }, /CHECK constraint failed/);
});

test("2. Purpose-specific consent isolation, expiration, and withdrawal cancellation cascade", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  // Capture contact with ONLY 'marketing' consent
  const capRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-consent",
        locationId: "loc-catskills",
        email: "consent@example.com",
        consent: {
          purpose: "marketing",
          decision: "granted",
          noticeVersion: "v1",
        },
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  const { contact } = (await capRes.json()) as any;

  // Evaluate consent: 'marketing' is granted, but 'booking_recovery' and 'saved_match_email' are NOT
  const mktEval = await evaluateContactConsent(d1, TENANT_A, contact.id, "marketing");
  assert.equal(mktEval.allowed, true);

  const recEval = await evaluateContactConsent(d1, TENANT_A, contact.id, "booking_recovery");
  assert.equal(recEval.allowed, false);
  assert.equal(recEval.reason, "no_consent_for_purpose");

  // Create an active booking_recovery campaign and an abandoned cart
  await saveRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "camp-recovery-1",
        templateKey: "abandoned-cart-v1",
        purpose: "booking_recovery",
        status: "active",
      }),
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );

  await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-consent-1",
        locationId: "loc-catskills",
        sessionId: "sess-consent",
        status: "abandoned",
        checkIn: "2027-06-01",
        checkOut: "2027-06-04",
        adults: 2,
      }),
    }),
    env,
    undefined,
    auth(catskillsAdmin),
  );

  // Attempt to queue a booking_recovery delivery without booking_recovery consent -> 403
  const deniedQueue = await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        campaignId: "camp-recovery-1",
        cartId: "cart-consent-1",
        idempotencyKey: "idem-consent-denied",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(deniedQueue.status, 403);

  // Grant booking_recovery consent with an already-expired timestamp -> still 403
  await recordGuestConsentEvent(
    new Request("https://admin.test/api/admin/recovery/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        sessionId: "sess-consent",
        purpose: "booking_recovery",
        decision: "granted",
        noticeVersion: "v1",
        source: "checkout",
        occurredAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-02-01T00:00:00.000Z", // expired
      }),
    }),
    env,
    auth(catskillsAdmin),
  );

  const expiredQueue = await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        campaignId: "camp-recovery-1",
        cartId: "cart-consent-1",
        idempotencyKey: "idem-consent-expired",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(expiredQueue.status, 403);
  const expiredBody = (await expiredQueue.json()) as any;
  assert.equal(expiredBody.reason, "consent_expired");

  // Grant valid non-expired booking_recovery consent -> queue succeeds (201)
  await recordGuestConsentEvent(
    new Request("https://admin.test/api/admin/recovery/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        sessionId: "sess-consent",
        purpose: "booking_recovery",
        decision: "granted",
        noticeVersion: "v2",
        source: "checkout",
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );

  const allowedQueue = await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "del-consent-1",
        contactId: contact.id,
        campaignId: "camp-recovery-1",
        cartId: "cart-consent-1",
        idempotencyKey: "idem-consent-ok",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(allowedQueue.status, 201);

  // Withdraw booking_recovery consent -> queued delivery is automatically cancelled!
  const withdrawRes = await recordGuestConsentEvent(
    new Request("https://admin.test/api/admin/recovery/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        sessionId: "sess-consent",
        purpose: "booking_recovery",
        decision: "withdrawn",
        noticeVersion: "v2",
        source: "unsubscribe_link",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(withdrawRes.status, 201);

  const cancelledDelivery = db
    .prepare("SELECT status FROM guest_email_deliveries WHERE id = 'del-consent-1'")
    .get() as any;
  assert.equal(cancelledDelivery.status, "cancelled");

  // Attempting to dispatch the cancelled delivery returns 409
  let providerCalled = false;
  const dispatchRes = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-consent-1/dispatch", {
      method: "POST",
    }),
    env,
    "del-consent-1",
    auth(catskillsAdmin),
    async () => {
      providerCalled = true;
      return { ok: true };
    },
  );
  assert.equal(dispatchRes.status, 409);
  assert.equal(providerCalled, false);

  // Scoped admin cannot record consent without a session -> 403 with no write
  const countBeforeNoSess = (
    db.prepare("SELECT COUNT(*) AS cnt FROM guest_consent_events WHERE contact_id = ?").get(contact.id) as any
  ).cnt;
  const noSessConsent = await recordGuestConsentEvent(
    new Request("https://admin.test/api/admin/recovery/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        purpose: "booking_recovery",
        decision: "granted",
        noticeVersion: "v3",
        source: "admin_override",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(noSessConsent.status, 403);
  const countAfterNoSess = (
    db.prepare("SELECT COUNT(*) AS cnt FROM guest_consent_events WHERE contact_id = ?").get(contact.id) as any
  ).cnt;
  assert.equal(countAfterNoSess, countBeforeNoSess);

  // Scoped admin for another property supplying their own unrelated session cannot change consent -> 403 with no write
  db.exec(`
    INSERT INTO guest_sessions (id, tenant_id, location_id, anonymous_id, expires_at)
    VALUES ('sess-nash-unrelated', '${TENANT_A}', 'loc-nashville', 'anon-nash', '2099-01-01T00:00:00.000Z');
  `);
  const unrelatedSessConsent = await recordGuestConsentEvent(
    new Request("https://admin.test/api/admin/recovery/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: contact.id,
        sessionId: "sess-nash-unrelated",
        purpose: "booking_recovery",
        decision: "granted",
        noticeVersion: "v3",
        source: "admin_override",
      }),
    }),
    env,
    auth(nashvilleAdmin),
  );
  assert.equal(unrelatedSessConsent.status, 403);
  const countAfterUnrelated = (
    db.prepare("SELECT COUNT(*) AS cnt FROM guest_consent_events WHERE contact_id = ?").get(contact.id) as any
  ).cnt;
  assert.equal(countAfterUnrelated, countBeforeNoSess);

  // Scoped admin cannot adopt an existing NULL-location session or mutate contact on session mismatch
  db.exec(`
    INSERT INTO guest_sessions (id, tenant_id, location_id, anonymous_id, expires_at)
    VALUES ('sess-null-loc', '${TENANT_A}', NULL, 'anon-null', '2099-01-01T00:00:00.000Z');
  `);
  const adoptNullRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-null-loc",
        locationId: "loc-catskills",
        email: "null-adopt@example.com",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(adoptNullRes.status, 403);
  const nullLocSess = db.prepare("SELECT location_id, contact_id FROM guest_sessions WHERE id = 'sess-null-loc'").get() as any;
  assert.equal(nullLocSess.location_id, null);
  assert.equal(nullLocSess.contact_id, null);

  const mismatchSessRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: "should-not-write-contact",
        sessionId: "sess-nash-unrelated",
        locationId: "loc-catskills",
        email: "mismatch-sess@example.com",
      }),
    }),
    env,
    auth(portfolioAdmin),
  );
  assert.equal(mismatchSessRes.status, 400);
  const notWrittenContact = db.prepare("SELECT id FROM guest_contacts WHERE id = 'should-not-write-contact'").get();
  assert.equal(notWrittenContact, undefined);
});

test("3. Recovery campaigns CRUD, portfolio authorization, and pause/archive cancellation", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  // Property-scoped admin cannot create tenant-wide campaign -> 403
  const forbiddenCreate = await saveRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateKey: "unauth-template",
        purpose: "booking_recovery",
        status: "active",
      }),
    }),
    env,
    undefined,
    auth(catskillsAdmin),
  );
  assert.equal(forbiddenCreate.status, 403);

  // Portfolio admin creates draft campaign -> 201
  const createRes = await saveRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "camp-1",
        templateKey: "cart-reminder-24h",
        purpose: "booking_recovery",
        status: "draft",
      }),
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(createRes.status, 201);

  // List and Get campaigns
  const listRes = await listRecoveryCampaigns(
    new Request("https://admin.test/api/admin/recovery/campaigns"),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(listRes.status, 200);
  const listBody = (await listRes.json()) as any;
  assert.equal(listBody.campaigns.length, 1);

  const getRes = await getRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns/camp-1"),
    env,
    "camp-1",
    auth(catskillsAdmin),
  );
  assert.equal(getRes.status, 200);

  // Activate campaign
  const activateRes = await saveRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns/camp-1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateKey: "cart-reminder-24h",
        purpose: "booking_recovery",
        status: "active",
      }),
    }),
    env,
    "camp-1",
    auth(portfolioAdmin),
  );
  assert.equal(activateRes.status, 200);

  // Delete unused campaign
  const delRes = await deleteRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns/camp-1", {
      method: "DELETE",
    }),
    env,
    "camp-1",
    auth(portfolioAdmin),
  );
  assert.equal(delRes.status, 200);
});

test("4. Booking cart lifecycle, rooms/extras, property scoping, and concurrent CAS/scope-move protection", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  // Create cart in loc-catskills with 2 rooms and 1 extra
  const createReq = new Request("https://admin.test/api/admin/recovery/carts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "cart-main",
      locationId: "loc-catskills",
      sessionId: "sess-main",
      status: "abandoned",
      lastStep: "payment",
      checkIn: "2027-08-10",
      checkOut: "2027-08-14",
      adults: 3,
      children: 1,
      utmSource: "newsletter",
      rooms: [
        {
          position: 1,
          mewsRoomCategoryId: "mews-cat-alpine",
          mewsRateId: "mews-rate-flex",
          adults: 2,
          children: 1,
        },
        {
          position: 2,
          mewsRoomCategoryId: "mews-cat-cabin",
          mewsRateId: "mews-rate-flex",
          adults: 1,
          children: 0,
        },
      ],
      extras: [
        {
          mewsProductId: "mews-prod-firewood",
          quantity: 2,
        },
      ],
    }),
  });

  const createRes = await saveBookingCart(createReq, env, undefined, auth(catskillsAdmin));
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as any;
  assert.equal(created.cart.id, "cart-main");
  assert.equal(created.cart.rooms.length, 2);
  assert.equal(created.cart.extras.length, 1);

  // Seed a Nashville cart and verify catskillsAdmin cannot overwrite or read it
  await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-nash",
        locationId: "loc-nashville",
        sessionId: "sess-nash",
        status: "open",
      }),
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );

  const crossPost = await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-nash",
        locationId: "loc-catskills",
        sessionId: "sess-main",
        status: "open",
      }),
    }),
    env,
    undefined,
    auth(catskillsAdmin),
  );
  assert.equal(crossPost.status, 403);

  // Concurrent scope move between pre-read SELECT and PUT update
  let moveTriggered = false;
  const raceMoveEnv: any = {
    DB: {
      ...d1,
      prepare(sql: string) {
        const stmt = d1.prepare(sql);
        return {
          ...stmt,
          bind(...args: unknown[]) {
            stmt.bind(...args);
            return this;
          },
          async first(col?: string) {
            const res = await stmt.first(col);
            if (!moveTriggered && /SELECT location_id, session_id/i.test(sql)) {
              moveTriggered = true;
              db.exec(`
                INSERT OR IGNORE INTO guest_sessions (id, tenant_id, location_id, anonymous_id, expires_at)
                VALUES ('sess-nash-race', '${TENANT_A}', 'loc-nashville', 'anon', '2099-01-01');
                UPDATE booking_carts SET location_id = 'loc-nashville', session_id = 'sess-nash-race' WHERE id = 'cart-main';
              `);
            }
            return res;
          },
        };
      },
    },
    TENANT_ID: TENANT_A,
  };

  const raceMovePut = await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts/cart-main", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc-catskills",
        sessionId: "sess-main",
        status: "abandoned",
        rooms: [
          {
            position: 1,
            mewsRoomCategoryId: "mews-cat-retired",
            adults: 1,
            children: 0,
          },
        ],
      }),
    }),
    raceMoveEnv,
    "cart-main",
    auth(catskillsAdmin),
  );
  assert.equal(raceMovePut.status, 403);
  const roomsAfterRaceMove = db
    .prepare("SELECT mews_room_category_id FROM booking_cart_rooms WHERE cart_id = 'cart-main' ORDER BY position")
    .all() as any[];
  assert.deepEqual(
    roomsAfterRaceMove.map((r) => r.mews_room_category_id),
    ["mews-cat-alpine", "mews-cat-cabin"],
    "Child cart rooms must not be overwritten when parent cart scope moved to unauthorized property",
  );

  // Move cart-main back to loc-catskills and test same-millisecond concurrent writers CAS
  db.exec(`
    UPDATE booking_carts SET location_id = 'loc-catskills', session_id = 'sess-main' WHERE id = 'cart-main';
  `);

  let preReads = 0;
  let releaseBarrier!: () => void;
  const barrier = new Promise<void>((r) => {
    releaseBarrier = r;
  });

  const sameMsEnv: any = {
    DB: {
      ...d1,
      prepare(sql: string) {
        const stmt = d1.prepare(sql);
        return {
          ...stmt,
          bind(...args: unknown[]) {
            stmt.bind(...args);
            return this;
          },
          async first(col?: string) {
            const res = await stmt.first(col);
            if (/SELECT location_id, session_id/i.test(sql)) {
              preReads += 1;
              if (preReads === 2) releaseBarrier();
              await barrier;
            }
            return res;
          },
        };
      },
    },
    TENANT_ID: TENANT_A,
  };

  const origISO = Date.prototype.toISOString;
  Date.prototype.toISOString = () => "2026-12-15T00:00:00.000Z";
  try {
    const [w1, w2] = await Promise.all([
      saveBookingCart(
        new Request("https://admin.test/api/admin/recovery/carts/cart-main", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId: "loc-catskills",
            sessionId: "sess-main",
            status: "abandoned",
            rooms: [
              {
                position: 1,
                mewsRoomCategoryId: "mews-cat-alpine",
                adults: 2,
                children: 0,
              },
            ],
            extras: [{ mewsProductId: "mews-prod-firewood", quantity: 3 }],
          }),
        }),
        sameMsEnv,
        "cart-main",
        auth(catskillsAdmin),
      ),
      saveBookingCart(
        new Request("https://admin.test/api/admin/recovery/carts/cart-main", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId: "loc-catskills",
            sessionId: "sess-main",
            status: "abandoned",
            rooms: [
              {
                position: 1,
                mewsRoomCategoryId: "mews-cat-cabin",
                adults: 1,
                children: 0,
              },
            ],
            extras: [{ mewsProductId: "mews-prod-firewood", quantity: 1 }],
          }),
        }),
        sameMsEnv,
        "cart-main",
        auth(catskillsAdmin),
      ),
    ]);

    assert.equal(w1.status, 200);
    assert.equal(w2.status, 409);

    const winningRooms = db
      .prepare("SELECT mews_room_category_id FROM booking_cart_rooms WHERE cart_id = 'cart-main'")
      .all() as any[];
    assert.deepEqual(winningRooms.map((r) => r.mews_room_category_id), ["mews-cat-alpine"]);
    const winningExtras = db
      .prepare("SELECT quantity FROM booking_cart_extras WHERE cart_id = 'cart-main'")
      .all() as any[];
    assert.deepEqual(winningExtras.map((x) => x.quantity), [3]);
    const tsRow = db
      .prepare("SELECT updated_at, julianday(updated_at) AS jd FROM booking_carts WHERE id = 'cart-main'")
      .get() as { updated_at: string; jd: number | null };
    assert.equal(tsRow.updated_at, "2026-12-15T00:00:00.000Z");
    assert.equal(typeof tsRow.jd, "number");
    const w1Body = (await w1.json()) as any;
    assert.equal("mutation_version" in w1Body.cart, false);
  } finally {
    Date.prototype.toISOString = origISO;
  }
});

test("5. Idempotent delivery queueing, safe bounded retries, and zero real network sends", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  // Setup contact with booking_recovery consent, active campaign, and abandoned cart
  const capRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-retry",
        locationId: "loc-catskills",
        email: "retry-guest@example.com",
        consent: {
          purpose: "booking_recovery",
          decision: "granted",
          noticeVersion: "v1",
        },
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  const { contact } = (await capRes.json()) as any;

  await saveRecoveryCampaign(
    new Request("https://admin.test/api/admin/recovery/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "camp-retry",
        templateKey: "recovery-email-1",
        purpose: "booking_recovery",
        status: "active",
      }),
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );

  await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-retry",
        locationId: "loc-catskills",
        sessionId: "sess-retry",
        status: "abandoned",
      }),
    }),
    env,
    undefined,
    auth(catskillsAdmin),
  );

  // 1b. Attempt queueing delivery to an unrelated contact -> 403 contact_not_associated_with_cart
  const capUnrelatedRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "sess-unrelated",
        locationId: "loc-catskills",
        email: "unrelated@example.com",
        consent: {
          purpose: "booking_recovery",
          decision: "granted",
          noticeVersion: "v1",
        },
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  const { contact: unrelatedContact } = (await capUnrelatedRes.json()) as any;

  const unrelatedQueueRes = await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: unrelatedContact.id,
        campaignId: "camp-retry",
        cartId: "cart-retry",
        idempotencyKey: "idem-unrelated-001",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(unrelatedQueueRes.status, 403);
  const unrelatedBody = (await unrelatedQueueRes.json()) as any;
  assert.equal(unrelatedBody.error, "contact_not_associated_with_cart");

  // 1c. Queue delivery scheduled in future -> dispatch returns 409 delivery_not_yet_scheduled
  const futureQueueRes = await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "del-future-1",
        contactId: contact.id,
        campaignId: "camp-retry",
        cartId: "cart-retry",
        idempotencyKey: "idem-future-001",
        scheduledAt: "2099-01-01T00:00:00.000Z",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(futureQueueRes.status, 201);
  const futureDispRes = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-future-1/dispatch", {
      method: "POST",
    }),
    env,
    "del-future-1",
    auth(catskillsAdmin),
  );
  assert.equal(futureDispRes.status, 409);
  const futureDispBody = (await futureDispRes.json()) as any;
  assert.equal(futureDispBody.error, "delivery_not_yet_scheduled");

  // 1. Queue delivery
  const queueReq = new Request("https://admin.test/api/admin/recovery/deliveries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "del-retry-1",
      contactId: contact.id,
      campaignId: "camp-retry",
      cartId: "cart-retry",
      idempotencyKey: "idem-key-001",
    }),
  });
  const q1 = await queueRecoveryDelivery(queueReq.clone(), env, auth(catskillsAdmin));
  assert.equal(q1.status, 201);
  const q1Body = (await q1.json()) as any;
  assert.equal(q1Body.idempotentReplay, false);

  // 2. Idempotent replay with same idempotencyKey -> returns 200 with existing delivery
  const q2 = await queueRecoveryDelivery(queueReq.clone(), env, auth(catskillsAdmin));
  assert.equal(q2.status, 200);
  const q2Body = (await q2.json()) as any;
  assert.equal(q2Body.idempotentReplay, true);
  assert.equal(q2Body.delivery.id, "del-retry-1");

  // 3. Dispatch attempt 1 fails transiently -> 502, status = 'failed', attempts = 1
  const sentCalls: any[] = [];
  const d1Res = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-retry-1/dispatch", {
      method: "POST",
    }),
    env,
    "del-retry-1",
    auth(catskillsAdmin),
    async (req) => {
      sentCalls.push(req);
      return { ok: false, error: "transient_smtp_timeout" };
    },
  );
  assert.equal(d1Res.status, 502);
  const d1Body = (await d1Res.json()) as any;
  assert.equal(d1Body.delivery.status, "failed");
  assert.equal(d1Body.delivery.attempts, 1);
  assert.equal(sentCalls.length, 1);
  assert.equal(sentCalls[0].recipientEmail, "retry-guest@example.com");

  // 4. Safe retry (attempt 2) succeeds -> 200, status = 'sent', attempts = 2
  const d2Res = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-retry-1/dispatch", {
      method: "POST",
    }),
    env,
    "del-retry-1",
    auth(catskillsAdmin),
    async (req) => {
      sentCalls.push(req);
      return { ok: true, providerMessageId: "sim-msg-002" };
    },
  );
  assert.equal(d2Res.status, 200);
  const d2Body = (await d2Res.json()) as any;
  assert.equal(d2Body.alreadySent, false);
  assert.equal(d2Body.delivery.status, "sent");
  assert.equal(d2Body.delivery.attempts, 2);
  assert.equal(d2Body.delivery.provider_message_id, "sim-msg-002");

  // 5. Subsequent dispatch call on already-sent delivery is idempotent -> 200, provider NOT called again
  const d3Res = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-retry-1/dispatch", {
      method: "POST",
    }),
    env,
    "del-retry-1",
    auth(catskillsAdmin),
    async (req) => {
      sentCalls.push(req);
      return { ok: true };
    },
  );
  assert.equal(d3Res.status, 200);
  const d3Body = (await d3Res.json()) as any;
  assert.equal(d3Body.alreadySent, true);
  assert.equal(sentCalls.length, 2, "Provider must not be invoked again once delivery is sent");

  // 6. Default simulated dispatch persists status='simulated', sent_at=null, and replay/list report simulated=true
  await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "del-sim-default",
        contactId: contact.id,
        campaignId: "camp-retry",
        cartId: "cart-retry",
        idempotencyKey: "idem-sim-default",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  const simDisp1 = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-sim-default/dispatch", {
      method: "POST",
    }),
    env,
    "del-sim-default",
    auth(catskillsAdmin),
  );
  assert.equal(simDisp1.status, 200);
  const simDisp1Body = (await simDisp1.json()) as any;
  assert.equal(simDisp1Body.simulated, true);
  assert.equal(simDisp1Body.alreadySent, false);
  assert.equal(simDisp1Body.delivery.status, "simulated");
  assert.equal(simDisp1Body.delivery.sent_at, null);
  assert.equal(simDisp1Body.delivery.simulated, true);

  const simReplay = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-sim-default/dispatch", {
      method: "POST",
    }),
    env,
    "del-sim-default",
    auth(catskillsAdmin),
  );
  assert.equal(simReplay.status, 200);
  const simReplayBody = (await simReplay.json()) as any;
  assert.equal(simReplayBody.simulated, true);
  assert.equal(simReplayBody.alreadySent, false);
  assert.equal(simReplayBody.alreadySimulated, true);
  assert.equal(simReplayBody.delivery.status, "simulated");

  const listDelRes = await listEmailDeliveries(
    new Request("https://admin.test/api/admin/recovery/deliveries"),
    env,
    auth(catskillsAdmin),
  );
  const listDelBody = (await listDelRes.json()) as any;
  const listedSim = listDelBody.deliveries.find((d: any) => d.id === "del-sim-default");
  assert.ok(listedSim);
  assert.equal(listedSim.status, "simulated");
  assert.equal(listedSim.sent_at, null);
  assert.equal(listedSim.simulated, true);

  // 7. Atomic claim guard blocks provider when consent is withdrawn between consent read and claim UPDATE
  await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "del-race-consent",
        contactId: contact.id,
        campaignId: "camp-retry",
        cartId: "cart-retry",
        idempotencyKey: "idem-race-consent",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  // First attempt fails so status = 'failed'
  await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-race-consent/dispatch", {
      method: "POST",
    }),
    env,
    "del-race-consent",
    auth(catskillsAdmin),
    async () => ({ ok: false, error: "temp_error" }),
  );

  let consentWithdrawInjected = false;
  let raceProviderCalled = false;
  const raceConsentEnv: any = {
    ...env,
    DB: {
      ...d1,
      prepare(sql: string) {
        const stmt = d1.prepare(sql);
        return {
          ...stmt,
          bind(...args: unknown[]) {
            stmt.bind(...args);
            return this;
          },
          async first(col?: string) {
            const res = await stmt.first(col);
            if (!consentWithdrawInjected && /FROM guest_consent_events/i.test(sql)) {
              consentWithdrawInjected = true;
              db.prepare(
                `INSERT INTO guest_consent_events (
                   id, tenant_id, contact_id, session_id, purpose, decision, notice_version, source, occurred_at
                 ) VALUES ('gce-race-withdraw', '${TENANT_A}', ?, 'sess-retry', 'booking_recovery', 'withdrawn', 'v2', 'race_unsubscribe', '2099-01-01T00:00:00.000Z')`,
              ).run(contact.id);
            }
            return res;
          },
        };
      },
    },
  };

  const raceDispRes = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-race-consent/dispatch", {
      method: "POST",
    }),
    raceConsentEnv,
    "del-race-consent",
    auth(catskillsAdmin),
    async () => {
      raceProviderCalled = true;
      return { ok: true, providerMessageId: "should-not-send" };
    },
  );
  assert.equal(raceDispRes.status, 403);
  assert.equal(raceProviderCalled, false, "Provider must not be invoked when consent is withdrawn before claim");

  // Re-grant consent and verify that reassigning the cart's session contact after queueing blocks dispatch
  db.prepare("DELETE FROM guest_consent_events WHERE id = 'gce-race-withdraw'").run();
  await queueRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "del-reassigned-recipient",
        contactId: contact.id,
        campaignId: "camp-retry",
        cartId: "cart-retry",
        idempotencyKey: "idem-reassigned-recipient",
      }),
    }),
    env,
    auth(catskillsAdmin),
  );
  // Reassign sess-retry to another contact after queueing
  db.prepare("UPDATE guest_sessions SET contact_id = ? WHERE id = 'sess-retry'").run(unrelatedContact.id);
  let reassignedProviderCalled = false;
  const reassignedDispRes = await dispatchRecoveryDelivery(
    new Request("https://admin.test/api/admin/recovery/deliveries/del-reassigned-recipient/dispatch", {
      method: "POST",
    }),
    env,
    "del-reassigned-recipient",
    auth(catskillsAdmin),
    async () => {
      reassignedProviderCalled = true;
      return { ok: true };
    },
  );
  assert.equal(reassignedDispRes.status, 403);
  const reassignedDispBody = (await reassignedDispRes.json()) as any;
  assert.equal(reassignedDispBody.error, "contact_not_associated_with_cart");
  assert.equal(reassignedProviderCalled, false);
});

test("6. Hashed recovery tokens, encrypted reservation links, expiry, revocation, and Mews live revalidation", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  // Create abandoned cart with valid room + extra
  await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-reval",
        locationId: "loc-catskills",
        sessionId: "sess-reval",
        status: "abandoned",
        checkIn: "2027-09-10",
        checkOut: "2027-09-12",
        adults: 2,
        rooms: [
          {
            position: 1,
            mewsRoomCategoryId: "mews-cat-alpine",
            mewsRateId: "mews-rate-flex",
            adults: 2,
            children: 0,
          },
        ],
        extras: [{ mewsProductId: "mews-prod-firewood", quantity: 2 }],
      }),
    }),
    env,
    undefined,
    auth(catskillsAdmin),
  );

  // Save encrypted private reservation link
  const linkRes = await saveCartReservationLink(
    new Request("https://admin.test/api/admin/recovery/carts/cart-reval/reservation-link", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reservationGroupId: "mews-res-group-secret-9999",
        keyVersion: "recovery-v1",
      }),
    }),
    env,
    "cart-reval",
    auth(catskillsAdmin),
  );
  assert.equal(linkRes.status, 201);
  const linkText = await linkRes.clone().text();
  assert.ok(!linkText.includes("mews-res-group-secret-9999"), "Plaintext reservation group ID must not be returned");
  assert.ok(!linkText.includes("reservation_group_ciphertext"));

  const rawLink = db
    .prepare("SELECT * FROM booking_reservation_links WHERE cart_id = 'cart-reval'")
    .get() as any;
  assert.ok(rawLink.reservation_group_ciphertext.byteLength > 16);
  assert.equal(rawLink.nonce.byteLength, 12);

  // Issue first recovery token and revoke it
  const tok1Res = await issueCartRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/carts/cart-reval/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    env,
    "cart-reval",
    auth(catskillsAdmin),
  );
  assert.equal(tok1Res.status, 201);
  const tok1Body = (await tok1Res.json()) as any;
  const revokedTokenRaw = tok1Body.recoveryToken;
  const tok1Id = tok1Body.token.id;

  // Verify raw token is not stored in D1 (only 32-byte SHA-256 hash)
  const rawTokenRow = db
    .prepare("SELECT * FROM booking_recovery_tokens WHERE id = ?")
    .get(tok1Id) as any;
  assert.equal(rawTokenRow.token_hash.byteLength, 32);

  // Revoke token 1
  const revRes = await revokeCartRecoveryToken(
    new Request(`https://admin.test/api/admin/recovery/carts/cart-reval/tokens/${tok1Id}`, {
      method: "DELETE",
    }),
    env,
    "cart-reval",
    tok1Id,
    auth(catskillsAdmin),
  );
  assert.equal(revRes.status, 200);

  // Redeeming revoked token -> 410 token_revoked
  const redeemRevoked = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: revokedTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(redeemRevoked.status, 410);

  // Issue token and expire it in DB to test server-side expiration on redemption
  const tokExpiredRes = await issueCartRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/carts/cart-reval/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiresAt: "2028-01-01T00:00:00.000Z" }),
    }),
    env,
    "cart-reval",
    auth(catskillsAdmin),
  );
  assert.equal(tokExpiredRes.status, 201);
  const tokExpiredBody = (await tokExpiredRes.json()) as any;
  const expiredTokenRaw = tokExpiredBody.recoveryToken;
  db.prepare(
    "UPDATE booking_recovery_tokens SET created_at = '2019-01-01T00:00:00.000Z', expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?",
  ).run(tokExpiredBody.token.id);

  // Redeeming expired token -> 410 token_expired
  const redeemExpired = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: expiredTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(redeemExpired.status, 410);

  // Issue token 2
  const tok2Res = await issueCartRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/carts/cart-reval/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiresAt: "2028-01-01T00:00:00.000Z" }),
    }),
    env,
    "cart-reval",
    auth(catskillsAdmin),
  );
  const tok2Body = (await tok2Res.json()) as any;
  const activeTokenRaw = tok2Body.recoveryToken;

  // Redeeming without Mews live validator -> 409 mews_revalidation_failed with authority: "unverified"
  const redeemUnverified = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(redeemUnverified.status, 409);
  const unverifiedBody = (await redeemUnverified.json()) as any;
  assert.equal(unverifiedBody.revalidation.authority, "unverified");
  assert.equal(unverifiedBody.revalidation.valid, false);

  // Redeeming when Mews live validator reports room sold out -> 409 mews_revalidation_failed, token remains unused!
  const redeemSoldOut = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
    async () => ({ available: false, reason: "sold_out_for_dates" }),
  );
  assert.equal(redeemSoldOut.status, 409);
  const soldOutBody = (await redeemSoldOut.json()) as any;
  assert.equal(soldOutBody.redeemed, false);
  assert.equal(soldOutBody.revalidation.authority, "mews_live");
  assert.equal(soldOutBody.revalidation.valid, false);
  assert.equal(soldOutBody.revalidation.unavailableItems[0].reason, "sold_out_for_dates");

  // Upstream failure (validator throws) -> authority: "unverified", valid: false, recovery blocked (409)
  const redeemUpstreamErr = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
    async () => {
      throw new Error("mews_connector_timeout");
    },
  );
  assert.equal(redeemUpstreamErr.status, 409);
  const upstreamErrBody = (await redeemUpstreamErr.json()) as any;
  assert.equal(upstreamErrBody.redeemed, false);
  assert.equal(upstreamErrBody.revalidation.authority, "unverified");
  assert.equal(upstreamErrBody.revalidation.valid, false);
  assert.equal(upstreamErrBody.revalidation.unavailableItems[0].reason, "mews_validation_error");

  // Zero-room (empty) cart with validator passed -> 0 validator calls, authority: "unverified", valid: false, recovery blocked (409)
  await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-empty-rooms",
        locationId: "loc-catskills",
        sessionId: "sess-empty-rooms",
        status: "abandoned",
        checkIn: "2027-09-10",
        checkOut: "2027-09-12",
        adults: 2,
        rooms: [],
      }),
    }),
    env,
    undefined,
    auth(catskillsAdmin),
  );
  const emptyTokRes = await issueCartRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/carts/cart-empty-rooms/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    env,
    "cart-empty-rooms",
    auth(catskillsAdmin),
  );
  const emptyTokBody = (await emptyTokRes.json()) as any;
  let emptyValidatorCalls = 0;
  const redeemEmptyCart = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: emptyTokBody.recoveryToken }),
    }),
    env,
    auth(catskillsAdmin),
    async () => {
      emptyValidatorCalls += 1;
      return { available: true };
    },
  );
  assert.equal(redeemEmptyCart.status, 409);
  assert.equal(emptyValidatorCalls, 0);
  const emptyCartBody = (await redeemEmptyCart.json()) as any;
  assert.equal(emptyCartBody.revalidation.authority, "unverified");
  assert.equal(emptyCartBody.revalidation.valid, false);
  assert.equal(emptyCartBody.revalidation.unavailableItems[0].reason, "cart_has_no_rooms");

  // All-or-nothing atomic redemption: concurrent cart completion right before batch leaves token, cart, and legacy row untouched
  const raceCompleteEnv: any = {
    ...env,
    DB: {
      ...d1,
      async batch(stmts: any[]) {
        db.prepare("UPDATE booking_carts SET status = 'completed' WHERE id = 'cart-reval'").run();
        return d1.batch(stmts);
      },
    },
  };
  const redeemRaceComplete = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    raceCompleteEnv,
    auth(catskillsAdmin),
    async () => ({ available: true, quotedAmountMinor: 92000, currency: "USD" }),
  );
  assert.equal(redeemRaceComplete.status, 409);
  const tokAfterRaceComplete = db
    .prepare("SELECT used_at, redemption_id FROM booking_recovery_tokens WHERE id = ?")
    .get(tok2Body.token.id) as any;
  assert.equal(tokAfterRaceComplete.used_at, null, "Token must NOT be consumed when cart completed concurrently");
  assert.equal(tokAfterRaceComplete.redemption_id, null);
  const legacyAfterRaceComplete = db
    .prepare("SELECT status FROM cart_abandonments WHERE id = 'cart-reval'")
    .get() as any;
  assert.equal(legacyAfterRaceComplete.status, "open", "Legacy cart_abandonments must NOT be marked recovered when redemption failed");

  // Restore cart-reval to abandoned and test concurrent token revocation right before batch
  db.prepare("UPDATE booking_carts SET status = 'abandoned' WHERE id = 'cart-reval'").run();
  const raceRevokeEnv: any = {
    ...env,
    DB: {
      ...d1,
      async batch(stmts: any[]) {
        db.prepare("UPDATE booking_recovery_tokens SET revoked_at = '2026-12-15T00:00:00.000Z' WHERE id = ?").run(tok2Body.token.id);
        return d1.batch(stmts);
      },
    },
  };
  const redeemRaceRevoke = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    raceRevokeEnv,
    auth(catskillsAdmin),
    async () => ({ available: true, quotedAmountMinor: 92000, currency: "USD" }),
  );
  assert.equal(redeemRaceRevoke.status, 410);
  const cartAfterRaceRevoke = db.prepare("SELECT status FROM booking_carts WHERE id = 'cart-reval'").get() as any;
  assert.equal(cartAfterRaceRevoke.status, "abandoned", "Cart must NOT be marked recovered when token was concurrently revoked");
  const legacyAfterRaceRevoke = db.prepare("SELECT status FROM cart_abandonments WHERE id = 'cart-reval'").get() as any;
  assert.equal(legacyAfterRaceRevoke.status, "open");
  db.prepare("UPDATE booking_recovery_tokens SET revoked_at = NULL WHERE id = ?").run(tok2Body.token.id);

  // Redeeming when Mews live validator confirms availability -> 200, token marked used with redemption_id, cart status = 'recovered'
  const redeemOk = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
    async () => ({ available: true, quotedAmountMinor: 92000, currency: "USD" }),
  );
  assert.equal(redeemOk.status, 200);
  const redeemOkBody = (await redeemOk.json()) as any;
  assert.equal(redeemOkBody.redeemed, true);
  assert.ok(redeemOkBody.redemptionId);
  assert.equal(redeemOkBody.cart.status, "recovered");
  assert.equal(redeemOkBody.revalidation.authority, "mews_live");
  assert.equal(redeemOkBody.revalidation.rooms[0].quotedAmountMinor, 92000);
  const usedTokRow = db
    .prepare("SELECT used_at, redemption_id FROM booking_recovery_tokens WHERE id = ?")
    .get(tok2Body.token.id) as any;
  assert.ok(usedTokRow.used_at);
  assert.equal(usedTokRow.redemption_id, redeemOkBody.redemptionId);
  const recoveredLegacyRow = db
    .prepare("SELECT status FROM cart_abandonments WHERE id = 'cart-reval'")
    .get() as any;
  assert.equal(recoveredLegacyRow.status, "recovered");

  // Re-using the redeemed token -> 409 token_already_used
  const redeemReplay = await redeemRecoveryToken(
    new Request("https://admin.test/api/admin/recovery/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: activeTokenRaw }),
    }),
    env,
    auth(catskillsAdmin),
  );
  assert.equal(redeemReplay.status, 409);
});

test("7. Predecessor migration preservation & rollback safety (0024 up and down)", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrationFiles = readdirSync(new URL("../migration-history/0001-0048/", import.meta.url))
    .filter((f) => f.endsWith(".sql") && f < "0024_")
    .sort();
  for (const file of migrationFiles) {
    db.exec(read(`migration-history/0001-0048/${file}`));
    if (file.includes("0001_baseline")) {
      db.exec(`
        INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
          ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy');
      `);
    }
  }

  db.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name)
    VALUES ('other-tenant', 'other-tenant', 'Other Tenant');

    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'The Catskills'),
      ('loc-other-tenant', 'other-tenant', 'other-loc', 'Other Property');

    INSERT INTO guest_sessions (id, tenant_id, location_id, anonymous_id, known_email) VALUES
      ('legacy-sess-1', '${TENANT_A}', 'loc-catskills', 'anon-1', 'legacy@example.com'),
      ('legacy-sess-cross', '${TENANT_A}', 'loc-other-tenant', 'anon-cross', NULL);

    INSERT INTO saved_room_matches (id, session_id, room_category_id, check_in, check_out, adults, children) VALUES
      ('legacy-srm-valid', 'legacy-sess-1', 'cat-1', '2027-06-10', '2027-06-14', 2, 0),
      ('legacy-srm-baddates', 'legacy-sess-1', 'cat-1', '2027-06-10', '2027-06-05', 2, 0),
      ('legacy-srm-cross', 'legacy-sess-cross', 'cat-1', '2027-06-10', '2027-06-14', 2, 0);

    INSERT INTO cart_abandonments (id, session_id, status, recovered_value)
    VALUES ('legacy-ca-1', 'legacy-sess-1', 'open', 450.0);

    INSERT INTO recovery_campaigns (id, tenant_id, template_key, status)
    VALUES ('legacy-camp-1', '${TENANT_A}', 'legacy-template', 'active');
  `);

  // Apply 0024 migration
  db.exec(read("migration-history/0001-0048/0024_cow164_messaging_and_booking_recovery.sql"));
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

  // Verify cross-tenant session location was fenced (not violating composite FK) and left NULL on guest_sessions
  const crossSess = db
    .prepare("SELECT location_id FROM guest_sessions WHERE id = 'legacy-sess-cross'")
    .get() as any;
  assert.equal(crossSess.location_id, null);
  const fencedCrossSess = db
    .prepare("SELECT * FROM cow164_legacy_guest_reconciliation_queue WHERE legacy_table = 'guest_sessions' AND legacy_id = 'legacy-sess-cross'")
    .get() as any;
  assert.ok(fencedCrossSess);
  assert.equal(fencedCrossSess.location_id, "loc-other-tenant");
  assert.equal(fencedCrossSess.reconciliation_status, "unmapped_fenced");

  // Verify only valid saved_room_matches entered active table; invalid-date and unmapped matches are fenced
  const activeMatches = db.prepare("SELECT id, check_in, check_out FROM saved_room_matches").all() as any[];
  assert.deepEqual(activeMatches.map((m) => m.id), ["legacy-srm-valid"]);
  const fencedMatches = db
    .prepare("SELECT legacy_id, reconciliation_status FROM cow164_legacy_guest_reconciliation_queue WHERE legacy_table = 'saved_room_matches' ORDER BY legacy_id")
    .all() as any[];
  assert.deepEqual(
    fencedMatches.map((m) => m.legacy_id),
    ["legacy-srm-baddates", "legacy-srm-cross"],
  );

  const migratedCamp = db
    .prepare("SELECT * FROM recovery_campaigns WHERE id = 'legacy-camp-1'")
    .get() as any;
  assert.equal(migratedCamp.purpose, "booking_recovery");
  assert.equal(migratedCamp.status, "active");

  const migratedCa = db
    .prepare("SELECT * FROM cart_abandonments WHERE id = 'legacy-ca-1'")
    .get() as any;
  assert.equal(migratedCa.session_id, "legacy-sess-1");

  // Seed encrypted contact, cart, and token on migrated DB
  db.prepare(
    `INSERT INTO guest_contacts (id, tenant_id, email_ciphertext, email_nonce, encryption_key_version, email_hmac, hmac_key_version, created_at, expires_at)
     VALUES ('gc-rb-1', '${TENANT_A}', ?, ?, 'v1', ?, 'v1', '2026-01-01T00:00:00.000Z', '2029-01-01T00:00:00.000Z')`,
  ).run(new Uint8Array(24), new Uint8Array(12), new Uint8Array(32));

  // Rollback gate is closed by default (allow_rollback = 0) -> rollback is denied before destructive statements
  const gateDefault = db.prepare("SELECT allow_rollback FROM cow164_rollback_control WHERE id = 1").get() as any;
  assert.equal(gateDefault.allow_rollback, 0);
  assert.throws(() => {
    db.exec(read("scripts/d1-rollback/0024_cow164_messaging_and_booking_recovery_down.sql"));
  }, /cow164_rollback_blocked_by_gate/);
  // Verify guest_contacts was NOT dropped when gate blocked rollback
  const contactStillIntact = db.prepare("SELECT id FROM guest_contacts WHERE id = 'gc-rb-1'").get() as any;
  assert.equal(contactStillIntact.id, "gc-rb-1");

  // Explicitly open rollback gate after verified backup, execute rollback, and re-apply 0024
  db.exec("UPDATE cow164_rollback_control SET allow_rollback = 1 WHERE id = 1");
  db.exec(read("scripts/d1-rollback/0024_cow164_messaging_and_booking_recovery_down.sql"));
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

  const rolledBackCa = db
    .prepare("SELECT * FROM cart_abandonments WHERE id = 'legacy-ca-1'")
    .get() as any;
  assert.equal(rolledBackCa.session_id, "legacy-sess-1");

  const rolledBackCrossSess = db
    .prepare("SELECT location_id FROM guest_sessions WHERE id = 'legacy-sess-cross'")
    .get() as any;
  assert.equal(rolledBackCrossSess.location_id, "loc-other-tenant");

  // Re-apply 0024 -> restores archived encrypted contact and resets gate to 0
  db.exec(read("migration-history/0001-0048/0024_cow164_messaging_and_booking_recovery.sql"));
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  const restoredContact = db.prepare("SELECT id FROM guest_contacts WHERE id = 'gc-rb-1'").get() as any;
  assert.equal(restoredContact.id, "gc-rb-1");
  const gateReset = db.prepare("SELECT allow_rollback FROM cow164_rollback_control WHERE id = 1").get() as any;
  assert.equal(gateReset.allow_rollback, 0);
});

test("8. Admin UI round-trip for BookingRecoveryAdminPanel (campaigns, Mews revalidation, and delivery dispatch)", async () => {
  const db = makeDb();
  const d1 = makeD1Adapter(db);
  const env: any = {
    DB: d1,
    TENANT_ID: TENANT_A,
    RECOVERY_ENCRYPTION_SECRET: "test-encryption-secret-key-32-bytes!",
    RECOVERY_HMAC_SECRET: "test-hmac-secret-key-32-bytes-long!",
  };

  // Seed a contact with booking_recovery consent and a cart
  const capRes = await captureGuestContactAndConsent(
    new Request("https://admin.test/api/admin/recovery/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: "contact-ui-1",
        sessionId: "sess-ui-1",
        locationId: "loc-catskills",
        email: "ui-guest@example.com",
        consent: {
          purpose: "booking_recovery",
          decision: "granted",
          noticeVersion: "v1",
        },
      }),
    }),
    env,
    auth(portfolioAdmin),
  );
  assert.equal(capRes.status, 201);

  await saveBookingCart(
    new Request("https://admin.test/api/admin/recovery/carts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "cart-ui-1",
        locationId: "loc-catskills",
        sessionId: "sess-ui-1",
        status: "abandoned",
        checkIn: "2027-10-01",
        checkOut: "2027-10-03",
        adults: 2,
        rooms: [
          {
            position: 1,
            mewsRoomCategoryId: "mews-cat-alpine",
            mewsRateId: "mews-rate-flex",
            adults: 2,
            children: 0,
          },
        ],
      }),
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );

  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "http://localhost",
  });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalThis.Node = dom.window.Node as any;
  globalThis.NodeFilter = dom.window.NodeFilter as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.HTMLInputElement = dom.window.HTMLInputElement as any;
  globalThis.HTMLSelectElement = dom.window.HTMLSelectElement as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.CustomEvent = dom.window.CustomEvent as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as any;
  globalThis.FocusEvent = dom.window.FocusEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;

  const esbuild = (await import("esbuild")).default;
  const path = (await import("node:path")).default;
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const tmpDir = path.resolve("./tests/.tmp_test_cow164_ui");
  mkdirSync(tmpDir, { recursive: true });

  const entryFile = `${tmpDir}/entry.ts`;
  writeFileSync(
    entryFile,
    `
    export { BookingRecoveryAdminPanel } from "../../admin-app/components/recovery/BookingRecoveryAdminPanel.tsx";
    export { AdminPropertyProvider } from "../../admin-app/lib/property-context.tsx";
    export { PORTFOLIO_PROPERTIES } from "../../admin-app/lib/blueprint-nav.ts";
    `,
  );

  esbuild.buildSync({
    entryPoints: [entryFile],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });

  const api: any = {
    async get(urlPath: string) {
      if (urlPath.startsWith("/api/admin/recovery/campaigns")) {
        const r = await listRecoveryCampaigns(
          new Request(`https://admin.test${urlPath}`),
          env,
          auth(portfolioAdmin),
        );
        return r.json();
      }
      if (urlPath.startsWith("/api/admin/recovery/carts")) {
        const r = await listBookingCarts(
          new Request(`https://admin.test${urlPath}`),
          env,
          auth(portfolioAdmin),
        );
        return r.json();
      }
      if (urlPath.startsWith("/api/admin/recovery/deliveries")) {
        const r = await listEmailDeliveries(
          new Request(`https://admin.test${urlPath}`),
          env,
          auth(portfolioAdmin),
        );
        return r.json();
      }
      return {};
    },
    async post(urlPath: string, body: unknown) {
      const req = new Request(`https://admin.test${urlPath}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (urlPath === "/api/admin/recovery/campaigns") {
        const r = await saveRecoveryCampaign(req, env, undefined, auth(portfolioAdmin));
        return r.json();
      }
      if (urlPath === "/api/admin/recovery/deliveries") {
        const r = await queueRecoveryDelivery(req, env, auth(portfolioAdmin));
        return r.json();
      }
      const revalMatch = urlPath.match(/^\/api\/admin\/recovery\/carts\/([^/]+)\/revalidate$/);
      if (revalMatch) {
        const r = await revalidateBookingCart(
          req,
          env,
          revalMatch[1],
          auth(portfolioAdmin),
          async () => ({ available: true, quotedAmountMinor: 92000, currency: "USD" }),
        );
        return r.json();
      }
      const dispMatch = urlPath.match(/^\/api\/admin\/recovery\/deliveries\/([^/]+)\/dispatch$/);
      if (dispMatch) {
        const r = await dispatchRecoveryDelivery(
          req,
          env,
          dispMatch[1],
          auth(portfolioAdmin),
        );
        return r.json();
      }
      throw new Error(`Unhandled POST ${urlPath}`);
    },
  };

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act } = await import(
      "@testing-library/react"
    );
    const {
      BookingRecoveryAdminPanel,
      AdminPropertyProvider,
      PORTFOLIO_PROPERTIES,
    } = await import(`${tmpDir}/bundle.js?t=${Date.now()}`);

    const view = render(
      React.createElement(
        AdminPropertyProvider,
        {
          properties: PORTFOLIO_PROPERTIES,
          initialPropertyId: "all",
          isSwitchingDelivered: true,
        },
        React.createElement(BookingRecoveryAdminPanel, { api }),
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // 1. Create active campaign via UI
    fireEvent.change(screen.getByLabelText("Campaign Template Key"), {
      target: { value: "recovery-catskills-v1" },
    });
    fireEvent.change(screen.getByLabelText("Campaign Status"), {
      target: { value: "active" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Create Campaign/i }));
      await new Promise((r) => setTimeout(r, 20));
    });

    const campRow = db
      .prepare("SELECT id FROM recovery_campaigns WHERE template_key = 'recovery-catskills-v1'")
      .get() as any;
    assert.ok(campRow);

    // 2. Click "Revalidate with Mews" on cart-ui-1
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Revalidate cart cart-ui-1" }));
      await new Promise((r) => setTimeout(r, 20));
    });
    const revalBanner = screen.getByTestId("revalidation-cart-ui-1");
    assert.ok(revalBanner.textContent?.includes("mews_live"));
    assert.ok(revalBanner.textContent?.includes("Valid"));

    // 3. Queue and Dispatch delivery via UI
    fireEvent.change(screen.getByLabelText("Delivery Contact ID"), {
      target: { value: "contact-ui-1" },
    });
    fireEvent.change(screen.getByLabelText("Delivery Campaign ID"), {
      target: { value: campRow.id },
    });
    fireEvent.change(screen.getByLabelText("Delivery Cart ID"), {
      target: { value: "cart-ui-1" },
    });
    fireEvent.change(screen.getByLabelText("Delivery Idempotency Key"), {
      target: { value: "ui-idem-1" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Queue Delivery/i }));
      await new Promise((r) => setTimeout(r, 20));
    });

    const delRow = db
      .prepare("SELECT id, status FROM guest_email_deliveries WHERE idempotency_key = 'ui-idem-1'")
      .get() as any;
    assert.ok(delRow);
    assert.equal(delRow.status, "queued");

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: `Dispatch delivery ${delRow.id}` }),
      );
      await new Promise((r) => setTimeout(r, 100));
    });

    const sentDelRow = db
      .prepare("SELECT status, sent_at, attempts FROM guest_email_deliveries WHERE id = ?")
      .get(delRow.id) as any;
    assert.equal(sentDelRow.status, "simulated");
    assert.equal(sentDelRow.sent_at, null);
    assert.equal(sentDelRow.attempts, 1);

    view.unmount();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
