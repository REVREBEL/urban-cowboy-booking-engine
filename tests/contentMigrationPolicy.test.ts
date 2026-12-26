// COW-217 canonical D1 policy-language reads and fail-closed completeness.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { loadPolicyLanguageFromD1, policyLanguageRead } from "../worker/content-adapters.ts";
import type { Env } from "../worker/mews/_lib.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const TENANT = "contracts-fixture";
const LOCATION = "fixture-location";
const ITEM_ID = "policy-language-item";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const manifest = JSON.parse(read("migrations/manifest.json")) as { migrations: { file: string }[] };
  for (const migration of manifest.migrations) db.exec(read(`migrations/${migration.file}`));
  db.exec(read("tests/fixtures/d1-contracts-fixture.sql"));
  return db;
}

function d1(db: DatabaseSync): any {
  const statement = (sql: string, params: unknown[] = []): any => ({
    bind(...values: unknown[]) { return statement(sql, values); },
    async all() { return { results: db.prepare(sql).all(...params) }; },
    async first() { return db.prepare(sql).get(...params) ?? null; },
    async run() { return db.prepare(sql).run(...params); },
  });
  return { prepare: (sql: string) => statement(sql) };
}

const payload = {
  id: ITEM_ID,
  isDraft: "false",
  isArchived: "false",
  "refundable-language": "Free cancellation",
  "refundable-language-sub-title": "Full refund",
  "partially-refundable-language": "Deposit kept",
  "partially-refundable-language-sub-title": "Cancellation fee",
  "non-refundable-language": "Non refundable",
  "non-refundable-language-sub-title": "Stay locked",
  "at-time-of-booking": "Due today",
  "at-time-of-booking-sub-title": "Charged now",
  "next-due-date": "Final payment",
  "next-due-date-sub-title": "Balance due",
};

function seedPolicy(db: DatabaseSync, status: "published" | "draft", raw = JSON.stringify(payload)) {
  db.prepare(
    `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
     VALUES (?1, ?2, ?3, 'policy', 'policy-language', ?4, ?5)`,
  ).run(ITEM_ID, TENANT, LOCATION, status, "policy-revision");
  db.prepare(
    `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by)
     VALUES ('policy-revision', ?1, 1, ?2, 'test')`,
  ).run(ITEM_ID, raw);
}

const scope = { tenantId: TENANT, locationId: LOCATION };
function envFor(db?: D1Database): Env {
  return {
    DB: db,
    TENANT_ID: TENANT,
  } as Env;
}

test("published D1 policy rows normalize to the same PolicyLanguage shape", async () => {
  const db = makeDb();
  try {
    seedPolicy(db, "published");
    const result = await loadPolicyLanguageFromD1(d1(db) as D1Database, scope);
    assert.equal(result?.language.refundableLanguage, "Free cancellation");
    assert.equal(result?.language.refundableLanguageSubTitle, "Full refund");
    assert.equal(result?.language.nonRefundableLanguage, "Non refundable");
  } finally {
    db.close();
  }
});

test("draft, malformed, empty, partial and ambiguous rows are incomplete", async () => {
  const variants: Array<[string, "published" | "draft", string]> = [
    ["draft", "draft", JSON.stringify(payload)],
    ["malformed", "published", "{not json"],
    ["empty object", "published", "{}"],
    ["unrelated keys", "published", JSON.stringify({ unexpectedField: "x" })],
    ["partial copy", "published", JSON.stringify({ "refundable-language": "Only one" })],
  ];
  for (const [name, status, raw] of variants) {
    const db = makeDb();
    try {
      seedPolicy(db, status, raw);
      assert.equal(await loadPolicyLanguageFromD1(d1(db) as D1Database, scope), null, name);
    } finally {
      db.close();
    }
  }

  // Two published policies with no location query are ambiguous, so they must
  // not silently select one property's cancellation terms.
  const db = makeDb();
  try {
    for (const [id, location] of [
      ["policy-catskills", "fixture-location"],
      ["policy-denver", "second-location"],
    ] as const) {
      db.prepare(
        `INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id)
         VALUES (?1, ?2, ?3, 'policy', 'policy-language', 'published', ?4)`,
      ).run(id, TENANT, location, `${id}-r1`);
      db.prepare(
        `INSERT INTO content_revisions (id, content_item_id, revision, payload_json, created_by)
         VALUES (?1, ?2, 1, ?3, 'test')`,
      ).run(`${id}-r1`, id, JSON.stringify({ ...payload, "refundable-language": `Refund ${location}` }));
    }
    assert.equal(await loadPolicyLanguageFromD1(d1(db) as D1Database, { tenantId: TENANT }), null);
    const scoped = await loadPolicyLanguageFromD1(d1(db) as D1Database, {
      tenantId: TENANT,
      locationId: "second-location",
    });
    assert.equal(scoped?.language.refundableLanguage, "Refund second-location");
  } finally {
    db.close();
  }
});

test("guest route serves published D1 data without Webflow credentials", async () => {
  const db = makeDb();
  const originalFetch = globalThis.fetch;
  let webflowAttempts = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (/webflow\.com/i.test(String(input))) webflowAttempts += 1;
    throw new Error("unexpected external request");
  }) as typeof fetch;
  try {
    seedPolicy(db, "published");
    const response = await policyLanguageRead({
      request: new Request(`https://example.com/api/content/policy-language?location=${LOCATION}`),
      env: envFor(d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Content-Source"), "d1");
    const body = await response.json() as { language: Record<string, string> };
    assert.equal(body.language.refundableLanguage, "Free cancellation");
    assert.equal(webflowAttempts, 0);
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
  }
});

test("guest route fails explicitly when the canonical published D1 item is missing", async () => {
  const db = makeDb();
  try {
    const response = await policyLanguageRead({
      request: new Request(`https://example.com/api/content/policy-language?location=${LOCATION}`),
      env: envFor(d1(db) as D1Database),
      waitUntil: () => undefined,
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "d1_content_incomplete" });
  } finally {
    db.close();
  }
});
