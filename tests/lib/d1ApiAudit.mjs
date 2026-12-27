// Shared helpers for the COW-215 D1 read/mutation audit.
//
// The COW-214 route audit runs every operation against an isolated copy of the
// migrated template database and discards it, so it only proves dispatch and
// response shape. These helpers keep the same migrated database open so a
// write, an independent read-back request and direct SQL inspection all observe
// the same canonical D1 state.

import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dispatchRequest, ensureTemplateDb, inventoryOperations, responseShape } from "./apiRouteAudit.mjs";
import { expectedOutcome, EXPECTED_FAILURES, specFor } from "./apiRouteCatalog.mjs";

/** Tables whose writes are side-effect bookkeeping rather than domain state. */
export const BOOKKEEPING_TABLES = new Set([
  "audit_logs",
  "d1_migrations",
  "migration_history",
  // Trigger-incremented registry counter: any write touching amenities,
  // icons, room amenities or content items bumps it, including no-op updates.
  "amenity_registry_revisions",
]);

/**
 * Open a fresh copy of the migrated, seeded template database and run `fn`.
 * `fn` receives { db, dispatch } where dispatch(spec) reuses the same DB.
 */
export async function withAuditDatabase(fn) {
  const template = ensureTemplateDb();
  const dir = mkdtempSync(join(tmpdir(), "cow215-run-"));
  const dbPath = join(dir, "db.sqlite");
  copyFileSync(template, dbPath);
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON");
  try {
    const dispatch = (spec, envOptions) => dispatchRequest(db, spec, envOptions);
    return await fn({ db, dispatch, dbPath });
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Return the set of user table names in the database. */
export function listTables(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => row.name);
}

/** Capture every row of every user table keyed by table name. */
export function snapshotDatabase(db) {
  const snapshot = new Map();
  for (const table of listTables(db)) {
    const rows = db.prepare(`SELECT * FROM "${table}"`).all();
    snapshot.set(table, rows.map((row) => JSON.stringify(row)));
  }
  return snapshot;
}

/**
 * Compare two database snapshots and return the changed tables with row counts.
 * A table is changed when its serialized row multiset differs.
 */
export function diffDatabase(before, after) {
  const changed = new Map();
  const tables = new Set([...before.keys(), ...after.keys()]);
  for (const table of [...tables].sort()) {
    const beforeRows = before.get(table) ?? [];
    const afterRows = after.get(table) ?? [];
    if (beforeRows.length === afterRows.length && beforeRows.every((row, index) => row === afterRows[index])) {
      continue;
    }
    const beforeCounts = countRows(beforeRows);
    const afterCounts = countRows(afterRows);
    let added = 0;
    let removed = 0;
    for (const [row, count] of afterCounts) {
      const prior = beforeCounts.get(row) ?? 0;
      if (prior < count) added += count - prior;
    }
    for (const [row, count] of beforeCounts) {
      const next = afterCounts.get(row) ?? 0;
      if (next < count) removed += count - next;
    }
    changed.set(table, {
      beforeRows: beforeRows.length,
      afterRows: afterRows.length,
      added,
      removed,
      delta: afterRows.length - beforeRows.length,
    });
  }
  return changed;
}

/** Domain-state table changes, ignoring audit/migration bookkeeping. */
export function domainChanges(diff) {
  return new Map([...diff].filter(([table]) => !BOOKKEEPING_TABLES.has(table)));
}

/** Volatile fields that change on any touch and must not prove a mutation occurred. */
const VOLATILE_READBACK_KEYS = new Set(["updated_at", "updatedAt"]);

/** Stable read-back signature: JSON with volatile touch timestamps removed. */
function readbackSignature(value) {
  if (Array.isArray(value)) return value.map((entry) => readbackSignature(entry));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !VOLATILE_READBACK_KEYS.has(key))
        .map(([key, child]) => [key, readbackSignature(child)]),
    );
  }
  return value;
}

function countRows(rows) {
  const counts = new Map();
  for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1);
  return counts;
}

/** Query a single table for rows matching a WHERE clause. */
export function queryRows(db, table, where = "1 = 1", params = []) {
  return db.prepare(`SELECT * FROM "${table}" WHERE ${where}`).all(...params);
}

// ---------------------------------------------------------------------------
// COW-215 audit runner
// ---------------------------------------------------------------------------

/**
 * Writes that intentionally do not persist canonical D1 domain rows. Everything
 * else must change at least one non-bookkeeping table.
 */
export const NON_PERSISTING_WRITES = {
  "POST /api/admin/icons/check": "read-only duplicate/preview check",
  "POST /api/content/events/preview": "read-only occurrence preview",
  "POST /api/admin/recovery/carts/{cartId}/revalidate": "external Mews revalidation; D1 changed only on successful refresh (COW-217)",
  "POST /api/admin/recovery/redeem": "fails closed (409) until live Mews validation is wired (COW-217)",
  "POST /api/admin/media/upload": "fails closed (503) without Squarespace credentials (COW-217)",
  "POST /api/admin/data-sync/cdn-images": "fails closed (503) without SQUARESPACE_API_KEY (COW-217); configured inventory reconciliation and read-back are covered by tests/cdnImageSync.test.ts",
  "POST /api/admin/themes/fonts/upload": "stores the font in R2, not D1",
  "POST /api/admin/rooms/{roomId}/hotspots/plan": "read-only geometry preview",
  "POST /api/admin/rooms/{roomId}/hotspots/apply": "fixture has no changed drafts; URL-only/no-change replacement is a no-op",
  "POST /api/admin/rooms/{roomId}/hotspots/publish": "fixture has no staged hotspot drafts; publish is a no-op (only the sentinel fires)",
  "POST /api/admin/themes/{id}/revalidate": "revalidates cached CSS only",
  "POST /api/themes/{id}/revalidate": "revalidates cached CSS only",
  "POST /api/content/snapshots/rollback": "no previous version exists in the fixture (single snapshot)",
};

/** Seeded canonical D1 fixtures that each read operation must surface. */
export const READ_EXPECTATIONS = {
  "GET /api/admin/activities": ["activity-1"],
  "GET /api/admin/activities/{activityId}": ["activity-1", "Fly Fishing"],
  "GET /api/admin/amenities": ["feature-1"],
  "GET /api/admin/amenities-features": ["feature-1"],
  "GET /api/admin/app-copy": ["feature_section.headline_1"],
  "GET /api/admin/app-settings": ["setting-custom-1", "ui.custom.banner"],
  "GET /api/admin/data-sync": ["mews-ref-cat-alpine", "Alpine Suite", "mews-ref-cat-alpine-v2"],
  "GET /api/admin/engine-options": ["booking.configurable_rate_cards"],
  "GET /api/admin/events": ["event-1"],
  "GET /api/admin/events/{eventId}": ["event-1", "Lobby Acoustic Sessions"],
  "GET /api/admin/icons": ["11111111-1111-4111-8111-111111111111"],
  "GET /api/admin/instagram-posts": ["post-1"],
  "GET /api/admin/instagram-posts/{postId}": ["post-1"],
  "GET /api/admin/media": ["media-1"],
  "GET /api/admin/media/{mediaId}": ["media-1"],
  "GET /api/admin/outlet-types": ["restaurant"],
  "GET /api/admin/outlets": ["outlet-1"],
  "GET /api/admin/outlets/{outletId}": ["outlet-1", "The Public House"],
  "GET /api/admin/policies": ["policy-1"],
  "GET /api/admin/policies/{policyId}": ["policy-1", "Standard Policy"],
  "GET /api/admin/policies/{policyId}/assignments": ["assignment-1"],
  "GET /api/admin/policy-targets/{targetType}/{targetId}/assignments": ["policy-1", "assignment-1"],
  "GET /api/admin/property-editor/buildings/{entityId}": ["building-main", "The Lodge"],
  "GET /api/admin/property-editor/locations/{entityId}": ["catskills", "Urban Cowboy Catskills"],
  "GET /api/admin/property-scope": ["urban-cowboy", "admin"],
  "GET /api/admin/rate-cards": ["rate-flex"],
  "GET /api/admin/rate-cards/{rateId}": ["rate-flex", "Flexible Rate"],
  "GET /api/admin/rates": ["rate-flex"],
  "GET /api/admin/rates/{rateId}": ["rate-flex", "Flexible Rate"],
  "GET /api/admin/rates/{rateId}/geo-targeting": ["rate-flex"],
  "GET /api/admin/recovery/campaigns": ["campaign-1"],
  "GET /api/admin/recovery/campaigns/{campaignId}": ["campaign-1"],
  "GET /api/admin/recovery/carts": ["cart-1"],
  "GET /api/admin/recovery/carts/{cartId}": ["cart-1"],
  "GET /api/admin/recovery/deliveries": ["delivery-1"],
  "GET /api/admin/references": ["catskills", "nashville"],
  "GET /api/admin/room-lookups": ["catskills", "room-alpine"],
  "GET /api/admin/rooms": ["room-alpine"],
  "GET /api/admin/rooms/{roomId}": ["room-alpine", "Alpine Suite"],
  "GET /api/admin/rooms/{roomId}/amenities": ["feature-1", "Fireplace"],
  "GET /api/admin/rooms/{roomId}/hotspots": ["mapping-1"],
  "GET /api/admin/rooms/{roomId}/photos": ["media-1"],
  "GET /api/admin/policies/lookups": ["policyTypes", "property", "locations"],
  "GET /api/admin/rate-cards/lookups": ["overlayPositions", "normal"],
  "GET /api/admin/themes/lookups": ["buttonStyles", "filled"],
  "GET /api/admin/site-settings": ["productionLayout"],
  "GET /api/admin/system-permissions": ["tenant.write"],
  "GET /api/admin/system-roles": ["system_admin"],
  "GET /api/admin/system-tenants": ["urban-cowboy"],
  "GET /api/admin/system-users": ["sys-admin", "admin@example.com"],
  "GET /api/admin/themes": ["theme-1"],
  "GET /api/admin/themes/colors": ["primary"],
  "GET /api/admin/themes/font-pairs": ["body-pair"],
  "GET /api/admin/themes/fonts": ["body-font"],
  "GET /api/admin/users": ["user-viewer", "viewer@example.com"],
  "GET /api/content/app-copy": ["feature_section.headline_1"],
  "GET /api/content/buildings": ["building-main", "The Lodge"],
  "GET /api/content/editor/items": ["content-1"],
  "GET /api/content/editor/items/{itemId}": ["content-1", "Policy One"],
  "GET /api/content/events": ["event-1"],
  "GET /api/content/events/occurrences": ["event-1"],
  "GET /api/content/events/venues": ["building-main", "outlet-1"],
  "GET /api/content/locations": ["Urban Cowboy Catskills"],
  "GET /api/content/policy-language": ["Refundable"],
  "GET /api/content/instagram-posts": ["post-1"],
  "GET /api/content/items": ["content-site-settings"],
  "GET /api/content/offers": ["rate-flex"],
  "GET /api/content/rate-cards": ["rate-flex"],
  "GET /api/content/room-type-reviews": ["hotspotsByRoom", "room-alpine"],
  "GET /api/content/site-settings": ["productionLayout"],
  "GET /api/content/upgrades": ["upgrade-1"],
  "GET /api/d1/add-ons": ["extra-1"],
  "GET /api/engine-options/flags": ["rateCardsEnabled"],
  "GET /api/studio/config": ["enabled", "demoLayout"],
  "GET /api/themes": ["theme_default"],
  "GET /api/themes/{id}": ["theme_default", "Standard Theme"],
  "GET /api/themes/{id}/revisions": ["Audit draft", "admin@example.com", "Initial standard theme"],
};

/** Binary reads: the response is bytes/headers, so only status is asserted. */
export const BINARY_READS = new Set([
  "GET /api/event-images/{imageId}",
  "HEAD /api/event-images/{imageId}",
  "GET /api/icons/{iconId}.svg",
  "HEAD /api/icons/{iconId}.svg",
  "GET /api/admin/rate-cards/artwork/{file}",
  "HEAD /api/admin/rate-cards/artwork/{file}",
  "GET /api/admin/themes/fonts/file",
]);

/**
 * Reads whose canonical fixture intentionally has no matching rows. Each
 * declaration either verifies a valid canonical empty state or an explicit
 * fail-closed response for incomplete D1.
 */
export const EMPTY_FIXTURE_READS = {
  "GET /api/admin/audit-logs": {
    reason: "no audit_logs rows are seeded; only caller/scope envelope is present",
    shapeKeys: ["tenantId", "caller", "readOnly", "items"],
    emptyArrays: ["items"],
  },
  "GET /api/admin/system-users/audit": {
    reason: "no system-user audit events are seeded",
    emptyArrays: ["items"],
  },
  "GET /api/admin/users/audit": {
    reason: "no admin user audit events are seeded",
    emptyArrays: ["items"],
  },
  "GET /api/content/add-ons": {
    reason: "the published add_on_sync/complete revision declares expectedCount=0 for this property",
    emptyArrays: ["addOns"],
  },
  "GET /api/content/parity": {
    reason: "no parity reports are recorded by this fixture",
    shapeKeys: ["source", "reports", "pointers"],
    emptyArrays: ["reports"],
  },
  "GET /api/content/snapshots/{collection}": {
    reason: "the seeded locations snapshot carries zero records",
    shapeKeys: ["collection"],
    emptyArrays: ["records"],
  },
  "GET /api/analytics/summary": {
    reason: "no analytics events are seeded; zero-valued metrics and null series are asserted",
    shapeKeys: ["filters", "metrics", "series"],
    zeroMetrics: true,
  },
  "GET /api/recovery": {
    reason: "no active recovery tokens are seeded for the public token read",
    emptyArrays: ["items"],
  },
};

/** Return D1-backed operations from the canonical inventory. */
export function d1Operations() {
  return inventoryOperations().filter((operation) => (operation.route.storage ?? "").toLowerCase().includes("d1"));
}

/** All GET operations in the inventory, used to pick an independent read-back path. */
function getOperations() {
  return inventoryOperations().filter((operation) => operation.method === "GET");
}

function segmentsMatch(readSegments, writeSegments) {
  const shorter = Math.min(readSegments.length, writeSegments.length);
  for (let index = 0; index < shorter; index += 1) {
    const readSegment = readSegments[index];
    const writeSegment = writeSegments[index];
    if (readSegment === writeSegment) continue;
    if (readSegment.startsWith("{") && writeSegment.startsWith("{")) continue;
    if (readSegment.startsWith("{")) continue;
    // A literal read segment is a sibling collection, not the resource a write
    // param points at (e.g. GET /api/admin/themes/colors for PUT /themes/{id}).
    return false;
  }
  return true;
}

/** Prefer same-position literals; a literal read segment must not stand in for a write param. */
function segmentScore(readPath, writePath) {
  const readSegments = readPath.split("/");
  const writeSegments = writePath.split("/");
  let score = 0;
  for (let index = 0; index < Math.min(readSegments.length, writeSegments.length); index += 1) {
    const readSegment = readSegments[index];
    const writeSegment = writeSegments[index];
    if (!readSegment.startsWith("{") && readSegment === writeSegment) score += 10;
    else if (readSegment.startsWith("{") && writeSegment.startsWith("{")) score += 6;
    else if (readSegment.startsWith("{") && !writeSegment.startsWith("{")) score += 3;
    else if (!readSegment.startsWith("{") && writeSegment.startsWith("{")) score += 1;
  }
  return score;
}

/**
 * Choose independent GET read-back operations for a write. Prefers the most
 * specific ancestor GET (same resource, then parent, then collection) and also
 * considers one-level descendant reads (e.g. POST /api/content/snapshots ->
 * GET /api/content/snapshots/{collection}).
 */
export function readbackCandidates(writePath) {
  const writeSegments = writePath.split("/");
  return getOperations()
    .filter((operation) => {
      const readSegments = operation.path.split("/");
      // Any-length ancestor collection reads (e.g. GET /api/admin/icons for
      // PATCH /api/admin/icons/{iconId}/scope), plus one-level descendants.
      if (readSegments.length > writeSegments.length + 1) return false;
      return segmentsMatch(readSegments, writeSegments);
    })
    .map((operation) => specFor(operation))
    .sort((a, b) => segmentScore(b.path, writePath) - segmentScore(a.path, writePath)
      || Math.abs(a.path.split("/").length - writeSegments.length) - Math.abs(b.path.split("/").length - writeSegments.length)
      || b.path.split("/").length - a.path.split("/").length
      || a.path.localeCompare(b.path));
}

/**
 * Run the complete D1 read/mutation audit. Each operation runs against a fresh
 * copy of the migrated, seeded template so operations never interfere.
 */
export async function runD1Audit() {
  const rows = [];
  for (const operation of d1Operations()) {
    const key = `${operation.method} ${operation.path}`;
    const spec = specFor(operation);
    const expected = expectedOutcome(operation);
    const isWrite = (operation.route.writes ?? []).includes(operation.method);

    if (!isWrite) {
      const result = await withAuditDatabase(async ({ dispatch }) => dispatch(spec));
      const emptyFixture = EMPTY_FIXTURE_READS[key] ?? null;
      const expectations = READ_EXPECTATIONS[key] ?? [];
      const problems = [];
      if (emptyFixture) {
        const body = result.json && typeof result.json === "object" ? result.json : {};
        for (const shapeKey of emptyFixture.shapeKeys ?? []) {
          if (!(shapeKey in body)) problems.push(`missing ${shapeKey}`);
        }
        for (const arrayKey of emptyFixture.emptyArrays ?? []) {
          if (!Array.isArray(body[arrayKey]) || body[arrayKey].length !== 0) {
            problems.push(`${arrayKey} should be empty`);
          }
        }
        for (const objectKey of emptyFixture.emptyObjects ?? []) {
          const value = body[objectKey];
          if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 0) {
            problems.push(`${objectKey} should be empty`);
          }
        }
        if (emptyFixture.zeroMetrics) {
          const metrics = Array.isArray(body.metrics) ? body.metrics : [];
          if (!metrics.length) problems.push("metrics should be present");
          for (const metric of metrics) {
            if (metric.value !== 0 && metric.value !== null) {
              problems.push(`metric ${metric.id} should be zero or null with no seeded events`);
            }
          }
          const series = Array.isArray(body.series) ? body.series : [];
          if (series.some((point) => point.value !== null && point.value !== 0)) {
            problems.push("series should contain no recorded values");
          }
        }
      } else {
        const serialized = JSON.stringify(result.json ?? null);
        for (const needle of expectations) {
          if (!serialized.includes(JSON.stringify(needle).slice(1, -1))) problems.push(needle);
        }
      }
      rows.push({
        key,
        kind: "read",
        status: result.status,
        expectedStatus: expected.status,
        threw: Boolean(result.thrown),
        expectations,
        emptyFixture,
        missing: problems,
        ok: result.status === expected.status && !result.thrown && problems.length === 0,
      });
      continue;
    }

    const outcome = await withAuditDatabase(async ({ db, dispatch }) => {
      const candidates = readbackCandidates(operation.path);
      const writeParamKeys = [...operation.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);

      // Baseline reads before the write let us distinguish a value the
      // read-back merely echoes from state the write actually changed.
      const baseline = new Map();
      for (const candidate of candidates) {
        const params = { ...(candidate.params ?? {}), ...(spec.params ?? {}) };
        const attempt = await dispatch({ ...candidate, params });
        baseline.set(candidate.path, {
          status: attempt.status,
          body: attempt.status === 200 && attempt.contentType.includes("json")
            ? JSON.stringify(readbackSignature(attempt.json ?? null))
            : null,
        });
      }

      const before = snapshotDatabase(db);
      const result = await dispatch(spec);
      const afterWrite = snapshotDatabase(db);
      const writeDiff = diffDatabase(before, afterWrite);

      let readback = null;
      let readbackChanged = null;
      let readbackCandidatesTried = candidates.length;
      let persisted = null;
      if (result.status < 300) {
        let binaryFallback = null;
        for (const candidate of candidates) {
          const params = { ...(candidate.params ?? {}), ...(spec.params ?? {}) };
          const attempt = await dispatch({ ...candidate, params });
          if (attempt.status === 200 && !attempt.contentType.includes("json")) {
            // Binary read paths (artwork, fonts, SVG) prove transport only.
            binaryFallback ??= { path: candidate.path, status: attempt.status };
            continue;
          }
          if (attempt.status === 200) {
            const body = JSON.stringify(readbackSignature(attempt.json ?? null));
            const base = baseline.get(candidate.path);
            if (operation.method === "DELETE") {
              if (base?.body !== null && base?.body !== undefined) {
                readbackChanged = base.body !== body;
              } else {
                const candidateKeys = new Set([...candidate.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]));
                const deletedValues = writeParamKeys
                  .filter((key) => !candidateKeys.has(key))
                  .map((key) => spec.params?.[key])
                  .filter((value) => typeof value === "string" && value.length >= 3);
                readbackChanged = deletedValues.length
                  ? deletedValues.every((value) => !body.includes(JSON.stringify(value).slice(1, -1)))
                  : null;
              }
            } else {
              const baseBody = base?.body ?? null;
              // A read-back proves the mutation only when it differs from the
              // pre-write read. This cannot pass for a no-op write.
              readbackChanged = baseBody === null ? true : baseBody !== body;
            }
            readback = { path: candidate.path, status: attempt.status };
            break;
          }
          if (attempt.status === 404 && operation.method === "DELETE") {
            // A 404 only proves deletion when the same read existed (200) in
            // the pre-write baseline. A resource already absent proves nothing.
            readback = { path: candidate.path, status: attempt.status };
            readbackChanged = baseline.get(candidate.path)?.status === 200;
            break;
          }
        }
        if (!readback && binaryFallback) readback = binaryFallback;
        const afterRead = snapshotDatabase(db);
        const readDiff = diffDatabase(afterWrite, afterRead);
        persisted = domainChanges(readDiff).size === 0;
      }
      return { result, writeDiff, readback, readbackChanged, readbackCandidatesTried, persisted };
    });

    const domain = domainChanges(outcome.writeDiff);
    const nonPersistingReason = NON_PERSISTING_WRITES[key];
    const failClosed = Boolean(EXPECTED_FAILURES[key]);
    const statusOk = outcome.result.status === expected.status && !outcome.result.thrown;
    const persistenceOk = failClosed || nonPersistingReason
      ? domain.size === 0
      : domain.size > 0;
    // A missing read endpoint is acceptable (direct SQL proves persistence);
    // a candidate read path that fails to return 200 is not. Read-only
    // operations must not change domain state and skip read-back.
    const readbackOk = failClosed || nonPersistingReason
      || Boolean(outcome.readback)
      || outcome.readbackCandidatesTried === 0;
    const readbackChangedOk = failClosed || nonPersistingReason
      ? true
      : outcome.readbackChanged === true || (outcome.readbackChanged === null && outcome.readbackCandidatesTried === 0);
    rows.push({
      key,
      kind: "write",
      status: outcome.result.status,
      expectedStatus: expected.status,
      threw: Boolean(outcome.result.thrown),
      error: outcome.result.json?.error,
      tables: [...domain.keys()],
      nonPersistingReason: nonPersistingReason ?? null,
      failClosed,
      readback: outcome.readback,
      readbackChanged: outcome.readbackChanged,
      readbackCandidatesTried: outcome.readbackCandidatesTried,
      persisted: outcome.persisted,
      ok: statusOk && persistenceOk && readbackOk && (outcome.persisted === true || failClosed || nonPersistingReason) && readbackChangedOk,
    });
  }
  return rows;
}
