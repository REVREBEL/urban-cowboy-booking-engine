// Execution-only compatibility for immutable migrations. Wrangler retains
// the original filename in its ledger; the source and manifest never change.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FILE = "0013_room_match_configuration.sql";
const SOURCE_SHA = "813a17f375d26cfacc6742150b38ad4b4f45747a8f298a2f78c697cd52778f68";

export function d1ExecutionSql({ file, sql }) {
  if (file === "0021_wordsmith_app_copy.sql") {
    if (createHash("sha256").update(sql).digest("hex") !== "a297878877ff030aa7f264820b03fdcea81eee1bf062d84761c50e4a13a6ee45") {
      throw new Error("Unsupported migration 0021 source checksum");
    }
    // D1 disallows TEMP tables. The guard remains in the same atomic migration
    // batch, uses the original CHECK constraints, and is dropped before commit.
    return sql.replace("CREATE TEMP TABLE _cow159_guard (", "CREATE TABLE _cow159_guard (");
  }
  if (file !== FILE) return sql;
  if (createHash("sha256").update(sql).digest("hex") !== SOURCE_SHA) {
    throw new Error("Unsupported migration 0013 source checksum");
  }
  // D1 restricts compound SELECT terms. Split the ten independent,
  // INSERT OR IGNORE seed rows into equivalent single SELECT statements.
  const start = "-- Canonical Catskills vocabulary.";
  const end = "-- Amenity-backed signals";
  const from = sql.indexOf(start);
  const to = sql.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error("Missing 0013 seed block");
  const block = sql.slice(from, to);
  const insert = "INSERT OR IGNORE INTO match_feature_definitions(tenant_id,feature_key,name,evaluation_mode)";
  const parts = block.split("UNION ALL ");
  if (parts.length !== 10) throw new Error("Unexpected 0013 seed count");
  const replacement = parts.map((part, index) => index === 0
    ? part.trimEnd() + ";"
    : insert + "\n" + part.trimEnd().replace(/;$/, "") + ";").join("\n") + "\n\n";
  return sql.slice(0, from) + replacement + sql.slice(to);
}

export function writeD1ExecutionConfig(directory, migrations, target) {
  const migrationDir = join(directory, "migrations");
  mkdirSync(migrationDir, { mode: 0o700 });
  for (const migration of migrations) {
    writeFileSync(join(migrationDir, migration.file), d1ExecutionSql(migration), { mode: 0o600 });
  }
  const config = join(directory, "wrangler.json");
  writeFileSync(config, JSON.stringify({
    name: "urban-cowboy-migration-runner",
    compatibility_date: "2025-05-01",
    ...(target.accountId ? { account_id: target.accountId } : {}),
    d1_databases: [{ binding: "DB", database_name: target.dbName,
      database_id: target.databaseId, migrations_dir: "migrations" }],
  }), { mode: 0o600 });
  return config;
}


// Allocate a private, atomically created directory per export. Wrangler may
// overwrite its output file, but no other runner can select this directory.
export function allocateD1Backup(backupDir, target, now = new Date()) {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const directory = mkdtempSync(join(backupDir, `pre-migration-${target.dbName}-${stamp}-`));
  return join(directory, "snapshot.sql");
}
