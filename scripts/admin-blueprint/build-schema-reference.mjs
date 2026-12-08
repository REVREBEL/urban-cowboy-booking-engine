#!/usr/bin/env node
/**
 * Capture the deployed D1 schema reference for COW-141.
 *
 * Read-only. The entire capture is ONE batch through lib/d1-capture.mjs, so the
 * table list, columns, foreign keys, row counts and migration ledger all come
 * from a single database state. The lib enforces the approved account, parses
 * the rendered config to confirm the approved database id, rejects non-read-only
 * statements and validates every identifier.
 *
 *   node scripts/admin-blueprint/build-schema-reference.mjs
 *
 * Output: docs/admin-blueprint/v2.9/reports/<stamp>/ (schema-reference.md +
 * evidence/deployed-schema.json) with `reports/current` switched atomically.
 */
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertIdentifier, captureReadOnly, publishReportSet, quote } from "./lib/d1-capture.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const version = "v2.9";
const dir = join(root, "docs", "admin-blueprint", version);
mkdirSync(join(dir, "reports"), { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");

// One batch = one API request = one consistent database state.
const batch = [
  "SELECT type, name FROM sqlite_master WHERE type IN ('table','view','index','trigger') ORDER BY type, name;",
].join("\n");

const objects = captureReadOnly(batch);

// `_cf_KV` is Cloudflare-internal and not queryable; `sqlite_%` are SQLite
// bookkeeping tables, not application schema.
const isApplicationTable = (name) => name !== "_cf_KV" && !name.startsWith("sqlite_");

const tables = objects
  .filter((row) => row.type === "table" && isApplicationTable(row.name))
  .map((row) => assertIdentifier(row.name, "table"))
  .sort();
const views = objects.filter((row) => row.type === "view").map((row) => row.name);
const allIndexes = objects.filter((row) => row.type === "index").map((row) => row.name);
const indexes = allIndexes.filter((name) => !name.startsWith("sqlite_autoindex_"));
const triggers = objects.filter((row) => row.type === "trigger").map((row) => row.name);

// Every remaining statement joins the same batch, so one request returns
// objects, columns, keys, counts and the ledger from one state.
const statements = [
  ...tables.map(
    (table) =>
      `SELECT ${quote(table)} AS t, name AS column_name, type AS sql_type, "notnull" AS not_null, dflt_value AS default_value, pk AS pk_pos FROM pragma_table_info(${quote(table)});`,
  ),
  ...tables.map(
    (table) =>
      `SELECT ${quote(table)} AS t, id AS fk_id, seq AS fk_seq, "table" AS parent, "from" AS child_column, "to" AS parent_column, "on_delete" AS on_delete, "on_update" AS on_update FROM pragma_foreign_key_list(${quote(table)});`,
  ),
  ...tables.map((table) => `SELECT ${quote(table)} AS t, count(*) AS row_count FROM "${table}";`),
  "SELECT id, name, applied_at FROM d1_migrations ORDER BY id;",
];

const rows = captureReadOnly(statements.join("\n"));

const columnsByTable = {};
const pkByTable = {};
const fkGroups = {};
const rowCounts = {};
let migrations = [];

for (const row of rows) {
  if (row.t !== undefined && row.column_name !== undefined) {
    columnsByTable[row.t] ??= [];
    columnsByTable[row.t].push({
      name: row.column_name,
      type: row.sql_type,
      notNull: !!row.not_null,
      default: row.default_value,
    });
    // Keep the 1-based position so composite primary keys keep their order.
    if (row.pk_pos) {
      pkByTable[row.t] ??= [];
      pkByTable[row.t].push({ column: row.column_name, position: row.pk_pos });
    }
    continue;
  }
  if (row.t !== undefined && row.fk_id !== undefined) {
    fkGroups[row.t] ??= new Map();
    const group = fkGroups[row.t].get(row.fk_id) ?? {
      id: row.fk_id,
      onDelete: row.on_delete,
      onUpdate: row.on_update,
      columns: [],
    };
    group.columns.push({
      child: row.child_column,
      parent: row.parent,
      parentColumn: row.parent_column,
      seq: row.fk_seq,
    });
    fkGroups[row.t].set(row.fk_id, group);
    continue;
  }
  if (row.t !== undefined && row.row_count !== undefined) {
    rowCounts[row.t] = row.row_count;
    continue;
  }
  if (row.id !== undefined && row.name !== undefined && row.applied_at !== undefined) {
    migrations.push({ id: row.id, name: row.name, applied_at: row.applied_at });
  }
}
migrations.sort((a, b) => a.id - b.id);

for (const table of tables) {
  pkByTable[table]?.sort((a, b) => a.position - b.position);
}

const fksByTable = {};
for (const table of tables) {
  fksByTable[table] = [...(fkGroups[table]?.values() ?? [])].sort((a, b) => a.id - b.id);
  for (const group of fksByTable[table]) group.columns.sort((a, b) => a.seq - b.seq);
}

const foreignKeyCount = Object.values(fksByTable).reduce((total, groups) => total + groups.length, 0);

const payload = {
  schema: "cow.admin-blueprint.deployed-schema.v2",
  capturedAt: new Date().toISOString(),
  database: "urban-cowboy-content",
  captureMode: "single read-only batch through the approved-account guard",
  counts: {
    tables: tables.length,
    views: views.length,
    indexes: indexes.length,
    indexesIncludingAuto: allIndexes.length,
    triggers: triggers.length,
    columns: Object.values(columnsByTable).reduce((total, cols) => total + cols.length, 0),
    foreignKeys: foreignKeyCount,
  },
  migrations,
  tables: Object.fromEntries(
    tables.map((table) => [
      table,
      {
        columns: columnsByTable[table] ?? [],
        primaryKey: pkByTable[table] ?? [],
        foreignKeys: fksByTable[table] ?? [],
        rowCount: rowCounts[table] ?? null,
      },
    ]),
  ),
};

const populated = tables.filter((table) => (rowCounts[table] ?? 0) > 0);
const empty = tables.filter((table) => (rowCounts[table] ?? 0) === 0);

const lines = [
  `# COW-141 — Deployed D1 schema reference (${version})`,
  "",
  "Generated by `scripts/admin-blueprint/build-schema-reference.mjs`; do not edit by hand.",
  "Read-only capture through the approved-account guard, one batch. Row counts are live production values at capture time and are evidence only.",
  "",
  `Captured **${payload.capturedAt}** from \`${payload.database}\` (remote, single batch).`,
  "",
  "| Metric | Count |",
  "| --- | ---: |",
  `| Tables | ${payload.counts.tables} |`,
  `| Views | ${payload.counts.views} |`,
  `| Indexes | ${payload.counts.indexes} |`,
  `| Indexes incl. implicit auto-indexes | ${payload.counts.indexesIncludingAuto} |`,
  `| Triggers | ${payload.counts.triggers} |`,
  `| Columns | ${payload.counts.columns} |`,
  `| Foreign keys | ${payload.counts.foreignKeys} |`,
  `| Tables with rows | ${populated.length} |`,
  `| Empty tables | ${empty.length} |`,
  "",
  "## Migration ledger (remote `d1_migrations`)",
  "",
  "| id | name | applied_at |",
  "| ---: | --- | --- |",
  ...migrations.map((row) => `| ${row.id} | ${row.name} | ${row.applied_at} |`),
  "",
  "## Tables",
  "",
  "| Table | Columns | PK cols | FKs | Rows |",
  "| --- | ---: | ---: | ---: | ---: |",
  ...tables.map(
    (table) =>
      `| ${table} | ${(columnsByTable[table] ?? []).length} | ${(pkByTable[table] ?? []).length} | ${(fksByTable[table] ?? []).length} | ${rowCounts[table] ?? "—"} |`,
  ),
  "",
  "## Empty tables (no rows at capture)",
  "",
  empty.map((table) => `- \`${table}\``).join("\n"),
  "",
];

publishReportSet(
  dir,
  "schema-reference",
  {
    "schema-reference.md": lines.join("\n"),
    "evidence/deployed-schema.json": JSON.stringify(payload, null, 2) + "\n",
  },
  stamp,
);

console.log(
  `schema reference: ${payload.counts.tables} tables, ${payload.counts.columns} columns, ${payload.counts.foreignKeys} FKs, ${migrations.length} migrations`,
);