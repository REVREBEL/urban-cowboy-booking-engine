// COW-166: Audit Log and Data Sync comprehensive test suite.
// Covers metadata redaction, read-only enforcement, tenant/property scoping,
// historical referents, stale/failure visibility, transactional authority
// boundaries, idempotent Mews reference sync, candidate schema compatibility,
// and UI panel rendering.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  redactAuditMetadata,
  sanitizeMewsReferencePayload,
} from "../src/types/audit-sync-contracts.ts";
import {
  getDataSyncStatus,
  listAuditLogs,
  triggerMewsReferenceSync,
} from "../worker/audit-sync.ts";

const TEAM = "cow166-test.cloudflareaccess.com";
const AUD = "cow166-aud";
const TENANT_A = "urban-cowboy";
const TENANT_B = "other-tenant";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const jwks = {
  keys: [{ kid: "cow166-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }],
};

let mockMewsResponse: { status: number; body: unknown } = {
  status: 200,
  body: {},
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
    return new Response(JSON.stringify(jwks), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  if (url.includes("/api/distributor/v1/configuration/get")) {
    return new Response(JSON.stringify(mockMewsResponse.body), {
      status: mockMewsResponse.status,
      headers: { "content-type": "application/json" },
    });
  }
  if (typeof originalFetch === "function") {
    return originalFetch(input as any, init);
  }
  return new Response("not found", { status: 404 });
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = originalFetch;
});

const b64u = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");

function signJwt(
  email: string,
  sub: string,
  groups: string[] = [],
  extraClaims: Record<string, unknown> = {},
): string {
  const header = { alg: "RS256", typ: "JWT", kid: "cow166-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub,
    email,
    groups,
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: now + 600,
    nbf: now - 60,
    ...extraClaims,
  };
  const signingInput = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${signingInput}.${b64u(sign("RSA-SHA256", Buffer.from(signingInput), privateKey))}`;
}

const portfolioAdminJwt = signJwt("portfolio-admin@urbancowboy.com", "sub-portfolio-admin", [
  "admins",
]);
const catskillsAdminJwt = signJwt(
  "catskills-admin@urbancowboy.com",
  "sub-catskills-admin",
  ["admins"],
  { properties: ["loc-catskills"] },
);
const catskillsEditorJwt = signJwt(
  "catskills-editor@urbancowboy.com",
  "sub-catskills-editor",
  ["admins"],
  { properties: ["loc-catskills"] },
);
const viewerJwt = signJwt("viewer@urbancowboy.com", "sub-viewer", []);

function makeD1Adapter(db: DatabaseSync): any {
  const prepare = (sql: string) => {
    let bound: unknown[] = [];
    const runStatement = () => {
      const stmt = db.prepare(sql);
      if (/\?\d+/.test(sql)) {
        const paramMap: Record<number, unknown> = {};
        bound.forEach((val, idx) => {
          paramMap[idx + 1] = val === undefined ? null : val;
        });
        return stmt.run(paramMap);
      }
      return stmt.run(...(bound as any[]));
    };
    const allStatement = () => {
      const stmt = db.prepare(sql);
      if (/\?\d+/.test(sql)) {
        const paramMap: Record<number, unknown> = {};
        bound.forEach((val, idx) => {
          paramMap[idx + 1] = val === undefined ? null : val;
        });
        return stmt.all(paramMap);
      }
      return stmt.all(...(bound as any[]));
    };
    return {
      bind(...args: unknown[]) {
        bound = args;
        return this;
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        const rows = allStatement() as Record<string, unknown>[];
        const first = rows[0] ?? null;
        if (!first) return null;
        if (col) return (first[col] as T) ?? null;
        return first as T;
      },
      async all<T = Record<string, unknown>>() {
        const results = allStatement() as T[];
        return { results, success: true };
      },
      async run() {
        const info = runStatement();
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
      _execSync() {
        return runStatement();
      },
    };
  };

  return {
    prepare,
    async batch(statements: Array<{ _execSync: () => unknown }>) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const out = statements.map((s) => s._execSync());
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

function createFixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");

  const migrationFiles = [
    "0001_baseline.sql",
    "0002_rate_card_theme_fields.sql",
    "0003_rate_geo_targets.sql",
    "0004_policy_and_mews_collections.sql",
    "0005_boolean_constraints.sql",
    "0023_cow163_users_access_guards.sql",
    "0029_system_administration.sql",
  ];
  for (const file of migrationFiles) {
    db.exec(readFileSync(new URL(`../migration-history/0001-0048/${file}`, import.meta.url), "utf8"));
  }

  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
      ('${TENANT_B}', 'other-tenant', 'Other Tenant');

    INSERT INTO locations (id, tenant_id, slug, name, time_zone, mews_hotel_id) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'Urban Cowboy Catskills', 'America/New_York', 'mews-hotel-catskills'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Urban Cowboy Nashville', 'America/Chicago', 'mews-hotel-nashville'),
      ('loc-foreign', '${TENANT_B}', 'foreign', 'Foreign Property', 'UTC', 'mews-hotel-foreign');

    INSERT INTO buildings (id, tenant_id, location_id, name, slug, sort_order) VALUES
      ('bldg-lodge', '${TENANT_A}', 'loc-catskills', 'Main Lodge', 'main-lodge', 1),
      ('bldg-manor', '${TENANT_A}', 'loc-nashville', 'Victorian Manor', 'victorian-manor', 1);

    INSERT INTO room_types (id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order) VALUES
      ('rt-alpine', '${TENANT_A}', 'loc-catskills', 'mews-cat-alpine', 'Alpine Suite', 'alpine-suite', 1),
      ('rt-parlor', '${TENANT_A}', 'loc-nashville', 'mews-cat-parlor', 'Parlor King', 'parlor-king', 1);

    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, status) VALUES
      ('rate-flex', '${TENANT_A}', 'loc-catskills', 'Flexible Rate', 'mews-rg-flex', 'published'),
      ('rate-nash', '${TENANT_A}', 'loc-nashville', 'Music City Rate', 'mews-rg-nash', 'published');

    INSERT INTO extras (id, tenant_id, name, mews_product_id, status, sort_order) VALUES
      ('ext-firewood', '${TENANT_A}', 'Firewood Bundle', 'mews-prod-firewood', 'published', 1);

    INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES
      ('${TENANT_A}', 'loc-catskills', 'ext-firewood');

    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status) VALUES
      ('ci-catskills-profile', '${TENANT_A}', 'loc-catskills', 'location_profile', 'catskills-profile', 'published'),
      ('ci-nashville-profile', '${TENANT_A}', 'loc-nashville', 'location_profile', 'nashville-profile', 'published');

    INSERT INTO users (id, tenant_id, auth_provider, external_subject, email, display_name, role, status, is_global) VALUES
      ('u-portfolio', '${TENANT_A}', 'cloudflare_access', 'sub-portfolio-admin', 'portfolio-admin@urbancowboy.com', 'Portfolio Admin', 'admin', 'active', 1),
      ('u-catskills-admin', '${TENANT_A}', 'cloudflare_access', 'sub-catskills-admin', 'catskills-admin@urbancowboy.com', 'Catskills Admin', 'admin', 'active', 0),
      ('u-catskills-editor', '${TENANT_A}', 'cloudflare_access', 'sub-catskills-editor', 'catskills-editor@urbancowboy.com', 'Catskills Editor', 'editor', 'active', 0),
      ('u-viewer', '${TENANT_A}', 'cloudflare_access', 'sub-viewer', 'viewer@urbancowboy.com', 'Viewer User', 'viewer', 'active', 1);

    INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES
      ('${TENANT_A}', 'u-catskills-admin', 'loc-catskills'),
      ('${TENANT_A}', 'u-catskills-editor', 'loc-catskills');
  `);

  const env: any = {
    DB: makeD1Adapter(db),
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS:
      "portfolio-admin@urbancowboy.com,catskills-admin@urbancowboy.com,catskills-editor@urbancowboy.com",
    PORTFOLIO_ADMIN_EMAILS: "portfolio-admin@urbancowboy.com",
    PROPERTY_GRANTS: JSON.stringify({
      "catskills-admin@urbancowboy.com": ["loc-catskills"],
      "catskills-editor@urbancowboy.com": ["loc-catskills"],
    }),
    TENANT_ID: TENANT_A,
    MEWS_BASE_URL: "https://api.mews.invalid",
    MEWS_CLIENT: "super-secret-mews-client-token",
    MEWS_HOTEL_ID: "mews-hotel-catskills",
    MEWS_CONFIG_ID: "cfg-catskills",
    MEWS_ADULT_AGE_CATEGORY_ID: "mews-age-adult",
    MEWS_CHILD_AGE_CATEGORY_ID: "mews-age-child",
  };

  return { db, env };
}

function makeReq(pathStr: string, jwt?: string, init?: RequestInit): Request {
  const headers = new Headers(init?.headers);
  if (jwt) headers.set("cf-access-jwt-assertion", jwt);
  return new Request(`https://admin.urbancowboy.invalid${pathStr}`, { ...init, headers });
}

// ============================================================================
// 1. Metadata Redaction & Payload Sanitization Unit Tests
// ============================================================================

test("1. redactAuditMetadata recursively strips secrets, tokens, crypto material, and PII while preserving safe fields", () => {
  const sampleJwt = [
    b64u('{"alg":"RS256","typ":"JWT"}'),
    b64u('{"sub":"123456"}'),
    b64u("signature-bytes"),
  ].join(".");
  const raw = JSON.stringify({
    reason: "Updated property permissions",
    revisionId: "rev-42",
    locationId: "loc-catskills",
    email: "guest@example.com",
    actor_email: "admin@urbancowboy.com",
    actor_sub: "sub-secret-id",
    external_subject: "sub-ext-99",
    clientSecret: "shh-secret-value",
    mews_client: "mews-client-token",
    authorization: "Bearer secret-bearer-token-12345",
    email_ciphertext: "deadbeef01020304",
    email_nonce: "010203040506",
    email_hmac: "abcdef1234567890",
    guestPhone: "+1 (555) 234-5678",
    noteWithEmbeddedJwt: `Token was ${sampleJwt} in debug`,
    noteWithEmbeddedEmail: "Contacted vip.guest@example.org yesterday",
    before: {
      role: "viewer",
      status: "invited",
      locations: ["loc-catskills"],
      apiKey: "nested-key-999",
    },
    after: {
      role: "editor",
      status: "active",
      locations: ["loc-catskills"],
      session_id: "sess-123",
    },
  });

  const res = redactAuditMetadata(raw);
  assert.equal(res.valid, true);
  assert.equal(res.redacted, true);

  // Preserved operational fields
  assert.equal(res.metadata.reason, "Updated property permissions");
  assert.equal(res.metadata.revisionId, "rev-42");
  assert.equal(res.metadata.locationId, "loc-catskills");
  assert.deepEqual((res.metadata.before as any).role, "viewer");
  assert.deepEqual((res.metadata.before as any).locations, ["loc-catskills"]);
  assert.deepEqual((res.metadata.after as any).role, "editor");
  assert.deepEqual((res.metadata.after as any).status, "active");

  // Redacted top-level & nested sensitive fields
  assert.equal(res.metadata.email, "[REDACTED]");
  assert.equal(res.metadata.actor_email, "[REDACTED]");
  assert.equal(res.metadata.actor_sub, "[REDACTED]");
  assert.equal(res.metadata.external_subject, "[REDACTED]");
  assert.equal(res.metadata.clientSecret, "[REDACTED]");
  assert.equal(res.metadata.mews_client, "[REDACTED]");
  assert.equal(res.metadata.authorization, "[REDACTED]");
  assert.equal(res.metadata.email_ciphertext, "[REDACTED]");
  assert.equal(res.metadata.email_nonce, "[REDACTED]");
  assert.equal(res.metadata.email_hmac, "[REDACTED]");
  assert.equal(res.metadata.guestPhone, "[REDACTED]");
  assert.equal(res.metadata.noteWithEmbeddedJwt, "[REDACTED]");
  assert.equal(res.metadata.noteWithEmbeddedEmail, "[REDACTED]");
  assert.equal((res.metadata.before as any).apiKey, "[REDACTED]");
  assert.equal((res.metadata.after as any).session_id, "[REDACTED]");

  // Malformed and non-object JSON fail closed
  const malformed = redactAuditMetadata("{not-valid-json");
  assert.equal(malformed.valid, false);
  assert.equal(malformed.redacted, true);
  assert.deepEqual(malformed.metadata, {});

  const arrayMeta = redactAuditMetadata('["secret"]');
  assert.equal(arrayMeta.valid, false);
  assert.equal(arrayMeta.redacted, true);
  assert.deepEqual(arrayMeta.metadata, {});
});

test("2. sanitizeMewsReferencePayload strips commercial prices, ARI fields, and credentials", () => {
  const sanitized = sanitizeMewsReferencePayload({
    name: "Firewood Bundle",
    chargingMode: "Once",
    alwaysIncluded: false,
    Prices: { USD: 45 },
    Pricing: { Discriminator: "Absolute", Value: { USD: { GrossValue: 45, NetValue: 40 } } },
    GrossValue: 45,
    Availability: 12,
    Restrictions: [{ MinNights: 2 }],
    Client: "secret-client-token",
    AccessToken: "secret-access-token",
  });

  assert.deepEqual(sanitized, {
    name: "Firewood Bundle",
    chargingMode: "Once",
    alwaysIncluded: false,
  });
});

// ============================================================================
// 2. Read-Only Audit Log API, Scoping, Redaction & Historical Referents
// ============================================================================

test("3. /api/admin/audit-logs enforces read-only GET, authentication, role, tenant, and property scoping", async () => {
  const { db, env } = createFixture();

  // Seed audit_logs across properties, deleted referents, and another tenant
  db.exec(`
    INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES
      ('aud-cat-1', '${TENANT_A}', 'catskills-admin@urbancowboy.com', 'draft_saved', 'content_item', 'ci-catskills-profile',
       '{"revisionId":"rev-1","clientSecret":"top-secret-123","guest_email":"guest@pii.example"}', '2026-12-15T10:00:00Z'),
      ('aud-cat-deleted', '${TENANT_A}', 'catskills-admin@urbancowboy.com', 'room_deleted', 'room_type', 'rt-deleted-historical',
       '{"locationId":"loc-catskills","reason":"seasonal retirement"}', '2026-12-15T11:00:00Z'),
      ('aud-nash-1', '${TENANT_A}', 'portfolio-admin@urbancowboy.com', 'content_published', 'content_item', 'ci-nashville-profile',
       '{"revisionId":"rev-2"}', '2026-12-15T12:00:00Z'),
      ('aud-global-1', '${TENANT_A}', 'portfolio-admin@urbancowboy.com', 'engine_option_updated', 'app_setting', 'booking.member_rates',
       '{"value":true}', '2026-12-15T13:00:00Z'),
      ('aud-foreign-1', '${TENANT_B}', 'foreign@other.com', 'draft_saved', 'location', 'loc-foreign',
       '{"note":"other tenant"}', '2026-12-15T14:00:00Z');
  `);

  // 1) Non-GET methods are rejected with 405 audit_log_read_only
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const res = await listAuditLogs(
      makeReq("/api/admin/audit-logs", portfolioAdminJwt, { method }),
      env,
    );
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("Allow"), "GET");
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, "audit_log_read_only");
  }

  // Verify worker/index.ts wires the routes
  const workerIndexSource = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(workerIndexSource.includes("listAuditLogs"));
  assert.ok(workerIndexSource.includes("triggerMewsReferenceSync"));
  assert.ok(workerIndexSource.includes("getDataSyncStatus"));

  // 2) Unauthenticated -> 401; Viewer -> 403; Cross-tenant ?tenant= -> 403
  assert.equal((await listAuditLogs(makeReq("/api/admin/audit-logs"), env)).status, 401);
  assert.equal(
    (await listAuditLogs(makeReq("/api/admin/audit-logs", viewerJwt), env)).status,
    403,
  );
  assert.equal(
    (
      await listAuditLogs(
        makeReq(`/api/admin/audit-logs?tenant=${TENANT_B}`, portfolioAdminJwt),
        env,
      )
    ).status,
    403,
  );

  // 3) Portfolio admin sees all TENANT_A entries (4 entries, never TENANT_B), newest first
  const portfolioRes = await listAuditLogs(
    makeReq("/api/admin/audit-logs", portfolioAdminJwt),
    env,
  );
  assert.equal(portfolioRes.status, 200);
  const portfolioPage = (await portfolioRes.json()) as any;
  assert.equal(portfolioPage.readOnly, true);
  assert.equal(portfolioPage.tenantId, TENANT_A);
  assert.deepEqual(
    portfolioPage.items.map((i: any) => i.id),
    ["aud-global-1", "aud-nash-1", "aud-cat-deleted", "aud-cat-1"],
  );

  // Verify redaction on aud-cat-1
  const catEntry = portfolioPage.items.find((i: any) => i.id === "aud-cat-1");
  assert.equal(catEntry.metadataRedacted, true);
  assert.equal(catEntry.metadata.revisionId, "rev-1");
  assert.equal(catEntry.metadata.clientSecret, "[REDACTED]");
  assert.equal(catEntry.metadata.guest_email, "[REDACTED]");
  assert.ok(catEntry.redactedKeys.includes("clientSecret"));
  assert.ok(catEntry.redactedKeys.includes("guest_email"));
  assert.equal(catEntry.locationId, "loc-catskills");
  assert.equal(catEntry.targetExists, true);

  // Verify historical referent preservation on aud-cat-deleted
  const deletedEntry = portfolioPage.items.find((i: any) => i.id === "aud-cat-deleted");
  assert.equal(deletedEntry.targetId, "rt-deleted-historical");
  assert.equal(deletedEntry.targetExists, false);
  assert.equal(deletedEntry.locationId, "loc-catskills");

  // 4) Property-scoped admin (loc-catskills) sees ONLY loc-catskills logs
  const propAdminRes = await listAuditLogs(
    makeReq("/api/admin/audit-logs", catskillsAdminJwt),
    env,
  );
  assert.equal(propAdminRes.status, 200);
  const propAdminPage = (await propAdminRes.json()) as any;
  assert.equal(propAdminPage.scope, "locations");
  assert.deepEqual(
    propAdminPage.items.map((i: any) => i.id),
    ["aud-cat-deleted", "aud-cat-1"],
  );

  // Property-scoped admin requesting out-of-scope location or portfolio "all" -> 403
  assert.equal(
    (
      await listAuditLogs(
        makeReq("/api/admin/audit-logs?location=loc-nashville", catskillsAdminJwt),
        env,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await listAuditLogs(
        makeReq("/api/admin/audit-logs?location=all", catskillsAdminJwt),
        env,
      )
    ).status,
    403,
  );

  // 5) Cursor pagination and filtering
  const page1Res = await listAuditLogs(
    makeReq("/api/admin/audit-logs?limit=2", portfolioAdminJwt),
    env,
  );
  const page1 = (await page1Res.json()) as any;
  assert.equal(page1.items.length, 2);
  assert.ok(page1.nextCursor);

  const page2Res = await listAuditLogs(
    makeReq(
      `/api/admin/audit-logs?limit=2&cursor=${encodeURIComponent(page1.nextCursor)}`,
      portfolioAdminJwt,
    ),
    env,
  );
  const page2 = (await page2Res.json()) as any;
  assert.deepEqual(
    page2.items.map((i: any) => i.id),
    ["aud-cat-deleted", "aud-cat-1"],
  );
  assert.equal(page2.nextCursor, null);
});

test("3b. /api/admin/audit-logs paginates sparse/interleaved property history across multiple scan batches without truncation", async () => {
  const { db, env } = createFixture();

  // Insert 3 Catskills events separated by 140 Nashville events so a single
  // internal batchSize (50) cannot reach all Catskills events in one SQL query.
  const insertStmt = db.prepare(
    "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES (?1, ?2, ?3, 'draft_saved', 'content_item', ?4, ?5, ?6)",
  );

  // Oldest Catskills event
  insertStmt.run(
    "cat-sparse-1",
    TENANT_A,
    "catskills-admin@urbancowboy.com",
    "ci-catskills-profile",
    '{"seq":1}',
    "2026-12-15T01:00:00.000Z",
  );

  // 70 Nashville events between cat-sparse-1 and cat-sparse-2
  for (let i = 1; i <= 70; i++) {
    const ts = new Date(Date.parse("2026-12-15T01:00:00.000Z") + i * 1000).toISOString();
    insertStmt.run(
      `nash-batch1-${String(i).padStart(3, "0")}`,
      TENANT_A,
      "portfolio-admin@urbancowboy.com",
      "ci-nashville-profile",
      `{"seq":${i}}`,
      ts,
    );
  }

  // Middle Catskills event
  insertStmt.run(
    "cat-sparse-2",
    TENANT_A,
    "catskills-admin@urbancowboy.com",
    "ci-catskills-profile",
    '{"seq":2}',
    "2026-12-15T02:00:00.000Z",
  );

  // 70 more Nashville events between cat-sparse-2 and cat-sparse-3
  for (let i = 1; i <= 70; i++) {
    const ts = new Date(Date.parse("2026-12-15T02:00:00.000Z") + i * 1000).toISOString();
    insertStmt.run(
      `nash-batch2-${String(i).padStart(3, "0")}`,
      TENANT_A,
      "portfolio-admin@urbancowboy.com",
      "ci-nashville-profile",
      `{"seq":${i}}`,
      ts,
    );
  }

  // Newest Catskills event
  insertStmt.run(
    "cat-sparse-3",
    TENANT_A,
    "catskills-admin@urbancowboy.com",
    "ci-catskills-profile",
    '{"seq":3}',
    "2026-12-15T03:00:00.000Z",
  );

  // Paginate with limit=1 as Catskills property admin
  const p1 = await (
    await listAuditLogs(makeReq("/api/admin/audit-logs?limit=1", catskillsAdminJwt), env)
  ).json();
  assert.deepEqual(
    p1.items.map((i: any) => i.id),
    ["cat-sparse-3"],
  );
  assert.equal(p1.nextCursor, "2026-12-15T03:00:00.000Z|cat-sparse-3");

  const p2 = await (
    await listAuditLogs(
      makeReq(
        `/api/admin/audit-logs?limit=1&cursor=${encodeURIComponent(p1.nextCursor)}`,
        catskillsAdminJwt,
      ),
      env,
    )
  ).json();
  assert.deepEqual(
    p2.items.map((i: any) => i.id),
    ["cat-sparse-2"],
  );
  assert.equal(p2.nextCursor, "2026-12-15T02:00:00.000Z|cat-sparse-2");

  const p3 = await (
    await listAuditLogs(
      makeReq(
        `/api/admin/audit-logs?limit=1&cursor=${encodeURIComponent(p2.nextCursor)}`,
        catskillsAdminJwt,
      ),
      env,
    )
  ).json();
  assert.deepEqual(
    p3.items.map((i: any) => i.id),
    ["cat-sparse-1"],
  );
  assert.equal(p3.nextCursor, null);
});

// ============================================================================
// 3. Data Sync Status, Stale/Failure Visibility & Idempotent Reference Sync
// ============================================================================

test("4. /api/admin/data-sync surfaces stale references, stale mappings, unsynced canonical drift, and failure visibility", async () => {
  const { db, env } = createFixture();

  const fortyEightHoursAgo = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();

  db.exec(`
    INSERT INTO mews_reference_sync (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at) VALUES
      ('sync-cat-hotel', '${TENANT_A}', 'loc-catskills', 'hotel', 'mews-hotel-catskills', '{"name":"Urban Cowboy Catskills"}', 'mews', '${fiveMinutesAgo}', '${fiveMinutesAgo}'),
      ('sync-cat-alpine-stale', '${TENANT_A}', 'loc-catskills', 'room_category', 'mews-cat-alpine', '{"name":"Alpine Suite"}', 'mews', '${fortyEightHoursAgo}', '${fortyEightHoursAgo}'),
      ('sync-cat-orphan-prod', '${TENANT_A}', 'loc-catskills', 'product', 'mews-prod-unlinked', '{"name":"Unlinked Add-On"}', 'mews', '${fiveMinutesAgo}', NULL),
      ('sync-nash-hotel', '${TENANT_A}', 'loc-nashville', 'hotel', 'mews-hotel-nashville', '{"name":"Urban Cowboy Nashville"}', 'mews', '${fiveMinutesAgo}', '${fiveMinutesAgo}');

    INSERT INTO mews_mappings (id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status, last_synced_at) VALUES
      ('map-alpine', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-cat-alpine', 'Alpine Suite', 'rt-alpine', 'Alpine Suite', 'stale', '${fortyEightHoursAgo}');

    INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES
      ('aud-sync-fail', '${TENANT_A}', 'catskills-admin@urbancowboy.com', 'mews_reference_sync_failed', 'mews_reference_sync', 'loc-catskills',
       '{"locationId":"loc-catskills","errorCode":"mews_upstream_failed","upstreamStatus":502}', '${fiveMinutesAgo}');
  `);

  // Catskills property admin queries data-sync status
  const res = await getDataSyncStatus(
    makeReq("/api/admin/data-sync?staleAfterHours=24", catskillsAdminJwt),
    env,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;

  assert.equal(body.transactionalAuthority, "mews");
  assert.equal(body.scope, "locations");
  assert.equal(body.caller.canTriggerSync, true);

  // Only Catskills references returned (nashville excluded)
  assert.equal(body.items.length, 3);
  assert.ok(body.items.every((i: any) => i.locationId === "loc-catskills"));

  // Check health states
  const hotelRef = body.items.find((i: any) => i.referenceId === "mews-hotel-catskills");
  assert.equal(hotelRef.healthState, "healthy");
  assert.equal(hotelRef.isStale, false);

  const alpineRef = body.items.find((i: any) => i.referenceId === "mews-cat-alpine");
  assert.equal(alpineRef.healthState, "stale");
  assert.equal(alpineRef.isStale, true);
  assert.ok(alpineRef.staleReasons.includes("sync_age_exceeded"));
  assert.ok(alpineRef.staleReasons.includes("mapping_marked_stale"));

  const orphanProd = body.items.find((i: any) => i.referenceId === "mews-prod-unlinked");
  assert.equal(orphanProd.healthState, "unreconciled");
  assert.ok(orphanProd.staleReasons.includes("unreconciled_reference"));

  // Check unsynced canonical drift (rate-flex and ext-firewood have no mews_reference_sync row yet)
  const driftIds = body.unsyncedCanonical.map((u: any) => u.entityId);
  assert.ok(driftIds.includes("rate-flex"));
  assert.ok(driftIds.includes("ext-firewood"));
  assert.ok(!driftIds.includes("rate-nash"), "Out-of-scope Nashville rate must not appear");

  // Check failure visibility in summary and recentSyncEvents
  assert.equal(body.summary.lastFailureCode, "mews_upstream_failed");
  assert.equal(body.summary.staleMappingsCount, 1);
  assert.equal(body.recentSyncEvents.length, 1);
  assert.equal(body.recentSyncEvents[0].action, "mews_reference_sync_failed");
});

test("4b. /api/admin/data-sync deduplicates paired row/audit failures, isolates stale mappings by type and property, and scans past other-property sync events", async () => {
  const { db, env } = createFixture();
  const recentIso = new Date(Date.now() - 5 * 60_000).toISOString();

  // Seed synced references for all Catskills canonical entities, with one row
  // carrying syncError AND a matching mews_reference_sync_failed audit event.
  db.exec(`
    INSERT INTO mews_reference_sync (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at) VALUES
      ('sync-cat-hotel', '${TENANT_A}', 'loc-catskills', 'hotel', 'mews-hotel-catskills', '{"name":"Catskills"}', 'mews', '${recentIso}', '${recentIso}'),
      ('sync-cat-alpine', '${TENANT_A}', 'loc-catskills', 'room_category', 'mews-cat-alpine', '{"name":"Alpine","syncError":"mews_upstream_failed","errorCode":"mews_upstream_failed"}', 'mews', '${recentIso}', '${recentIso}'),
      ('sync-cat-rate', '${TENANT_A}', 'loc-catskills', 'rate_group', 'mews-rg-flex', '{"name":"Flex Rate"}', 'mews', '${recentIso}', '${recentIso}'),
      ('sync-cat-extra', '${TENANT_A}', 'loc-catskills', 'product', 'mews-prod-firewood', '{"name":"Firewood"}', 'mews', '${recentIso}', '${recentIso}');

    -- Same-ID cross-type stale mapping in loc-catskills (room_type sharing mews_id with hotel)
    -- and same-ID cross-property stale mapping in loc-nashville (rate sharing mews_id with Catskills rate).
    INSERT INTO mews_mappings (id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status) VALUES
      ('map-cross-type', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-hotel-catskills', 'Wrong Type Collision', 'rt-alpine', 'Alpine Suite', 'stale'),
      ('map-cross-prop', '${TENANT_A}', 'loc-nashville', 'rate', 'mews-rg-flex', 'Wrong Property Collision', 'rate-nash', 'Music City Rate', 'stale');

    -- Paired failure audit event for loc-catskills
    INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES
      ('aud-cat-fail-1', '${TENANT_A}', 'catskills-admin@urbancowboy.com', 'mews_reference_sync_failed', 'mews_reference_sync', 'loc-catskills',
       '{"locationId":"loc-catskills","errorCode":"mews_upstream_failed"}', '2026-12-15T01:00:00.000Z');
  `);

  // Insert 65 newer Nashville sync audit events so a naive LIMIT 50 before
  // property filtering would miss aud-cat-fail-1.
  const auditStmt = db.prepare(
    "INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at) VALUES (?1, ?2, ?3, 'mews_reference_synced', 'mews_reference_sync', 'loc-nashville', ?4, ?5)",
  );
  for (let i = 1; i <= 65; i++) {
    const ts = new Date(Date.parse("2026-12-15T02:00:00.000Z") + i * 1000).toISOString();
    auditStmt.run(
      `aud-nash-sync-${String(i).padStart(3, "0")}`,
      TENANT_A,
      "portfolio-admin@urbancowboy.com",
      '{"locationId":"loc-nashville"}',
      ts,
    );
  }

  // Portfolio admin filtering by location=loc-catskills
  const res = await getDataSyncStatus(
    makeReq("/api/admin/data-sync?location=loc-catskills", portfolioAdminJwt),
    env,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;

  // 1) Paired failure (sync row + audit event) is counted once, not twice
  assert.equal(body.summary.failedCount, 1);

  // 2) Batched scan-cursor finds aud-cat-fail-1 past the 65 newer Nashville events
  assert.equal(body.recentSyncEvents.length, 1);
  assert.equal(body.recentSyncEvents[0].id, "aud-cat-fail-1");
  assert.equal(body.summary.lastFailureCode, "mews_upstream_failed");

  // 3) Same-ID cross-type and cross-property stale mappings do not false-positive unsyncedCanonical
  assert.deepEqual(body.unsyncedCanonical, []);
});

test("5. POST /api/admin/data-sync/mews-references enforces role/scope, rejects transactional ARI types, records failures, and executes idempotently", async () => {
  const { db, env } = createFixture();

  // Seed one pre-existing sync row with a custom id to verify id/created_at preservation
  db.exec(`
    INSERT INTO mews_reference_sync (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at, created_at)
    VALUES ('custom-hotel-sync-id', '${TENANT_A}', 'loc-catskills', 'hotel', 'mews-hotel-catskills', '{"name":"Old Name"}', 'mews', '2026-11-01T00:00:00Z', NULL, '2026-11-01T00:00:00Z');

    INSERT INTO mews_mappings (id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status) VALUES
      ('map-alpine', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-cat-alpine', 'Old Alpine Name', 'rt-alpine', 'Alpine Suite', 'stale'),
      ('map-removed', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-cat-removed', 'Removed Room', 'rt-alpine', 'Alpine Suite', 'mapped');
  `);

  // 1) Editor (canManageUsers = false) is rejected with 403 sync_requires_admin
  const editorAttempt = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsEditorJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(editorAttempt.status, 403);
  assert.equal(((await editorAttempt.json()) as any).error, "sync_requires_admin");

  // 2) Property admin attempting portfolio sync or another property is rejected with 403
  const propAdminPortfolioAttempt = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({}),
    }),
    env,
  );
  assert.equal(propAdminPortfolioAttempt.status, 403);

  const propAdminOtherLocAttempt = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: "loc-nashville" }),
    }),
    env,
  );
  assert.equal(propAdminOtherLocAttempt.status, 403);

  // 3) Forbidden transactional / ARI types are rejected with 400 transactional_authority_violation
  for (const forbiddenType of ["availability", "pricing", "reservation", "restriction", "ari"]) {
    const ariAttempt = await triggerMewsReferenceSync(
      makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
        method: "POST",
        body: JSON.stringify({
          locationId: "loc-catskills",
          referenceTypes: ["room_category", forbiddenType],
        }),
      }),
      env,
    );
    assert.equal(ariAttempt.status, 400);
    const ariBody = (await ariAttempt.json()) as any;
    assert.equal(ariBody.error, "transactional_authority_violation");
    assert.deepEqual(ariBody.forbiddenTypes, [forbiddenType]);
  }

  // 4) Upstream Mews failure returns 502, records failure audit, and leaves existing sync rows intact
  mockMewsResponse = { status: 503, body: { error: "upstream_down" } };
  const failedSyncRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(failedSyncRes.status, 502);
  const failedAuditRow = db
    .prepare("SELECT action, metadata_json FROM audit_logs WHERE action = 'mews_reference_sync_failed'")
    .get() as any;
  assert.ok(failedAuditRow);
  assert.equal(
    (
      db
        .prepare("SELECT payload_json FROM mews_reference_sync WHERE id = 'custom-hotel-sync-id'")
        .get() as any
    ).payload_json,
    '{"name":"Old Name"}',
  );

  // 5) Successful sync via existing Mews configuration/get distributor format
  mockMewsResponse = {
    status: 200,
    body: {
      CurrencyCode: "USD",
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-catskills",
            Name: { "en-US": "Urban Cowboy Catskills" },
            DefaultCurrencyCode: "USD",
            TimeZoneIdentifier: "America/New_York",
            Categories: [
              {
                Id: "mews-cat-alpine",
                Name: { "en-US": "Alpine Bathing Suite" },
                SpaceType: "Room",
                NormalBedCount: 2,
                ExtraBedCount: 0,
              },
            ],
            Products: [
              {
                Id: "mews-prod-firewood",
                Name: { "en-US": "Firewood Bundle" },
                ChargingMode: "Once",
                PostingMode: "Once",
                AlwaysIncluded: false,
                Prices: { USD: 45 },
                Pricing: {
                  Discriminator: "Absolute",
                  Value: { USD: { GrossValue: 45, NetValue: 40 } },
                },
              },
            ],
            RateGroups: [
              {
                Id: "mews-rg-flex",
                Name: { "en-US": "Flexible Direct Rate" },
                IsPrivate: false,
              },
            ],
          },
        },
      ],
    },
  };

  const run1 = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      headers: { "Idempotency-Key": "idem-sync-1" },
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(run1.status, 200);
  const run1Body = (await run1.json()) as any;
  assert.equal(run1Body.ok, true);
  assert.equal(run1Body.idempotentReplay, false);
  assert.equal(run1Body.transactionalAuthority, "mews");
  assert.equal(run1Body.counts.totalProcessed, 6); // hotel + room_category + product + rate_group + 2 age_categories
  assert.equal(run1Body.counts.insertedCount, 5);
  assert.equal(run1Body.counts.updatedCount, 1); // custom-hotel-sync-id updated
  assert.equal(run1Body.counts.staleMappingsCount, 1); // map-removed marked stale

  // Verify custom-hotel-sync-id preserved its id and original created_at
  const hotelRow = db
    .prepare("SELECT * FROM mews_reference_sync WHERE reference_type = 'hotel' AND reference_id = 'mews-hotel-catskills'")
    .get() as any;
  assert.equal(hotelRow.id, "custom-hotel-sync-id");
  assert.equal(hotelRow.created_at, "2026-11-01T00:00:00Z");
  assert.ok(hotelRow.reconciled_at);

  // Verify commercial prices were stripped from product payload_json
  const prodRow = db
    .prepare("SELECT payload_json FROM mews_reference_sync WHERE reference_type = 'product' AND reference_id = 'mews-prod-firewood'")
    .get() as any;
  const prodPayload = JSON.parse(prodRow.payload_json);
  assert.equal(prodPayload.name, "Firewood Bundle");
  assert.equal(prodPayload.Prices, undefined);
  assert.equal(prodPayload.Pricing, undefined);

  // Verify mews_mappings reconciliation: map-alpine -> mapped, map-removed -> stale
  const mapAlpine = db
    .prepare("SELECT mapping_status, mews_name FROM mews_mappings WHERE id = 'map-alpine'")
    .get() as any;
  assert.equal(mapAlpine.mapping_status, "mapped");
  assert.equal(mapAlpine.mews_name, "Alpine Bathing Suite");

  const mapRemoved = db
    .prepare("SELECT mapping_status FROM mews_mappings WHERE id = 'map-removed'")
    .get() as any;
  assert.equal(mapRemoved.mapping_status, "stale");

  // 6) Request idempotency replay with same Idempotency-Key returns same auditId and writes no new row
  const auditCountBeforeReplay = (
    db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'mews_reference_synced'").get() as any
  ).n;
  const replayRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      headers: { "Idempotency-Key": "idem-sync-1" },
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(replayRes.status, 200);
  const replayBody = (await replayRes.json()) as any;
  assert.equal(replayBody.idempotentReplay, true);
  assert.equal(replayBody.auditId, run1Body.auditId);
  const auditCountAfterReplay = (
    db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'mews_reference_synced'").get() as any
  ).n;
  assert.equal(auditCountAfterReplay, auditCountBeforeReplay);

  // Conflicting parameters with same Idempotency-Key -> 409 idempotency_key_conflict
  const conflictRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      headers: { "Idempotency-Key": "idem-sync-1" },
      body: JSON.stringify({ locationId: "loc-catskills", referenceTypes: ["hotel"] }),
    }),
    env,
  );
  assert.equal(conflictRes.status, 409);

  // 7) State idempotency: running a fresh sync without Idempotency-Key against identical catalog
  // creates 0 new rows and reports insertedCount=0, updatedCount=0, unchangedCount=6
  const syncRowCountBefore = (
    db.prepare("SELECT COUNT(*) AS n FROM mews_reference_sync").get() as any
  ).n;
  const run2 = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(run2.status, 200);
  const run2Body = (await run2.json()) as any;
  assert.equal(run2Body.counts.insertedCount, 0);
  assert.equal(run2Body.counts.updatedCount, 0);
  assert.equal(run2Body.counts.unchangedCount, 6);
  const syncRowCountAfter = (
    db.prepare("SELECT COUNT(*) AS n FROM mews_reference_sync").get() as any
  ).n;
  assert.equal(syncRowCountAfter, syncRowCountBefore);
});

test("5b. POST /api/admin/data-sync/mews-references rejects incomplete upstream payloads without retiring valid references and enforces mapping-type correspondence", async () => {
  const { db, env } = createFixture();
  const recentIso = new Date().toISOString();

  db.exec(`
    INSERT INTO mews_reference_sync (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at) VALUES
      ('sync-cat-hotel', '${TENANT_A}', 'loc-catskills', 'hotel', 'mews-hotel-catskills', '{"name":"Catskills"}', 'mews', '${recentIso}', '${recentIso}'),
      ('sync-cat-room', '${TENANT_A}', 'loc-catskills', 'room_category', 'mews-cat-alpine', '{"name":"Alpine Suite"}', 'mews', '${recentIso}', '${recentIso}'),
      ('sync-nash-hotel', '${TENANT_A}', 'loc-nashville', 'hotel', 'mews-hotel-nashville', '{"name":"Nashville"}', 'mews', '${recentIso}', '${recentIso}');

    -- Same-ID collision: a stale room_type mapping whose mews_id collides with the hotel reference ID,
    -- plus a valid mapped room_type mapping for mews-cat-alpine and a mapped location mapping for Nashville.
    INSERT INTO mews_mappings (id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status) VALUES
      ('map-collision-room', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-hotel-catskills', 'Collision Room', 'rt-alpine', 'Alpine Suite', 'stale'),
      ('map-valid-alpine', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-cat-alpine', 'Alpine Suite', 'rt-alpine', 'Alpine Suite', 'mapped'),
      ('map-nash-hotel', '${TENANT_A}', 'loc-nashville', 'location', 'mews-hotel-nashville', 'Nashville', 'loc-nashville', 'Nashville', 'mapped');
  `);

  // Case A: Upstream returns 200 OK with empty object `{}`
  mockMewsResponse = { status: 200, body: {} };
  const emptyRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(emptyRes.status, 502);
  const emptyBody = (await emptyRes.json()) as any;
  assert.equal(emptyBody.error, "mews_incomplete_response");
  assert.equal(emptyBody.reason, "missing_configurations");

  // Verify existing references and mappings are completely untouched (not retired or marked stale)
  const roomAfterEmpty = db
    .prepare("SELECT payload_json, reconciled_at FROM mews_reference_sync WHERE id = 'sync-cat-room'")
    .get() as any;
  assert.equal(JSON.parse(roomAfterEmpty.payload_json).status, undefined);
  assert.ok(roomAfterEmpty.reconciled_at);
  assert.equal(
    (db.prepare("SELECT mapping_status FROM mews_mappings WHERE id = 'map-valid-alpine'").get() as any)
      .mapping_status,
    "mapped",
  );

  // Case B: Upstream returns partial collections (Categories present, Products & RateGroups missing)
  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-catskills",
            Name: { "en-US": "Urban Cowboy Catskills" },
            Categories: [{ Id: "mews-cat-alpine", Name: { "en-US": "Alpine Suite" } }],
          },
        },
      ],
    },
  };
  const partialRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: "loc-catskills" }),
    }),
    env,
  );
  assert.equal(partialRes.status, 502);
  const partialBody = (await partialRes.json()) as any;
  assert.equal(partialBody.error, "mews_incomplete_response");
  assert.equal(partialBody.reason, "incomplete_reference_collections");
  assert.deepEqual(partialBody.missingCollections, ["product", "rate_group"]);

  // Case C: Missing requested-property configuration (requesting loc-nashville when only Catskills is in upstream)
  const missingPropRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({
        locationId: "loc-nashville",
        referenceTypes: ["hotel", "room_category"],
      }),
    }),
    env,
  );
  assert.equal(missingPropRes.status, 502);
  const missingPropBody = (await missingPropRes.json()) as any;
  assert.equal(missingPropBody.error, "mews_incomplete_response");
  assert.equal(missingPropBody.reason, "missing_requested_property_configuration");

  // Verify loc-nashville's existing reference was NOT retired
  const nashHotel = db
    .prepare("SELECT payload_json, reconciled_at FROM mews_reference_sync WHERE id = 'sync-nash-hotel'")
    .get() as any;
  assert.equal(JSON.parse(nashHotel.payload_json).status, undefined);
  assert.ok(nashHotel.reconciled_at);

  // Case D: Valid sync for ["hotel"] does NOT mark the colliding room_type mapping as mapped
  const hotelOnlySync = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", catskillsAdminJwt, {
      method: "POST",
      body: JSON.stringify({
        locationId: "loc-catskills",
        referenceTypes: ["hotel"],
      }),
    }),
    env,
  );
  assert.equal(hotelOnlySync.status, 200);
  const collisionMappingAfter = db
    .prepare("SELECT mapping_status, mews_name FROM mews_mappings WHERE id = 'map-collision-room'")
    .get() as any;
  assert.equal(collisionMappingAfter.mapping_status, "stale");
  assert.equal(collisionMappingAfter.mews_name, "Collision Room");

  // Case E: Portfolio-wide sync (locationId: null) across multiple properties with an unmapped configuration
  // must reject with 502 unmapped_property_configuration and leave all properties' references and mappings untouched.
  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-unmapped",
          Enterprise: {
            Id: "mews-hotel-unmapped",
            Name: { "en-US": "Unknown External Property" },
            Categories: [{ Id: "mews-cat-ext", Name: { "en-US": "External Room" } }],
            Products: [],
            RateGroups: [],
          },
        },
      ],
    },
  };
  const unmappedPortfolioRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: null }),
    }),
    env,
  );
  assert.equal(unmappedPortfolioRes.status, 502);
  const unmappedPortfolioBody = (await unmappedPortfolioRes.json()) as any;
  assert.equal(unmappedPortfolioBody.error, "mews_incomplete_response");
  assert.equal(unmappedPortfolioBody.reason, "unmapped_property_configuration");

  // Verify neither Catskills nor Nashville references were retired or mappings marked stale
  for (const syncId of ["sync-cat-hotel", "sync-cat-room", "sync-nash-hotel"]) {
    const row = db
      .prepare("SELECT payload_json, reconciled_at FROM mews_reference_sync WHERE id = ?")
      .get(syncId) as any;
    assert.notEqual(JSON.parse(row.payload_json).status, "retired");
    assert.ok(row.reconciled_at);
  }
  assert.equal(
    (db.prepare("SELECT mapping_status FROM mews_mappings WHERE id = 'map-valid-alpine'").get() as any)
      .mapping_status,
    "mapped",
  );
  assert.equal(
    (db.prepare("SELECT mapping_status FROM mews_mappings WHERE id = 'map-nash-hotel'").get() as any)
      .mapping_status,
    "mapped",
  );

  // Also test mixed portfolio payload (1 mapped Catskills config + 1 unmapped config) -> still rejected without retiring anything
  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-catskills",
            Name: { "en-US": "Urban Cowboy Catskills" },
            Categories: [{ Id: "mews-cat-alpine", Name: { "en-US": "Alpine Suite" } }],
            Products: [],
            RateGroups: [],
          },
        },
        {
          Id: "cfg-unmapped-2",
          Enterprise: {
            Id: "mews-hotel-unmapped-2",
            Name: { "en-US": "Second Unknown Property" },
            Categories: [],
            Products: [],
            RateGroups: [],
          },
        },
      ],
    },
  };
  const mixedPortfolioRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: null }),
    }),
    env,
  );
  assert.equal(mixedPortfolioRes.status, 502);
  const mixedPortfolioBody = (await mixedPortfolioRes.json()) as any;
  assert.equal(mixedPortfolioBody.reason, "unmapped_property_configuration");

  // And when portfolio sync includes only Catskills (valid mapped config, no unmapped configs),
  // Nashville's untouched property references/mappings remain active because syncedLocationIds only covers Catskills.
  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-catskills",
            Name: { "en-US": "Urban Cowboy Catskills" },
            Categories: [{ Id: "mews-cat-alpine", Name: { "en-US": "Alpine Suite" } }],
            Products: [],
            RateGroups: [],
          },
        },
      ],
    },
  };
  const catskillsOnlyPortfolioRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({ locationId: null }),
    }),
    env,
  );
  assert.equal(catskillsOnlyPortfolioRes.status, 200);
  const nashHotelAfterPortfolio = db
    .prepare("SELECT payload_json, reconciled_at FROM mews_reference_sync WHERE id = 'sync-nash-hotel'")
    .get() as any;
  assert.notEqual(JSON.parse(nashHotelAfterPortfolio.payload_json).status, "retired");
  assert.ok(nashHotelAfterPortfolio.reconciled_at);
  assert.equal(
    (db.prepare("SELECT mapping_status FROM mews_mappings WHERE id = 'map-nash-hotel'").get() as any)
      .mapping_status,
    "mapped",
  );
});

test("5c. Legacy Mews sync schema rejects cross-property reference identity collisions without moving existing rows", async () => {
  const { db, env } = createFixture();
  const syncedAt = "2026-12-16T12:00:00.000Z";

  db.prepare(
    "INSERT INTO mews_reference_sync (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system, synced_at, reconciled_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 'mews', ?, ?, ?)",
  ).run(
    "legacy-catskills-shared",
    TENANT_A,
    "loc-catskills",
    "room_category",
    "mews-room-shared",
    JSON.stringify({ name: "Catskills Room" }),
    syncedAt,
    syncedAt,
    syncedAt,
  );
  db.prepare(
    "INSERT INTO mews_mappings (id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    "legacy-nashville-map",
    TENANT_A,
    "loc-nashville",
    "room_type",
    "mews-room-shared",
    "Nashville Room",
    "rt-nashville",
    "Nashville Room",
    "stale",
  );

  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-nashville",
            Name: { "en-US": "Urban Cowboy Nashville" },
            Categories: [{ Id: "mews-room-shared", Name: { "en-US": "Nashville Room Updated" } }],
          },
        },
      ],
    },
  };

  const response = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({
        locationId: "loc-nashville",
        referenceTypes: ["room_category"],
      }),
    }),
    env,
  );

  assert.equal(response.status, 409);
  const body = (await response.json()) as any;
  assert.equal(body.error, "mews_reference_location_conflict");
  assert.equal(body.referenceType, "room_category");
  assert.equal(body.referenceId, "mews-room-shared");
  assert.equal(body.existingLocationId, "loc-catskills");
  assert.equal(body.incomingLocationId, "loc-nashville");

  const existing = db
    .prepare("SELECT location_id, payload_json, reconciled_at FROM mews_reference_sync WHERE id = ?")
    .get("legacy-catskills-shared") as any;
  assert.equal(existing.location_id, "loc-catskills");
  assert.deepEqual(JSON.parse(existing.payload_json), { name: "Catskills Room" });
  assert.equal(existing.reconciled_at, syncedAt);

  const mapping = db
    .prepare("SELECT mapping_status, mews_name FROM mews_mappings WHERE id = ?")
    .get("legacy-nashville-map") as any;
  assert.equal(mapping.mapping_status, "stale");
  assert.equal(mapping.mews_name, "Nashville Room");
});

test("6. Candidate v10/v12 mews_reference_sync schema compatibility", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE tenants (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
    CREATE TABLE locations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      time_zone TEXT NOT NULL DEFAULT 'America/New_York',
      mews_hotel_id TEXT,
      UNIQUE (tenant_id, id)
    );
    CREATE TABLE audit_logs (
      id TEXT PRIMARY KEY NOT NULL,
      tenant_id TEXT NOT NULL,
      actor TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      auth_provider TEXT NOT NULL DEFAULT 'cloudflare_access',
      external_subject TEXT NOT NULL,
      email TEXT NOT NULL,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'viewer',
      status TEXT NOT NULL DEFAULT 'active',
      is_global INTEGER NOT NULL DEFAULT 0,
      last_sign_in_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE user_locations (
      tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id, location_id)
    );
    CREATE TABLE mews_reference_sync (
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      tenant_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      reference_type TEXT NOT NULL CHECK(reference_type IN ('hotel','rate_group','rate','product','room_category','age_category','resource')),
      reference_id TEXT NOT NULL CHECK(length(trim(reference_id))>0),
      reference_name TEXT,
      source_updated_at TEXT,
      synced_at TEXT NOT NULL,
      reconciled_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
      PRIMARY KEY(tenant_id, location_id, reference_type, reference_id),
      FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id)
    );
    CREATE TABLE mews_mappings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      type TEXT NOT NULL,
      mews_id TEXT NOT NULL,
      mews_name TEXT NOT NULL,
      internal_id TEXT NOT NULL,
      internal_name TEXT NOT NULL,
      mapping_status TEXT NOT NULL DEFAULT 'mapped' CHECK(mapping_status IN ('mapped','stale')),
      last_synced_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(tenant_id, location_id, type, mews_id),
      FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id)
    );

    INSERT INTO tenants (id, slug, name) VALUES ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy');
    INSERT INTO locations (id, tenant_id, slug, name, mews_hotel_id) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'Urban Cowboy Catskills', 'mews-hotel-catskills'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Urban Cowboy Nashville', 'mews-hotel-nashville');
  `);

  db.exec(readFileSync(new URL("../migration-history/0001-0048/0029_system_administration.sql", import.meta.url), "utf8"));

  const env: any = {
    DB: makeD1Adapter(db),
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "portfolio-admin@urbancowboy.com",
    PORTFOLIO_ADMIN_EMAILS: "portfolio-admin@urbancowboy.com",
    TENANT_ID: TENANT_A,
    MEWS_BASE_URL: "https://api.mews.invalid",
    MEWS_CLIENT: "secret",
    MEWS_HOTEL_ID: "mews-hotel-catskills",
    MEWS_CONFIG_ID: "cfg-catskills",
  };

  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-catskills",
            Name: { "en-US": "Urban Cowboy Catskills" },
            Categories: [{ Id: "mews-cat-1", Name: { "en-US": "Suite 1" } }],
          },
        },
      ],
    },
  };

  const syncRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({
        locationId: "loc-catskills",
        referenceTypes: ["hotel", "room_category"],
      }),
    }),
    env,
  );
  assert.equal(syncRes.status, 200);

  const statusRes = await getDataSyncStatus(
    makeReq("/api/admin/data-sync?location=loc-catskills", portfolioAdminJwt),
    env,
  );
  assert.equal(statusRes.status, 200);
  const statusBody = (await statusRes.json()) as any;
  assert.equal(statusBody.items.length, 2);
  assert.ok(statusBody.items.some((i: any) => i.referenceName === "Urban Cowboy Catskills"));

  // Multi-property same-(reference_type, reference_id) regression test:
  // Seed both Catskills and Nashville with the same room_category Mews ID ("mews-cat-shared")
  // and corresponding mews_mappings rows in each property.
  const seedIso = new Date().toISOString();
  db.exec(`
    INSERT INTO mews_reference_sync (tenant_id, location_id, reference_type, reference_id, reference_name, synced_at, reconciled_at, status) VALUES
      ('${TENANT_A}', 'loc-catskills', 'room_category', 'mews-cat-shared', 'Shared Room Catskills', '${seedIso}', '${seedIso}', 'active'),
      ('${TENANT_A}', 'loc-nashville', 'hotel', 'mews-hotel-nashville', 'Urban Cowboy Nashville', '${seedIso}', '${seedIso}', 'active'),
      ('${TENANT_A}', 'loc-nashville', 'room_category', 'mews-cat-shared', 'Shared Room Nashville', '${seedIso}', '${seedIso}', 'active');

    INSERT INTO mews_mappings (id, tenant_id, location_id, type, mews_id, mews_name, internal_id, internal_name, mapping_status) VALUES
      ('map-cat-shared', '${TENANT_A}', 'loc-catskills', 'room_type', 'mews-cat-shared', 'Shared Room Catskills', 'rt-cat-shared', 'Catskills Shared', 'stale'),
      ('map-nash-shared', '${TENANT_A}', 'loc-nashville', 'room_type', 'mews-cat-shared', 'Shared Room Nashville', 'rt-nash-shared', 'Nashville Shared', 'mapped');
  `);

  // Upstream portfolio response has both properties, but "mews-cat-shared" is present ONLY in Catskills
  // and absent from Nashville.
  mockMewsResponse = {
    status: 200,
    body: {
      Configurations: [
        {
          Id: "cfg-catskills",
          Enterprise: {
            Id: "mews-hotel-catskills",
            Name: { "en-US": "Urban Cowboy Catskills" },
            Categories: [
              { Id: "mews-cat-1", Name: { "en-US": "Suite 1" } },
              { Id: "mews-cat-shared", Name: { "en-US": "Shared Room Catskills Updated" } },
            ],
          },
        },
        {
          Id: "cfg-nashville",
          Enterprise: {
            Id: "mews-hotel-nashville",
            Name: { "en-US": "Urban Cowboy Nashville" },
            Categories: [],
          },
        },
      ],
    },
  };

  const portfolioSyncRes = await triggerMewsReferenceSync(
    makeReq("/api/admin/data-sync/mews-references", portfolioAdminJwt, {
      method: "POST",
      body: JSON.stringify({
        locationId: null,
        referenceTypes: ["hotel", "room_category"],
      }),
    }),
    env,
  );
  assert.equal(portfolioSyncRes.status, 200);
  const portfolioSyncBody = (await portfolioSyncRes.json()) as any;
  assert.equal(portfolioSyncBody.counts.retiredCount, 1);

  // Catskills' mews-cat-shared row remains active with updated name, and its mapping is reconciled to 'mapped'
  const catSharedRow = db
    .prepare(
      "SELECT status, reference_name, reconciled_at FROM mews_reference_sync WHERE tenant_id = ? AND location_id = 'loc-catskills' AND reference_type = 'room_category' AND reference_id = 'mews-cat-shared'",
    )
    .get(TENANT_A) as any;
  assert.equal(catSharedRow.status, "active");
  assert.equal(catSharedRow.reference_name, "Shared Room Catskills Updated");
  assert.ok(catSharedRow.reconciled_at);

  const catSharedMap = db
    .prepare("SELECT mapping_status, mews_name FROM mews_mappings WHERE id = 'map-cat-shared'")
    .get() as any;
  assert.equal(catSharedMap.mapping_status, "mapped");
  assert.equal(catSharedMap.mews_name, "Shared Room Catskills Updated");

  // Nashville's mews-cat-shared row is retired and its mapping is marked 'stale'
  const nashSharedRow = db
    .prepare(
      "SELECT status, reconciled_at FROM mews_reference_sync WHERE tenant_id = ? AND location_id = 'loc-nashville' AND reference_type = 'room_category' AND reference_id = 'mews-cat-shared'",
    )
    .get(TENANT_A) as any;
  assert.equal(nashSharedRow.status, "retired");
  assert.equal(nashSharedRow.reconciled_at, null);

  const nashSharedMap = db
    .prepare("SELECT mapping_status FROM mews_mappings WHERE id = 'map-nash-shared'")
    .get() as any;
  assert.equal(nashSharedMap.mapping_status, "stale");
});

// ============================================================================
// 4. Interactive UI Component Verification (AuditLogPanel & DataSyncPanel)
// ============================================================================

test("7. AuditLogPanel and DataSyncPanel render scoped data, redaction notices, stale alerts, and trigger sync", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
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
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0) as unknown as number) as any;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;

  const esbuild = (await import("esbuild")).default;
  const tmpDir = "./tests/.tmp_test_cow166_ui";
  mkdirSync(tmpDir, { recursive: true });

  const entryFile = `${tmpDir}/entry.ts`;
  writeFileSync(
    entryFile,
    `
    export { AuditLogPanel } from "../../admin-app/components/audit-sync/AuditLogPanel.tsx";
    export { DataSyncPanel } from "../../admin-app/components/audit-sync/DataSyncPanel.tsx";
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

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act } = await import("@testing-library/react");
    const { AuditLogPanel, DataSyncPanel, AdminPropertyProvider, PORTFOLIO_PROPERTIES } =
      await import(new URL(`${tmpDir}/bundle.js`, "file://" + process.cwd() + "/").href);

    let syncPostCalls = 0;
    let cdnSyncPostCalls = 0;
    const mockApi: any = {
      async get(pathStr: string) {
        if (pathStr === "/api/admin/audit-logs") {
          return {
            tenantId: "urban-cowboy",
            scope: "locations",
            requestedLocationId: "catskills",
            readOnly: true,
            caller: {
              email: "catskills-admin@urbancowboy.com",
              directoryRole: "admin",
              authorizedLocations: ["catskills"],
            },
            filters: {
              actions: ["draft_saved", "user_role_changed"],
              targetTypes: ["content_item", "user"],
            },
            items: [
              {
                id: "aud-ui-1",
                tenantId: "urban-cowboy",
                actor: "catskills-admin@urbancowboy.com",
                action: "user_role_changed",
                targetType: "user",
                targetId: "u-deleted-1",
                targetLabel: null,
                targetExists: false,
                locationId: "catskills",
                locationName: "Urban Cowboy Catskills",
                createdAt: "2026-12-15T12:00:00Z",
                metadata: { reason: "Promoted to editor", email: "[REDACTED]" },
                metadataRedacted: true,
                redactedKeys: ["email"],
                metadataValid: true,
              },
            ],
            nextCursor: null,
          };
        }
        if (pathStr === "/api/admin/data-sync") {
          return {
            tenantId: "urban-cowboy",
            scope: "locations",
            requestedLocationId: "catskills",
            transactionalAuthority: "mews",
            caller: {
              email: "catskills-admin@urbancowboy.com",
              canTriggerSync: true,
              directoryRole: "admin",
              authorizedLocations: ["catskills"],
            },
            summary: {
              totalReferences: 2,
              healthyCount: 1,
              staleCount: 1,
              unreconciledCount: 0,
              failedCount: 0,
              staleMappingsCount: 1,
              unsyncedCanonicalCount: 1,
              staleThresholdHours: 24,
              lastSyncedAt: "2026-12-15T10:00:00Z",
              lastReconciledAt: "2026-12-15T10:00:00Z",
              lastFailureAt: "2026-12-15T09:00:00Z",
              lastFailureCode: "mews_upstream_failed",
            },
            items: [
              {
                id: "sync-ui-1",
                tenantId: "urban-cowboy",
                locationId: "catskills",
                locationName: "Urban Cowboy Catskills",
                referenceType: "room_category",
                referenceId: "mews-cat-alpine",
                referenceName: "Alpine Suite",
                sourceSystem: "mews",
                status: "active",
                healthState: "stale",
                isStale: true,
                isReconciled: true,
                staleReasons: ["sync_age_exceeded"],
                syncedAt: "2026-12-13T10:00:00Z",
                reconciledAt: "2026-12-13T10:00:00Z",
                sourceUpdatedAt: null,
                ageHours: 48,
                linkedEntity: { table: "room_types", id: "rt-alpine", name: "Alpine Suite" },
                payload: { name: "Alpine Suite" },
              },
            ],
            mappings: [],
            unsyncedCanonical: [],
            recentSyncEvents: [],
          };
        }
        return {};
      },
      async post(pathStr: string) {
        if (pathStr === "/api/admin/data-sync/mews-references") {
          syncPostCalls++;
          return {
            ok: true,
            syncedAt: "2026-12-15T12:30:00Z",
            idempotentReplay: false,
            counts: {
              totalProcessed: 4,
              insertedCount: 1,
              updatedCount: 1,
              unchangedCount: 2,
              reconciledCount: 4,
              retiredCount: 0,
              staleMappingsCount: 0,
            },
            auditId: "aud-sync-ui",
          };
        }
        if (pathStr === "/api/admin/data-sync/cdn-images") {
          cdnSyncPostCalls++;
          return {
            ok: true,
            provider: "squarespace",
            locationId: "catskills",
            storageProviderSetting: "squarespace",
            syncedAt: "2026-12-15T12:35:00Z",
            auditId: "aud-cdn-ui",
            counts: {
              totalProviderImages: 4,
              added: 1,
              updated: 1,
              unchanged: 1,
              missing: 1,
              failed: 0,
            },
            items: {
              added: [],
              updated: [],
              unchanged: [],
              missing: [
                {
                  providerId: "img-gone",
                  mediaAssetId: "sqsp-img-gone",
                  filename: "gone.jpg",
                  url: "https://images.squarespace-cdn.com/v1/600/gone.jpg",
                  status: "missing",
                  error: "not_in_provider_inventory",
                },
              ],
              failed: [],
            },
          };
        }
        return {};
      },
    };

    // 1. Render AuditLogPanel
    const auditRender = render(
      React.createElement(
        AdminPropertyProvider,
        {
          properties: PORTFOLIO_PROPERTIES,
          initialPropertyId: "catskills",
          isSwitchingDelivered: true,
        },
        React.createElement(AuditLogPanel, { api: mockApi }),
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.ok(screen.getByText(/Read-only System Ledger/i));
    assert.ok(screen.getAllByText("user_role_changed").length >= 1);
    assert.ok(screen.getAllByText(/Historical referent/i).length >= 1);
    assert.ok(screen.getByText(/Redacted: email/i));
    auditRender.unmount();

    // 2. Render DataSyncPanel and trigger sync
    const syncRender = render(
      React.createElement(
        AdminPropertyProvider,
        {
          properties: PORTFOLIO_PROPERTIES,
          initialPropertyId: "catskills",
          isSwitchingDelivered: true,
        },
        React.createElement(DataSyncPanel, { api: mockApi, canTriggerProp: true }),
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.ok(screen.getByText(/Mews Transactional Authority Preserved/i));
    assert.ok(screen.getByText(/Stale or Failed Reference Sync Detected/i));
    assert.ok(screen.getAllByText("Alpine Suite").length >= 1);

    const syncBtn = screen.getByRole("button", { name: /Sync Mews References/i });
    await act(async () => {
      fireEvent.click(syncBtn);
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(syncPostCalls, 1);
    assert.ok(screen.getByText(/Mews reference sync completed/i));

    const cdnSyncBtn = screen.getByRole("button", { name: /Sync CDN Images/i });
    await act(async () => {
      fireEvent.click(cdnSyncBtn);
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(cdnSyncPostCalls, 1);
    assert.ok(screen.getByText(/CDN image sync \(squarespace\) completed/i));
    assert.ok(screen.getByTestId("cdn-image-sync-result"));
    assert.ok(screen.getByText(/not_in_provider_inventory/));
    assert.ok(screen.getByText(/D1 records, editorial metadata and room\/property assignments were preserved/i));
    syncRender.unmount();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
