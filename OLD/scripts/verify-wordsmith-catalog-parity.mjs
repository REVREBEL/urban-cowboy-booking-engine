#!/usr/bin/env node
// COW-218 Verify (and optionally repair) Wordsmith catalog parity between the
// migration-replayed local schema and the approved D1 database.
//
//   node scripts/verify-wordsmith-catalog-parity.mjs            # read-only check
//   node scripts/verify-wordsmith-catalog-parity.mjs --repair   # atomic repair for
//                                                               # the one-time prod drift
//
// Checks the complete Wordsmith schema contract (columns/types/defaults,
// foreign keys, indexes + index SQL, triggers, views), catalog rows, and the
// actual Worker GET /api/admin/app-copy catalog projection from both databases.
// The repair never edits applied migrations; production repair runs as one D1
// multi-statement batch so a failure cannot leave views dropped or renamed
// columns partially applied.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { createD1Client } from "./lib/d1-rest.mjs";
import { D1_TARGET } from "./lib/d1-target.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repair = process.argv.includes("--repair");
const manifest = JSON.parse(readFileSync(join(root, "migrations", "manifest.json"), "utf8"));

const WORDSMITH_TABLES = ["sys_app_copy", "sys_app_copy_groups", "app_copy", "app_copy_locations"];
const WORDSMITH_VIEWS = ["effective_app_copy", "effective_app_copy_locations", "sys_app_copy_catalog"];
const WORDSMITH_INDEX = "idx_sys_app_copy_group_order";

function normalizeSql(value) {
  return String(value ?? "").replace(/\s+/g, " ").replace(/;+$/, "").trim();
}

function localCatalog() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const migration of manifest.migrations) {
    db.exec(readFileSync(join(root, "migrations", migration.file), "utf8"));
  }
  const adapter = {
    all: async (sql, params = []) => db.prepare(sql).all(...params),
  };
  const rawViews = Object.fromEntries(
    db.prepare(
      "SELECT name, sql FROM sqlite_schema WHERE type='view' AND name IN ('effective_app_copy','effective_app_copy_locations','sys_app_copy_catalog') ORDER BY name",
    ).all().map((row) => [row.name, row.sql]),
  );
  const rawIndex = db.prepare(
    "SELECT sql FROM sqlite_schema WHERE type='index' AND name = ?",
  ).get(WORDSMITH_INDEX)?.sql ?? null;
  const snapshot = (async () => {
    const schema = await schemaSnapshot(adapter);
    const data = await dataSnapshot(adapter);
    return { schema, data };
  })();
  return { db, adapter, rawViews, rawIndex, snapshot };
}

function remoteAdapter(client) {
  return {
    all: async (sql, params = []) => client.query(sql, params.length ? params : undefined),
  };
}

async function schemaSnapshot(adapter) {
  const tables = {};
  for (const table of WORDSMITH_TABLES) {
    const columns = await adapter.all(`PRAGMA table_info("${table}")`);
    const foreignKeys = await adapter.all(`PRAGMA foreign_key_list("${table}")`);
    const indexList = await adapter.all(`PRAGMA index_list("${table}")`);
    const indexes = [];
    for (const index of indexList) {
      const indexColumns = await adapter.all(`PRAGMA index_info("${index.name}")`);
      const sqlRow = (await adapter.all(
        "SELECT sql FROM sqlite_schema WHERE type = 'index' AND name = ?",
        [index.name],
      ))[0];
      indexes.push({
        name: index.name,
        unique: Number(index.unique),
        origin: index.origin,
        partial: Number(index.partial),
        columns: indexColumns,
        sql: normalizeSql(sqlRow?.sql),
      });
    }
    indexes.sort((a, b) => a.name.localeCompare(b.name));
    const triggers = (await adapter.all(
      "SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = ? ORDER BY name",
      [table],
    )).map((row) => ({ name: row.name, sql: normalizeSql(row.sql) }));
    const ddlRow = (await adapter.all(
      "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?",
      [table],
    ))[0];
    tables[table] = {
      columns,
      foreignKeys,
      indexes,
      triggers,
      ddl: normalizeSql(ddlRow?.sql),
    };
  }
  const views = {};
  for (const view of WORDSMITH_VIEWS) {
    const row = (await adapter.all(
      "SELECT sql FROM sqlite_schema WHERE type = 'view' AND name = ?",
      [view],
    ))[0];
    views[view] = row ? normalizeSql(row.sql) : null;
  }
  return { tables, views };
}

function projection(row) {
  return {
    copy_key: row.copy_key,
    group_name: row.group_name ?? row.subgroup_name ?? null,
    portal_name: row.portal_name,
    description: row.description,
    default_text: row.default_text,
    value_type: row.value_type,
    default_icon_path: row.default_icon_path,
    is_global: row.is_global,
    sort_order: row.sort_order,
    group_id: row.group_id,
    subgroup: row.subgroup,
    subgroup_description: row.subgroup_description,
    max_characters: row.max_characters,
    content_slot: row.content_slot,
  };
}

async function dataSnapshot(adapter) {
  const groups = await adapter.all("SELECT id, name, description, sort_order FROM sys_app_copy_groups ORDER BY id");
  const rows = await adapter.all("SELECT * FROM sys_app_copy ORDER BY copy_key");
  return { groups, definitions: rows.map(projection) };
}

function catalogProjection(definition) {
  return {
    copyKey: definition.copyKey,
    groupName: definition.groupName,
    groupId: definition.groupId,
    subgroup: definition.subgroup,
    subgroupDescription: definition.subgroupDescription,
    maxCharacters: definition.maxCharacters,
    contentSlot: definition.contentSlot,
    portalName: definition.portalName,
    description: definition.description,
    valueType: definition.valueType,
    defaultText: definition.defaultText,
    defaultIconPath: definition.defaultIconPath,
    isGlobal: definition.isGlobal,
    sortOrder: definition.sortOrder,
  };
}

async function apiSnapshot(adapter) {
  const { listAppCopy } = await import(new URL("../worker/app-copy.ts", import.meta.url).href);
  const binding = {
    prepare(sql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async all() { return { results: await adapter.all(sql, params) }; },
        async first() { return (await adapter.all(sql, params))[0] ?? null; },
        async run() { return { success: true }; },
      };
    },
  };
  const response = await listAppCopy({
    request: new Request("https://parity.example/api/admin/app-copy"),
    env: { DB: binding, TENANT_ID: "urban-cowboy" },
  }, async () => ({
    tenantId: "urban-cowboy",
    authorizedProperties: "all",
    roles: ["admin"],
    sub: "parity-check",
    email: "parity@example.test",
  }));
  if (response.status !== 200) throw new Error(`Worker listAppCopy returned HTTP ${response.status}`);
  const body = await response.json();
  return {
    groups: body.groups.map(({ isEnabled, ...catalog }) => catalog),
    selectedLocationId: body.selectedLocationId,
    definitions: body.definitions
      .map(catalogProjection)
      .sort((a, b) => a.copyKey.localeCompare(b.copyKey)),
  };
}

function diffValues(path, local, remote, diffs = []) {
  if (JSON.stringify(local) === JSON.stringify(remote)) return diffs;
  if (local && remote && typeof local === "object" && typeof remote === "object" && !Array.isArray(local) && !Array.isArray(remote)) {
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      diffValues(`${path}.${key}`, local[key], remote[key], diffs);
    }
    return diffs;
  }
  diffs.push(`${path}: local=${JSON.stringify(local)} remote=${JSON.stringify(remote)}`);
  return diffs;
}

async function repairRemote(client, local) {
  const columns = await client.query("PRAGMA table_info(sys_app_copy)");
  const names = new Set(columns.map((column) => column.name));
  const statements = [];
  const needsRename = !names.has("group_name") && names.has("subgroup_name");
  if (needsRename) {
    statements.push(
      "DROP VIEW IF EXISTS effective_app_copy_locations",
      "DROP VIEW IF EXISTS effective_app_copy",
      "DROP VIEW IF EXISTS sys_app_copy_catalog",
      "ALTER TABLE sys_app_copy RENAME COLUMN subgroup_name TO group_name",
    );
  }
  statements.push(
    "UPDATE sys_app_copy SET group_name = COALESCE((SELECT name FROM sys_app_copy_groups WHERE id = sys_app_copy.group_id), group_name) WHERE group_id IS NOT NULL",
  );
  for (const view of Object.keys(local.rawViews).sort()) {
    statements.push(`DROP VIEW IF EXISTS ${view}`);
  }
  for (const view of Object.keys(local.rawViews).sort()) {
    statements.push(local.rawViews[view].trim().replace(/;+$/, ""));
  }
  if (local.rawIndex) {
    statements.push(`DROP INDEX IF EXISTS ${WORDSMITH_INDEX}`);
    statements.push(local.rawIndex.trim().replace(/;+$/, ""));
  }
  // One multi-statement D1 query is executed as an atomic batch: either every
  // statement (rename + view/index recreation) applies or none do.
  await client.query(statements.join(";\n") + ";");
  if (needsRename) console.log("Repaired sys_app_copy: subgroup_name -> group_name");
}

const envPath = join(root, ".env");
const envFile = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
const token = `${process.env.CLOUDFLARE_API_TOKEN || envFile.CLOUDFLARE_API_TOKEN || ""}`.replace(/^Bearer\s+/i, "").trim();
if (!token) {
  console.error("Missing CLOUDFLARE_API_TOKEN for the approved D1 target.");
  process.exit(2);
}

const local = localCatalog();
const localBase = await local.snapshot;
const client = createD1Client(D1_TARGET, token);
const remote = remoteAdapter(client);
if (repair) await repairRemote(client, local);

const remoteSchema = await schemaSnapshot(remote);
const remoteData = await dataSnapshot(remote);
const apiLocal = await apiSnapshot(local.adapter);
const apiRemote = await apiSnapshot(remote);
local.db.close();

const diffs = [
  ...diffValues("schema", localBase.schema, remoteSchema),
  ...diffValues("data", localBase.data, remoteData),
  ...diffValues("api", apiLocal, apiRemote),
];
if (diffs.length) {
  console.error(`Wordsmith catalog parity FAILED (${basename(D1_TARGET.dbName)}, ${diffs.length} difference${diffs.length === 1 ? "" : "s"}):`);
  for (const diff of diffs.slice(0, 100)) console.error("  - " + diff);
  if (diffs.length > 100) console.error(`  ... and ${diffs.length - 100} more`);
  process.exit(1);
}
console.log(
  `Wordsmith catalog parity passed: schema contract, ${localBase.data.definitions.length} definitions, ` +
  `${localBase.data.groups.length} groups, Worker listAppCopy projection and views match ${basename(D1_TARGET.dbName)}.`,
);
