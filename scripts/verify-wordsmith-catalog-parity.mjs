#!/usr/bin/env node
// COW-218 Verify (and optionally repair) Wordsmith catalog parity between the
// migration-replayed local schema and the approved D1 database.
//
//   node scripts/verify-wordsmith-catalog-parity.mjs            # read-only check
//   node scripts/verify-wordsmith-catalog-parity.mjs --repair   # repair drifted
//                                                               # production column/views
//
// The repair path is a one-time reconciliation for the pre-merge schema where
// production renamed sys_app_copy.group_name to subgroup_name (the repo
// migrations and local SQLite use group_name). It never edits applied
// migrations and never touches copy keys, overrides or editorial links.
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

function localCatalog() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const migration of manifest.migrations) {
    db.exec(readFileSync(join(root, "migrations", migration.file), "utf8"));
  }
  const columns = db.prepare("PRAGMA table_info(sys_app_copy)").all()
    .map((column) => ({
      name: column.name,
      type: column.type,
      notnull: column.notnull,
      dflt_value: column.dflt_value,
      pk: column.pk,
    }));
  const rows = db.prepare("SELECT * FROM sys_app_copy ORDER BY copy_key").all();
  const groups = db.prepare("SELECT id, name, description, sort_order FROM sys_app_copy_groups ORDER BY id").all();
  const views = Object.fromEntries(
    db.prepare(
      "SELECT name, sql FROM sqlite_schema WHERE type='view' AND name IN ('effective_app_copy','effective_app_copy_locations','sys_app_copy_catalog') ORDER BY name",
    ).all().map((row) => [row.name, row.sql]),
  );
  const index = db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='index' AND name='idx_sys_app_copy_group_order'").get();
  db.close();
  return { columns, rows, groups, views, index };
}

function normalizeSql(value) {
  return String(value ?? "").replace(/\s+/g, " ").replace(/;+$/, "").trim();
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

async function remoteState(client) {
  const columns = (await client.query("PRAGMA table_info(sys_app_copy)"))
    .map((column) => ({
      name: column.name,
      type: column.type,
      notnull: column.notnull,
      dflt_value: column.dflt_value,
      pk: column.pk,
    }));
  const rows = await client.query("SELECT * FROM sys_app_copy ORDER BY copy_key");
  const groups = await client.query("SELECT id, name, description, sort_order FROM sys_app_copy_groups ORDER BY id");
  const views = Object.fromEntries(
    (await client.query(
      "SELECT name, sql FROM sqlite_schema WHERE type='view' AND name IN ('effective_app_copy','effective_app_copy_locations','sys_app_copy_catalog') ORDER BY name",
    )).map((row) => [row.name, row.sql]),
  );
  const index = (await client.query(
    "SELECT name, sql FROM sqlite_schema WHERE type='index' AND name='idx_sys_app_copy_group_order'",
  ))[0] ?? null;
  return { columns, rows, groups, views, index };
}

function compare(local, remote) {
  const diffs = [];
  const localColumns = local.columns.map((column) => column.name);
  const remoteColumns = remote.columns.map((column) => column.name);
  if (JSON.stringify(localColumns) !== JSON.stringify(remoteColumns)) {
    diffs.push(`sys_app_copy columns differ:\n  local:  ${localColumns.join(", ")}\n  remote: ${remoteColumns.join(", ")}`);
  }
  if (JSON.stringify(local.groups) !== JSON.stringify(remote.groups)) {
    diffs.push(`sys_app_copy_groups differ:\n  local:  ${JSON.stringify(local.groups)}\n  remote: ${JSON.stringify(remote.groups)}`);
  }
  const localRows = local.rows.map(projection);
  const remoteRows = remote.rows.map(projection);
  const localByKey = new Map(localRows.map((row) => [row.copy_key, row]));
  const remoteByKey = new Map(remoteRows.map((row) => [row.copy_key, row]));
  for (const key of new Set([...localByKey.keys(), ...remoteByKey.keys()])) {
    const a = localByKey.get(key);
    const b = remoteByKey.get(key);
    if (!a || !b) {
      diffs.push(`definition ${key}: ${!a ? "missing locally" : "missing remotely"}`);
      continue;
    }
    for (const field of Object.keys(a)) {
      if (JSON.stringify(a[field]) !== JSON.stringify(b[field])) {
        diffs.push(`definition ${key}.${field}: local=${JSON.stringify(a[field])} remote=${JSON.stringify(b[field])}`);
      }
    }
  }
  const localViews = Object.keys(local.views).sort();
  const remoteViews = Object.keys(remote.views).sort();
  if (JSON.stringify(localViews) !== JSON.stringify(remoteViews)) {
    diffs.push(`Wordsmith views differ: local=[${localViews}] remote=[${remoteViews}]`);
  }
  for (const name of localViews) {
    if (normalizeSql(local.views[name]) !== normalizeSql(remote.views[name])) {
      diffs.push(`view ${name} differs from canonical definition`);
    }
  }
  if (Boolean(local.index) !== Boolean(remote.index)) {
    diffs.push(`index idx_sys_app_copy_group_order present locally=${Boolean(local.index)} remotely=${Boolean(remote.index)}`);
  }
  return diffs;
}

async function repairRemote(client, local) {
  const columns = await client.query("PRAGMA table_info(sys_app_copy)");
  const names = new Set(columns.map((column) => column.name));
  const hadGroupName = names.has("group_name");
  const hadSubgroupName = names.has("subgroup_name");
  if (!hadGroupName && hadSubgroupName) {
    await client.query("DROP VIEW IF EXISTS effective_app_copy_locations");
    await client.query("DROP VIEW IF EXISTS effective_app_copy");
    await client.query("DROP VIEW IF EXISTS sys_app_copy_catalog");
    await client.query("ALTER TABLE sys_app_copy RENAME COLUMN subgroup_name TO group_name");
    console.log("Repaired sys_app_copy: subgroup_name -> group_name");
  }
  if (names.has("group_id")) {
    await client.query(
      "UPDATE sys_app_copy SET group_name = COALESCE((SELECT name FROM sys_app_copy_groups WHERE id = sys_app_copy.group_id), group_name) WHERE group_id IS NOT NULL",
    );
  }
  // Recreate views whose stored SQL differs from the canonical definitions.
  for (const [name, sql] of Object.entries(local.views)) {
    if (!sql) continue;
    await client.query(`DROP VIEW IF EXISTS ${name}`);
    await client.query(sql);
  }
  if (local.index && !(await client.query(
    "SELECT 1 AS present FROM sqlite_schema WHERE type='index' AND name='idx_sys_app_copy_group_order'",
  )).length) {
    await client.query(local.index.sql);
  }
}

const envPath = join(root, ".env");
const envFile = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
const token = `${process.env.CLOUDFLARE_API_TOKEN || envFile.CLOUDFLARE_API_TOKEN || ""}`.replace(/^Bearer\s+/i, "").trim();
if (!token) {
  console.error("Missing CLOUDFLARE_API_TOKEN for the approved D1 target.");
  process.exit(2);
}

const local = localCatalog();
const client = createD1Client(D1_TARGET, token);
if (repair) await repairRemote(client, local);
const remote = await remoteState(client);
const diffs = compare(local, remote);
if (diffs.length) {
  console.error(`Wordsmith catalog parity FAILED (${basename(D1_TARGET.dbName)}, ${diffs.length} difference${diffs.length === 1 ? "" : "s"}):`);
  for (const diff of diffs.slice(0, 80)) console.error("  - " + diff);
  if (diffs.length > 80) console.error(`  ... and ${diffs.length - 80} more`);
  process.exit(1);
}
console.log(
  `Wordsmith catalog parity passed: ${local.rows.length} definitions, ${local.groups.length} groups, ` +
  `${Object.keys(local.views).length} views and schema columns match ${basename(D1_TARGET.dbName)}.`,
);
