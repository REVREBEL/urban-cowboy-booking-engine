// COW-165 regression suite: migrations, currency uniqueness, unknown legacy
// currency handling, multi-day/multi-currency KPIs & derived trends, funnel
// timestamp boundaries, retention, SQL completeness, and AnalyticsPanel stale
// filter protection.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { analyticsSummary, type AnalyticsSummaryOptions } from "../worker/d1-analytics.ts";
import type { AnalyticsSummaryResponse } from "../src/shared/analytics.ts";

const root = new URL("../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");

const TEAM = "cow165-test.cloudflareaccess.com";
const AUD = "cow165-aud";
const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-tenant";
const CATS = "catskills";
const DENVER = "denver";
const FOREIGN_LOC = "foreign-loc";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const jwks = {
  keys: [{ kid: "cow165-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }],
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  if (String(input) === `https://${TEAM}/cdn-cgi/access/certs`) {
    return new Response(JSON.stringify(jwks), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return originalFetch(input as any, init);
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = originalFetch;
});

const b64u = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");

function makeJwt(email: string): string {
  const header = { alg: "RS256", typ: "JWT", kid: "cow165-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: `sub-${email}`,
    email,
    groups: [] as string[],
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: now + 600,
    nbf: now - 60,
  };
  const signingInput = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${signingInput}.${b64u(sign("RSA-SHA256", Buffer.from(signingInput), privateKey))}`;
}

const viewerJwt = makeJwt("viewer@example.com");

function req(path: string, jwt = viewerJwt): Request {
  return new Request(`https://example.com${path}`, {
    headers: { "cf-access-jwt-assertion": jwt },
  });
}

function makeMigratedFixture(preMigrationSql?: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const manifest = JSON.parse(read("migration-history/0001-0048/manifest.json")) as {
    migrations: Array<{ id: number; file: string }>;
  };

  for (const entry of manifest.migrations) {
    if (entry.id === 26 && preMigrationSql) {
      preMigrationSql(db);
    }
    db.exec(read(`migration-history/0001-0048/${entry.file}`));
  }

  db.exec(`
    INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
      ('${TENANT}', 'urban-cowboy', 'Urban Cowboy'),
      ('${OTHER_TENANT}', 'other-tenant', 'Other Tenant');
    INSERT OR IGNORE INTO locations (id, tenant_id, slug, name) VALUES
      ('${CATS}', '${TENANT}', 'catskills', 'Catskills'),
      ('${DENVER}', '${TENANT}', 'denver', 'Denver'),
      ('${FOREIGN_LOC}', '${OTHER_TENANT}', 'foreign', 'Foreign Property');
  `);

  const d1 = {
    prepare(sql: string) {
      let params: unknown[] = [];
      const stmt = {
        get sql() {
          return sql;
        },
        get params() {
          return params;
        },
        bind(...values: unknown[]) {
          params = values;
          return stmt;
        },
        async all() {
          return { results: db.prepare(sql).all(...(params as any[])), success: true };
        },
        async first() {
          return db.prepare(sql).get(...(params as any[])) ?? null;
        },
        async run() {
          db.prepare(sql).run(...(params as any[]));
          return { success: true };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ sql: string; params: unknown[] }>) {
      db.exec("BEGIN");
      try {
        for (const s of statements) db.prepare(s.sql).run(...(s.params as any[]));
        db.exec("COMMIT");
        return [];
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };

  const env = {
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "admin@example.com",
    PORTFOLIO_ADMIN_EMAILS: "admin@example.com,viewer@example.com",
    TENANT_ID: TENANT,
    DB: d1,
  } as any;

  const call = async (path: string, options?: AnalyticsSummaryOptions) => {
    const res = await analyticsSummary({ request: req(path), env, options });
    return { status: res.status, body: (await res.json()) as any };
  };

  return { db, env, call };
}

function metricOf(res: AnalyticsSummaryResponse, id: string) {
  const found = res.metrics.find((m) => m.id === id);
  assert.ok(found, `missing metric ${id}`);
  return found;
}

test("migration 0026 allows multiple currencies per property/day/metric and surfaces legacy '' money rows explicitly", async () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const f = makeMigratedFixture((db) => {
    db.exec(`
      INSERT INTO tenants (id, slug, name) VALUES ('${TENANT}', 'urban-cowboy', 'Urban Cowboy');
      INSERT INTO locations (id, tenant_id, slug, name) VALUES ('${CATS}', '${TENANT}', 'catskills', 'Catskills');
      INSERT INTO analytics_daily (id, tenant_id, location_id, day, metric, value)
      VALUES ('legacy-rev-1', '${TENANT}', '${CATS}', '2026-12-10', 'revenue', 450);
    `);
  });

  try {
    // 1. Legacy money row has '' currency and is surfaced explicitly instead of silently showing $0 USD.
    const legacyOnly = await f.call("/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=USD", { now });
    assert.equal(legacyOnly.status, 200);
    const legacyBody = legacyOnly.body as AnalyticsSummaryResponse;
    assert.equal(legacyBody.unknownCurrencyRows, 1);
    assert.equal(metricOf(legacyBody, "revenue").value, null);
    assert.equal(metricOf(legacyBody, "revenue").reason, "unknown_legacy_currency");
    assert.equal(metricOf(legacyBody, "adr").value, null);
    assert.equal(metricOf(legacyBody, "adr").reason, "unknown_legacy_currency");

    // 2. Composite UNIQUE key allows USD and EUR on the exact same non-null property/day/metric.
    const ins = f.db.prepare(
      "INSERT INTO analytics_daily (id, tenant_id, location_id, day, metric, currency, value) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    );
    ins.run("usd-rev", TENANT, CATS, "2026-12-11", "revenue", "USD", 300);
    ins.run("eur-rev", TENANT, CATS, "2026-12-11", "revenue", "EUR", 200);
    ins.run("usd-rn", TENANT, CATS, "2026-12-11", "room_nights", "USD", 1);
    ins.run("eur-rn", TENANT, CATS, "2026-12-11", "room_nights", "EUR", 1);

    // Duplicate (tenant_id, location_id, day, metric, currency) is rejected.
    assert.throws(() => {
      ins.run("dup-usd-rev", TENANT, CATS, "2026-12-11", "revenue", "USD", 999);
    }, /UNIQUE constraint failed/);

    // Lowercase or malformed currency codes are rejected by CHECK constraint.
    assert.throws(() => {
      ins.run("bad-curr", TENANT, CATS, "2026-12-11", "revenue", "usd", 100);
    }, /CHECK constraint failed/);

    // When verified USD rows exist alongside legacy '' rows, USD totals include only USD rows
    // while unknownCurrencyRows still reports the excluded legacy row.
    const mixed = await f.call("/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=USD", { now });
    assert.equal(mixed.status, 200);
    assert.equal(mixed.body.unknownCurrencyRows, 1);
    assert.equal(metricOf(mixed.body, "revenue").value, 300);
    assert.equal(metricOf(mixed.body, "adr").value, 300);
  } finally {
    f.db.close();
  }
});

test("multi-day, multi-currency KPIs and daily derived trends compute exact ADR and conversion ratios", async () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const f = makeMigratedFixture();
  try {
    const ins = f.db.prepare(
      "INSERT INTO analytics_daily (id, tenant_id, location_id, day, metric, currency, value) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    );
    // Day 1 (2026-12-10): Catskills USD 300 / 1 night, Denver EUR 200 / 1 night, 4 lookups, 1 booking
    ins.run("d1-rev-usd", TENANT, CATS, "2026-12-10", "revenue", "USD", 300);
    ins.run("d1-rn-usd", TENANT, CATS, "2026-12-10", "room_nights", "USD", 1);
    ins.run("d1-rev-eur", TENANT, DENVER, "2026-12-10", "revenue", "EUR", 200);
    ins.run("d1-rn-eur", TENANT, DENVER, "2026-12-10", "room_nights", "EUR", 1);
    ins.run("d1-lk", TENANT, CATS, "2026-12-10", "lookups", "", 4);
    ins.run("d1-bk", TENANT, CATS, "2026-12-10", "bookings", "", 1);

    // Day 2 (2026-12-11): Denver USD 500 / 3 nights, 6 lookups, 1 booking
    ins.run("d2-rev-usd", TENANT, DENVER, "2026-12-11", "revenue", "USD", 500);
    ins.run("d2-rn-usd", TENANT, DENVER, "2026-12-11", "room_nights", "USD", 3);
    ins.run("d2-lk", TENANT, DENVER, "2026-12-11", "lookups", "", 6);
    ins.run("d2-bk", TENANT, DENVER, "2026-12-11", "bookings", "", 1);

    // Day 3 (2026-12-12): no rows -> null series point

    // USD portfolio summary + ADR trend
    const usdAdr = await f.call(
      "/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=USD&metric=adr",
      { now },
    );
    assert.equal(usdAdr.status, 200);
    const usdBody = usdAdr.body as AnalyticsSummaryResponse;
    assert.equal(metricOf(usdBody, "revenue").value, 800);
    assert.equal(metricOf(usdBody, "bookings").value, 2);
    assert.equal(metricOf(usdBody, "lookups").value, 10);
    assert.equal(metricOf(usdBody, "room_nights").value, 5); // 1 USD + 1 EUR + 3 USD
    // Period ADR = (300 + 500) / (1 + 3) = 200 (NOT divided by EUR night, NOT average of daily ADRs)
    assert.equal(metricOf(usdBody, "adr").value, 200);
    // Period conversion_rate = 2 / 10 = 0.2 (20%)
    assert.equal(metricOf(usdBody, "conversion_rate").value, 0.2);

    assert.equal(usdBody.series.length, 3);
    assert.equal(usdBody.series[0]?.day, "2026-12-10");
    assert.equal(usdBody.series[0]?.value, 300);
    assert.equal(usdBody.series[1]?.day, "2026-12-11");
    assert.ok(Math.abs((usdBody.series[1]?.value ?? 0) - 500 / 3) < 1e-9);
    assert.equal(usdBody.series[2]?.day, "2026-12-12");
    assert.equal(usdBody.series[2]?.value, null);

    // Daily conversion_rate trend
    const convTrend = await f.call(
      "/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=USD&metric=conversion_rate",
      { now },
    );
    assert.equal(convTrend.status, 200);
    assert.equal(convTrend.body.series[0]?.value, 0.25); // 1 / 4
    assert.ok(Math.abs((convTrend.body.series[1]?.value ?? 0) - 1 / 6) < 1e-9);
    assert.equal(convTrend.body.series[2]?.value, null);

    // EUR portfolio summary
    const eurRes = await f.call(
      "/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=EUR&metric=adr",
      { now },
    );
    assert.equal(eurRes.status, 200);
    assert.equal(metricOf(eurRes.body, "revenue").value, 200);
    assert.equal(metricOf(eurRes.body, "adr").value, 200);
    assert.equal(eurRes.body.series[0]?.value, 200);
    assert.equal(eurRes.body.series[1]?.value, null);

    // GBP portfolio summary (no GBP data -> ADR must be null, never 0)
    const gbpRes = await f.call(
      "/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=GBP&metric=adr",
      { now },
    );
    assert.equal(gbpRes.status, 200);
    assert.equal(metricOf(gbpRes.body, "revenue").value, 0);
    assert.equal(metricOf(gbpRes.body, "adr").value, null);
    assert.equal(metricOf(gbpRes.body, "adr").reason, "no_room_nights_in_currency");
    assert.deepEqual(gbpRes.body.series.map((p: any) => p.value), [null, null, null]);

    // Property-scoped request (?location=catskills) isolates Catskills only
    const propRes = await f.call(
      `/api/analytics/summary?from=2026-12-10&to=2026-12-12&currency=USD&location=${CATS}`,
      { now },
    );
    assert.equal(propRes.status, 200);
    assert.equal(propRes.body.filters.locationId, CATS);
    assert.equal(metricOf(propRes.body, "revenue").value, 300);
    assert.equal(metricOf(propRes.body, "adr").value, 300);
    assert.equal(metricOf(propRes.body, "conversion_rate").value, 0.25);

    // Default no-query request succeeds with 30-day window and null ratios when empty days have 0 lookups
    const defaultRes = await f.call("/api/analytics/summary", { now });
    assert.equal(defaultRes.status, 200);
    assert.equal(defaultRes.body.filters.from, "2026-11-17");
    assert.equal(defaultRes.body.filters.to, "2026-12-16");
    assert.equal(defaultRes.body.filters.currency, "USD");
    assert.equal(defaultRes.body.seriesMetric, "revenue");
  } finally {
    f.db.close();
  }
});

test("funnel boundaries handle SQLite and ISO timestamps, retention cutoff, location ownership, and zero PII", async () => {
  const now = new Date("2026-12-16T12:00:00Z"); // 90-day cutoff = 2026-09-17
  const f = makeMigratedFixture();
  try {
    const insEvent = f.db.prepare(
      "INSERT INTO analytics_events (id, tenant_id, location_id, session_id, event_type, payload_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    );
    const insDaily = f.db.prepare(
      "INSERT INTO analytics_daily (id, tenant_id, location_id, day, metric, currency, value) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    );

    // Before start boundary (2026-12-09): excluded in both formats
    insEvent.run("e-pre-sql", TENANT, CATS, "s-pre-1", "lookup", '{"email":"secret@example.com"}', "2026-12-09 23:59:59");
    insEvent.run("e-pre-iso", TENANT, CATS, "s-pre-2", "lookup", null, "2026-12-09T23:59:59.999Z");

    // Exact start midnight (2026-12-10): included in both formats
    insEvent.run("e-start-sql", TENANT, CATS, "s-in-1", "lookup", '{"guest":"Jane"}', "2026-12-10 00:00:00");
    insEvent.run("e-start-iso", TENANT, CATS, "s-in-2", "lookup", null, "2026-12-10T00:00:00Z");
    // Duplicate session_id counted once per step
    insEvent.run("e-dup-sess", TENANT, CATS, "s-in-1", "lookup", null, "2026-12-10 12:00:00");

    // End-of-day on `to` (2026-12-12): included in both formats
    insEvent.run("e-end-sql", TENANT, DENVER, "s-in-3", "room_view", null, "2026-12-12 23:59:59");
    insEvent.run("e-end-iso", TENANT, DENVER, "s-in-4", "room_view", null, "2026-12-12T23:59:59.999Z");

    // Exact next-day midnight (2026-12-13): MUST BE EXCLUDED in SQLite, ISO, and millisecond formats
    insEvent.run("e-next-sql", TENANT, CATS, "s-next-1", "lookup", null, "2026-12-13 00:00:00");
    insEvent.run("e-next-ms", TENANT, CATS, "s-next-2", "lookup", null, "2026-12-13 00:00:00.000");
    insEvent.run("e-next-iso", TENANT, CATS, "s-next-3", "lookup", null, "2026-12-13T00:00:00Z");
    insEvent.run("e-next-isoms", TENANT, CATS, "s-next-4", "lookup", null, "2026-12-13T00:00:00.000Z");

    // Non-whitelisted event type: excluded
    insEvent.run("e-unknown", TENANT, CATS, "s-unk", "debug_pii_dump", '{"ssn":"123"}', "2026-12-11 10:00:00");

    // Cross-tenant & orphaned location references under TENANT: excluded from portfolio report
    insEvent.run("e-foreign-loc", TENANT, FOREIGN_LOC, "s-foreign", "booking_complete", null, "2026-12-11 10:00:00");
    insEvent.run("e-orphan-loc", TENANT, "orphan-loc", "s-orphan", "booking_complete", null, "2026-12-11 10:00:00");
    insDaily.run("d-foreign-loc", TENANT, FOREIGN_LOC, "2026-12-11", "revenue", "USD", 9999);
    insDaily.run("d-orphan-loc", TENANT, "orphan-loc", "2026-12-11", "revenue", "USD", 8888);

    const res = await f.call("/api/analytics/summary?from=2026-12-10&to=2026-12-12", { now });
    assert.equal(res.status, 200);
    const body = res.body as AnalyticsSummaryResponse;

    assert.equal(metricOf(body, "revenue").value, 0);
    assert.equal(metricOf(body, "conversion_rate").value, null);
    assert.equal(metricOf(body, "conversion_rate").reason, "no_lookups");

    const funnelByStep = Object.fromEntries(body.funnel.map((s) => [s.eventType, s.sessions]));
    assert.deepEqual(funnelByStep, {
      lookup: 2,
      room_view: 2,
      checkout_start: 0,
      booking_complete: 0,
    });

    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes("secret@example.com"));
    assert.ok(!serialized.includes("s-in-1"));
    assert.ok(!serialized.includes("debug_pii_dump"));

    // 90-day retention edge: 2026-09-16 (91 days ago) excluded; 2026-09-17 (90 days ago) included
    insDaily.run("d-expired", TENANT, CATS, "2026-09-16", "bookings", "", 50);
    insDaily.run("d-retained", TENANT, CATS, "2026-09-17", "bookings", "", 3);
    insEvent.run("e-expired", TENANT, CATS, "s-exp", "checkout_start", null, "2026-09-16 23:59:59");
    insEvent.run("e-retained", TENANT, CATS, "s-ret", "checkout_start", null, "2026-09-17 00:00:00");

    const retentionRes = await f.call("/api/analytics/summary?from=2026-09-16&to=2026-09-18", { now });
    assert.equal(retentionRes.status, 200);
    assert.equal(metricOf(retentionRes.body, "bookings").value, 3);
    assert.equal(retentionRes.body.series[0]?.day, "2026-09-17");
    const retFunnel = Object.fromEntries(
      (retentionRes.body as AnalyticsSummaryResponse).funnel.map((s) => [s.eventType, s.sessions]),
    );
    assert.equal(retFunnel.checkout_start, 1);
  } finally {
    f.db.close();
  }
});

test("SQL aggregation stays complete beyond raw items cap and explicitly rejects aggregate-group overflow", async () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const f = makeMigratedFixture();
  try {
    const insLoc = f.db.prepare("INSERT INTO locations (id, tenant_id, slug, name) VALUES (?1, ?2, ?3, ?4)");
    const insDaily = f.db.prepare(
      "INSERT INTO analytics_daily (id, tenant_id, location_id, day, metric, currency, value) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    );

    f.db.exec("BEGIN");
    for (let p = 1; p <= 12; p++) {
      const locId = `prop-${p}`;
      insLoc.run(locId, TENANT, locId, `Property ${p}`);
      for (let d = 1; d <= 10; d++) {
        const day = `2026-12-${String(d).padStart(2, "0")}`;
        insDaily.run(`rev-${p}-${d}`, TENANT, locId, day, "revenue", "USD", 100);
        insDaily.run(`rn-${p}-${d}`, TENANT, locId, day, "room_nights", "USD", 1);
      }
    }
    f.db.exec("COMMIT");

    // 12 properties * 10 days * 2 metrics = 240 raw rows; cap `maxItems` at 50
    const res = await f.call("/api/analytics/summary?from=2026-12-01&to=2026-12-10&currency=USD", {
      now,
      maxItems: 50,
    });
    assert.equal(res.status, 200);
    const body = res.body as AnalyticsSummaryResponse;
    assert.equal(body.items.length, 50);
    assert.equal(body.itemsTruncated, true);
    // Full SQL totals across all 240 rows: 120 * 100 = 12,000 revenue; 120 room nights; ADR = 100
    assert.equal(metricOf(body, "revenue").value, 12_000);
    assert.equal(metricOf(body, "room_nights").value, 120);
    assert.equal(metricOf(body, "adr").value, 100);
    assert.ok(body.series.every((pt) => pt.value === 1_200));

    // When SQL aggregate groups exceed `maxAggregateGroups`, fail closed with explicit error
    const overflow = await f.call("/api/analytics/summary?from=2026-12-01&to=2026-12-10&currency=USD", {
      now,
      maxAggregateGroups: 5, // 10 days * 2 metrics = 20 groups > 5
    });
    assert.equal(overflow.status, 422);
    assert.equal(overflow.body.error, "incomplete_report");
  } finally {
    f.db.close();
  }
});

test("AnalyticsPanel suppresses stale data while loading or after a failed currency/filter refresh", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "http://localhost",
    pretendToBeVisual: true,
  });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  for (const key of Object.getOwnPropertyNames(dom.window)) {
    if (!(key in globalThis) && key !== "undefined") {
      try {
        const val = (dom.window as any)[key];
        (globalThis as any)[key] = typeof val === "function" && /^[a-z]/.test(key) ? val.bind(dom.window) : val;
      } catch {
        // ignore read-only globals
      }
    }
  }
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;

  const path = (await import("node:path")).default;
  const esbuild = (await import("esbuild")).default;
  const tmpDir = "./tests/.tmp_test_analytics_panel";
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(`${tmpDir}/entry.ts`, `export { AnalyticsPanel } from "../../src/dashboard/AnalyticsPanel.tsx";\n`);
  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
    alias: { "@": path.resolve("src") },
  });

  try {
    const React = await import("react");
    const { render, screen, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
    const { pathToFileURL } = await import("node:url");
    const { AnalyticsPanel } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);

    let failEur = true;
    const api = {
      get: async (_url: string, params?: Record<string, string>) => {
        const curr = params?.currency ?? "USD";
        const from = params?.from ?? "2026-11-17";
        const to = params?.to ?? "2026-12-16";
        const metric = (params?.metric ?? "revenue") as any;
        if (curr === "EUR" && failEur) {
          throw new Error("Upstream analytics failure");
        }
        const amount = curr === "EUR" ? 210 : 345;
        return {
          filters: { from, to, currency: curr, locationId: null, retentionDays: 90 },
          metrics: [
            { id: "revenue", label: "Booking revenue", unit: "currency", value: amount },
            { id: "bookings", label: "Bookings", unit: "count", value: 2 },
            { id: "adr", label: "ADR", unit: "currency", value: amount / 2 },
            { id: "conversion_rate", label: "Conversion rate", unit: "percent", value: 0.2 },
          ],
          series: [{ day: to, value: amount }],
          seriesMetric: metric,
          funnel: [
            { eventType: "lookup", label: "Property lookup", sessions: 10 },
            { eventType: "room_view", label: "Room viewed", sessions: 6 },
            { eventType: "checkout_start", label: "Checkout started", sessions: 3 },
            { eventType: "booking_complete", label: "Booking completed", sessions: 2 },
          ],
          generatedAt: "2026-12-16T12:00:00.000Z",
          unknownCurrencyRows: curr === "USD" ? 1 : 0,
          itemsTruncated: false,
          items: [{ tenant_id: TENANT, location_id: CATS, day: to, metric: "revenue", currency: curr, value: amount }],
        } satisfies AnalyticsSummaryResponse;
      },
    };

    render(React.createElement(AnalyticsPanel, { api }));
    await screen.findByText("$345.00", {}, { timeout: 15_000 });
    assert.ok(screen.getByText(/1 historical monetary fact row without an ISO 4217 currency code/));

    // Switch USD -> EUR when EUR fails: must show ErrorPanel and NEVER format stale 345 as €345.00 or keep $345.00
    const currencyInput = screen.getByLabelText(/Currency/i) as HTMLInputElement;
    fireEvent.change(currencyInput, { target: { value: "EUR" } });

    await screen.findByText(/Upstream analytics failure/, {}, { timeout: 15_000 });
    assert.equal(screen.queryByText("€345.00"), null, "must never format stale USD figure as EUR");
    assert.equal(screen.queryByText("$345.00"), null, "must hide stale USD figure on failed filter refresh");

    // Retry EUR when healthy -> shows €210.00
    failEur = false;
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    await waitFor(() => {
      assert.ok(screen.getByText("€210.00"));
    }, { timeout: 15_000 });

    cleanup();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
