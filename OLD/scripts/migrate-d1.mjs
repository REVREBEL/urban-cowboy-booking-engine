#!/usr/bin/env node
/**
 * D1 migration runner (COW-31).
 *
 * Wrangler owns the remote ledger and per-migration rollback. This wrapper adds
 * what Wrangler does not: ordered filename validation, checksum drift detection
 * (an applied migration must never be edited), an idempotency/integrity gate for
 * CI, and a guarded remote apply that checks the approved Cloudflare account.
 *
 *   pnpm run d1:migrate:check    validate, apply, and replay idempotent migrations
 *   pnpm run d1:migrate:plan     print ordered migrations and checksums only
 *   pnpm run d1:migrate:record   rewrite migrations/manifest.json (review first)
 *   pnpm run d1:migrate:remote   guarded apply to the approved production D1
 *   pnpm run d1:migrate:staging  guarded apply to the approved staging D1
 */
import { parseEnv } from "node:util";
import { seedEmails, seedSystemAdmins } from "./lib/system-admin-seed.mjs";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { allocateD1Backup, d1ExecutionSql, writeD1ExecutionMigrations } from "./lib/d1-migration-compat.mjs";
import { createD1Client } from "./lib/d1-rest.mjs";
import { assertApprovedTarget, D1_TARGET, D1_STAGING_TARGET } from "./lib/d1-target.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dirFlag = args.indexOf("--dir");
const dirArg = dirFlag === -1 ? undefined : args[dirFlag + 1];
if (dirFlag !== -1) args.splice(dirFlag, 2);
const migrationsDir = resolve(dirArg ?? join(root, "migrations"));
const manifestPath = join(migrationsDir, "manifest.json");
const envPath = join(root, ".env");
const cli = join(root, "node_modules", ".bin", "cf");
const MANIFEST_VERSION = 1;
const NAME_RE = /^\d{4}_[a-z0-9_]+\.sql$/;

function fail(message) {
  console.error("D1 migration aborted: " + message);
  process.exit(1);
}

function run(bin, args, options = {}) {
  const result = spawnSync(bin, args, {
    cwd: root,
    env: options.env,
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) {
    if (options.capture) console.error(result.stderr || result.stdout);
    fail([bin, args[0], args[1]].filter(Boolean).join(" ") + " failed");
  }
  return result.stdout ?? "";
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function readMigrations() {
  if (!existsSync(migrationsDir)) fail("Missing migrations directory");
  const files = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
  const unexpected = files.filter((name) => !NAME_RE.test(name));
  if (unexpected.length) {
    fail("Migration filenames must be <4-digit-seq>_<snake_case>.sql: " + unexpected.join(", "));
  }
  const ordered = files.sort();
  return ordered.map((file, index) => {
    const id = Number(file.slice(0, 4));
    if (id !== index + 1) {
      fail(`Migration sequence gap at ${file}: expected ${String(index + 1).padStart(4, "0")}`);
    }
    const sql = readFileSync(join(migrationsDir, file), "utf8");
    if (/^(<<<<<<<|=======|>>>>>>>)/m.test(sql)) {
      fail(`Unresolved conflict markers in ${file}`);
    }
    return { id, file, sha256: sha256(sql), sql };
  });
}

function readManifest() {
  if (!existsSync(manifestPath)) return null;
  try {
    return JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch {
    fail("migrations/manifest.json is not valid JSON");
  }
}

function writeManifest(migrations) {
  const body = {
    version: MANIFEST_VERSION,
    migrations: migrations.map(({ id, file, sha256: checksum }) => ({
      id, file, sha256: checksum,
    })),
  };
  writeFileSync(manifestPath, JSON.stringify(body, null, 2) + "\n");
  console.log(`Recorded ${migrations.length} migration(s) in migrations/manifest.json.`);
}

function assertManifest(migrations, manifest) {
  if (!manifest || manifest.version !== MANIFEST_VERSION || !Array.isArray(manifest.migrations)) {
    fail("Missing or unsupported migrations/manifest.json; review files then run --record");
  }
  if (manifest.migrations.length !== migrations.length) {
    fail("Manifest and migrations/ file counts differ; review then run --record deliberately");
  }
  migrations.forEach((migration, index) => {
    const recorded = manifest.migrations[index];
    if (recorded?.id !== migration.id || recorded.file !== migration.file) {
      fail(`Manifest order mismatch at ${migration.file}; review then run --record`);
    }
    if (recorded.sha256 !== migration.sha256) {
      fail(`Checksum drift in ${migration.file}. Applied migrations must never be edited — add a new numbered migration instead.`);
    }
  });
}

// Boolean domains are column-local in SQLite. Detect conventional flag names
// and explicitly named legacy flags; nullable imports may preserve unknown.
function checkBooleanDomains(db) {
  const tables = db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  const flags = /^(?:is_|has_|allow_|show_|hide_|enable_|disable_|source_is_|active$|enabled$|excluded$|member_only$|default_card$|display_flag$|component_room$)/i;
  const quote = name => '"' + name.replaceAll('"', '""') + '"';
  const compact = sql => sql.toLowerCase().replace(/["\[\]`\s]/g, "");
  for (const table of tables) {
    const ddl = compact(table.sql);
    const triggers = db.prepare("SELECT sql FROM sqlite_schema WHERE type='trigger' AND tbl_name=?").all(table.name).map(row => compact(row.sql));
    const columns = db.prepare("PRAGMA table_xinfo(" + quote(table.name) + ")").all();
    for (const column of columns) {
      if (!/^(?:BOOL(?:EAN)?|INT(?:EGER)?)$/i.test(column.type) ||
          (!flags.test(column.name) && !/^BOOL/i.test(column.type))) continue;
      const name = column.name.toLowerCase();
      const checked = ddl.includes("check(" + name + "in(0,1))") || ddl.includes("check(" + name + "in(1,0))");
      const predicate = "new." + name + "notin(0,1)";
      const guarded = ["insert", "update"].every(op => triggers.some(sql =>
        sql.includes("before" + op) && sql.includes(predicate) && sql.includes("raise(abort,")));
      if (!checked && !guarded) fail("Unconstrained Boolean column: " + table.name + "." + column.name);
      const invalid = db.prepare("SELECT count(*) AS n FROM " + quote(table.name) + " WHERE " + quote(column.name) + " NOT IN (0,1)").get().n;
      if (invalid) fail("Invalid Boolean values: " + table.name + "." + column.name);
    }
  }
}

function checkApply(migrations, execution = false) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys = ON");
    for (const migration of migrations) {
      const sql = execution ? d1ExecutionSql(migration) : migration.sql;
      if (/^-- d1-migration: transaction-required$/m.test(migration.sql)) {
        db.exec("BEGIN IMMEDIATE");
        try {
          db.exec(sql);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      } else {
        db.exec(sql);
      }
      // Replay against the schema this migration owns, before later migrations
      // rename or retire its tables. The D1 ledger never replays historical SQL.
      if (!/^-- d1-migration: apply-once$/m.test(migration.sql)) db.exec(sql);
    }
    checkBooleanDomains(db);
    const violations = db.prepare("PRAGMA foreign_key_check").all();
    if (violations.length) fail("foreign_key_check failed: " + JSON.stringify(violations));
    const integrity = db.prepare("PRAGMA integrity_check").get().integrity_check;
    if (integrity !== "ok") fail("integrity_check failed: " + integrity);
    console.log(`${execution ? "D1-compatible execution: " : ""}Applied ${migrations.length} migration(s); replayed idempotent migrations; FK and integrity checks passed.`);
  } finally {
    db.close();
  }
}

function printPlan(migrations, manifest) {
  console.log("Migration plan (no changes made):");
  for (const migration of migrations) {
    const recorded = manifest?.migrations?.find((entry) => entry.file === migration.file);
    const state = !recorded ? "UNRECORDED" : recorded.sha256 === migration.sha256 ? "recorded" : "DRIFT";
    console.log(`  ${String(migration.id).padStart(4, "0")}  ${migration.file}  ${migration.sha256.slice(0, 12)}  ${state}`);
  }
}

function executionMigrationsDirectory(migrations) {
  const directory = mkdtempSync(join(tmpdir(), "urban-cowboy-d1-"));
  process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  return writeD1ExecutionMigrations(directory, migrations);
}

async function remoteApply(migrations, manifest, staging = false, verifyOnly = false) {
  assertManifest(migrations, manifest);
  if (dirArg) fail("Remote apply only supports the active migrations directory");
  const { accountId, token } = assertApprovedTarget(envPath);
  if (!existsSync(cli)) fail("Install dependencies before applying remote migrations");
  const target = staging ? D1_STAGING_TARGET : D1_TARGET;
  let adminEmails = [];
  if (!staging && !verifyOnly) {
    try {
      const rawEnv = process.env.SYSTEM_ADMIN_SEED_EMAILS ?? (existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")).SYSTEM_ADMIN_SEED_EMAILS : undefined);
      adminEmails = seedEmails(rawEnv ?? "");
    } catch (err) {
      console.warn("Warning: could not parse SYSTEM_ADMIN_SEED_EMAILS:", err?.message ?? err);
    }
  }
  // Materialize checksum-verified compatibility SQL in a private temporary
  // migration directory. CF CLI reads account/project configuration from
  // cloudflare.config.ts; no unused Wrangler config is generated.
  const migrationDirectory = executionMigrationsDirectory(migrations);

  const env = {
    ...process.env,
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: accountId,
    UC_CF_BOOKING_MODE: staging ? "staging" : "production",
    CI: "1", // skip interactive confirmation in automation
  };
  // Production is an existing, baselined database. Never replay a baseline
  // or an archived migration history against its application tables.
  const client = createD1Client(target, token);
  const query = sql => client.query(sql);
  const tables = await query("SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'");
  const hasLedger = tables.some(row => row.name === "d1_migrations");
  const applied = hasLedger ? (await query("SELECT name FROM d1_migrations ORDER BY id")).map(row => row.name) : [];
  const expected = migrations.map(migration => migration.file);
  const emptyStaging = staging && !applied.length && tables.every(row => row.name === "d1_migrations");
  if ((!emptyStaging && (!applied.length || applied[0] !== "0001_baseline.sql")) ||
      applied.some((name, index) => name !== expected[index])) {
    fail("Remote ledger does not match the active baseline/history; refusing to apply migrations");
  }
  if (verifyOnly) {
    console.log(`Remote ledger for ${target.dbName}: ${applied.length}/${expected.length} migrations applied.`);
    if (applied.length !== expected.length) fail("Pending migrations: " + expected.slice(applied.length).join(", "));
    return;
  }
  if (applied.length === expected.length) {
    console.log("Remote migration ledger is current. No migrations applied.");
    try {
      await seedSystemAdmins(client, adminEmails);
    } catch (err) {
      console.warn("Warning: system admin seeding encountered an issue:", err?.message ?? err);
    }
    return;
  }

  if (!emptyStaging) {
    const backup = allocateD1Backup(join(root, "backups", "d1"), target);
    console.log("Backing up remote D1 before schema changes...");
    await client.exportSql(backup);
    if (!existsSync(backup) || statSync(backup).size < 1000) {
      fail("Backup is missing or unexpectedly small. No migrations applied.");
    }
    console.log("Backup saved locally at " + backup + " (store securely outside Git).");
  }
  if (migrations.slice(applied.length).some(m => m.id === 13)) {
    console.log("Migration 0013: applying checksum-verified D1-compatible execution SQL (original ledger filename retained).");
  }
  console.log("Applying pending migrations to remote D1 via CF...");
  run(cli, ["d1", "migrations", "apply", target.databaseId, "--mode", staging ? "staging" : "production",
    "--dir", migrationDirectory, "--table", "d1_migrations"], { env });
  const finalLedger = (await query("SELECT name FROM d1_migrations ORDER BY id")).map(row => row.name);
  if (JSON.stringify(finalLedger) !== JSON.stringify(expected)) fail("Remote migration ledger incomplete after apply");
  try {
    await seedSystemAdmins(client, adminEmails);
  } catch (err) {
    console.warn("Warning: system admin seeding encountered an issue:", err?.message ?? err);
  }
  console.log("Remote migration apply completed. Verify with: pnpm run d1:migrate:verify:" + (staging ? "staging" : "production"));
}

const mode = args[0] ?? "--check";
if (!["--check", "--plan", "--record", "--local", "--remote", "--remote-staging", "--verify-production", "--verify-staging"].includes(mode)) {
  fail("Unknown mode: " + mode);
}
const migrations = readMigrations();
const manifest = readManifest();

if (mode === "--record") {
  writeManifest(migrations);
} else if (mode === "--plan") {
  printPlan(migrations, manifest);
} else if (mode === "--check") {
  assertManifest(migrations, manifest);
  checkApply(migrations);
  checkApply(migrations, true);
} else if (mode === "--local") {
  assertManifest(migrations, manifest);
  if (dirArg) fail("Local apply only supports the active migrations directory");
  const migrationDirectory = executionMigrationsDirectory(migrations);
  run(cli, ["d1", "migrations", "apply", D1_TARGET.databaseId, "--mode", "development", "--local",
    "--dir", migrationDirectory, "--table", "d1_migrations"]);
} else {
  await remoteApply(migrations, manifest, mode === "--remote-staging" || mode === "--verify-staging", mode.startsWith("--verify-"));
}
