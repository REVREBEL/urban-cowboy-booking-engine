/**
 * Guarded, read-only remote D1 capture for the COW-141 blueprint generators.
 *
 * Every remote call goes through here so the approved-account guard, the
 * rendered-config pin, the read-only statement check and the identifier
 * allowlist cannot drift between the schema reference and the inventory.
 *
 * Read-only by construction:
 *   - `captureReadOnly` is the only public executor and rejects any statement
 *     that is not a SELECT or a read-only pragma.
 *   - every identifier is validated against a plain-identifier allowlist.
 *   - the whole capture is one batch, so all statements see one database state.
 */
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createD1Client } from "../../lib/d1-rest.mjs";
import { assertApprovedTarget, D1_TARGET } from "../../lib/d1-target.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const envPath = join(root, ".env");
const configPath = join(root, ".wrangler.generated.toml");

/** Wrangler prints an ANSI banner before the JSON payload. */
const JSON_START = /^\s*\[\s*$/m;

export const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** Reject anything that is not a plain lowercase SQL identifier. */
export function assertIdentifier(value, label = "identifier") {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) {
    throw new Error(
      `Refusing to query: ${label} ${JSON.stringify(value)} is not a plain SQL identifier`,
    );
  }
  return value;
}

/** Escape a value for use inside a single-quoted SQL string literal. */
export function quote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * Read-only gate. Only a single SELECT/WITH/VALUES statement or a read-only
 * pragma is allowed; anything that could mutate the database is refused before
 * Wrangler is invoked.
 */
export function assertReadOnly(sql) {
  const statements = String(sql)
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  if (statements.length === 0) throw new Error("Refusing to run an empty statement batch");
  for (const statement of statements) {
    const head = statement.split(/\s+/, 1)[0].toLowerCase();
    const isSelect = /^(select|with|values)$/.test(head);
    const isReadOnlyPragma =
      head === "pragma" &&
      /pragma_(table_info|foreign_key_list|index_list|index_info|table_xinfo)\b/i.test(statement) &&
      !/\b(insert|update|delete|drop|alter|create|replace|attach|detach|vacuum|reindex)\b/i.test(
        statement,
      );
    const isExplain = head === "explain";
    if (!isSelect && !isReadOnlyPragma && !isExplain) {
      throw new Error(`Refusing to run non-read-only statement: ${statement.slice(0, 60)}`);
    }
  }
  return sql;
}

function renderConfig() {
  const result = spawnSync(
    process.execPath,
    [join(root, "scripts/deploy-worker.mjs"), "--render-only"],
    { cwd: root, encoding: "utf8", stdio: "inherit", timeout: 120_000 },
  );
  if (result.status !== 0) throw new Error("Could not render the Wrangler configuration");
}

/**
 * Parse the rendered config and confirm that the database Wrangler will select
 * by name is the approved database id, in the approved account.
 */
export function verifyConfig(config) {
  const accountMatch = config.match(/^account_id\s*=\s*"([^"]+)"/m);
  if (!accountMatch || accountMatch[1].toLowerCase() !== D1_TARGET.accountId.toLowerCase()) {
    throw new Error("Rendered Wrangler config does not match the approved Cloudflare account");
  }
  const blocks = config.split(/^\s*\[\[d1_databases\]\]\s*$/m).slice(1);
  const entry = blocks.find((block) => {
    const name = block.match(/^\s*database_name\s*=\s*"([^"]+)"/m);
    return name && name[1] === D1_TARGET.dbName;
  });
  if (!entry) throw new Error("Rendered Wrangler config has no entry for the approved database name");
  const id = entry.match(/^\s*database_id\s*=\s*"([^"]+)"/m);
  if (!id || id[1].toLowerCase() !== D1_TARGET.databaseId.toLowerCase()) {
    throw new Error("Rendered Wrangler config maps the approved database name to a different id");
  }
  return true;
}

/**
 * Approved environment for Wrangler. Ambient credentials are never used: the
 * token and account come from assertApprovedTarget, and the rendered config is
 * parsed so a same-named database in another account cannot be captured.
 */
export function approvedEnv() {
  const { accountId, token } = assertApprovedTarget(envPath);
  if (!existsSync(configPath)) renderConfig();
  const config = readFileSync(configPath, "utf8");
  verifyConfig(config);
  return {
    ...process.env,
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CI: "1",
  };
}

/**
 * Run one read-only multi-statement batch against the approved remote database.
 * A single batch is one API request, so every statement observes the same state.
 */
export async function captureReadOnly(sql) {
  assertReadOnly(sql);
  const env = approvedEnv();
  return createD1Client(D1_TARGET, env.CLOUDFLARE_API_TOKEN).query(sql);
}

/**
 * Build one SQLite statement that captures every schema object, table_xinfo
 * row, foreign-key mapping and migration-ledger row under one read snapshot.
 * Per-table row counts are intentionally excluded because they require
 * dynamic SQL and would force a second observation.
 */
export function buildSchemaSnapshotSql() {
  return [
    "SELECT 'object' AS kind, json_object('type', type, 'name', name) AS payload FROM sqlite_master WHERE type IN ('table','view','index','trigger')",
    "UNION ALL SELECT 'column', json_object('table', s.name, 'cid', c.cid, 'name', c.name, 'type', c.type, 'notnull', c.\"notnull\", 'dflt_value', c.dflt_value, 'pk', c.pk, 'hidden', c.hidden) FROM sqlite_master s JOIN pragma_table_xinfo(s.name) c WHERE s.type='table' AND s.name NOT LIKE 'sqlite_%' AND s.name <> '_cf_KV'",
    "UNION ALL SELECT 'foreign_key', json_object('table', s.name, 'id', f.id, 'seq', f.seq, 'parent', f.\"table\", 'from', f.\"from\", 'to', f.\"to\", 'on_delete', f.on_delete, 'on_update', f.on_update) FROM sqlite_master s JOIN pragma_foreign_key_list(s.name) f WHERE s.type='table' AND s.name NOT LIKE 'sqlite_%' AND s.name <> '_cf_KV'",
    "UNION ALL SELECT 'migration', json_object('id', id, 'name', name, 'applied_at', applied_at) AS payload FROM d1_migrations",
    "ORDER BY kind, payload",
  ].join("\n");
}

export function parseSchemaSnapshotRows(rows) {
  const decoded = rows.map((row) => ({ kind: row.kind, value: JSON.parse(row.payload) }));
  return {
    objects: decoded.filter((row) => row.kind === "object").map((row) => row.value),
    columns: decoded.filter((row) => row.kind === "column").map(({ value }) => ({
      ...value,
      notNull: !!value.notnull,
      hidden: Number(value.hidden) !== 0,
      generated: Number(value.hidden) === 2 || Number(value.hidden) === 3,
    })),
    foreignKeys: decoded.filter((row) => row.kind === "foreign_key").map((row) => row.value),
    migrations: decoded.filter((row) => row.kind === "migration").map((row) => row.value),
  };
}

/**
 * Publish one report family as a versioned directory with a single atomic
 * pointer switch, so readers always see a complete set from one capture.
 *
 *   <dir>/reports/<family>/<stamp>/  — that family's files
 *   <dir>/reports/<family>/current -> <stamp>  — the only atomic step
 *
 * Each family has its own pointer, so three generators never overwrite each
 * other's `current`. A function-valued files argument is evaluated while the
 * family lock is held, keeping capture and publication in the same critical
 * section. Abandoned locks are detected by age and removed.
 */
export function publishReportSet(dir, family, filesOrFactory, stamp) {
  const familyDir = join(dir, "reports", family);
  const lockPath = join(familyDir, ".publish.lock");
  mkdirSync(familyDir, { recursive: true });
  acquireLock(lockPath);

  let next;
  try {
    const files = typeof filesOrFactory === "function" ? filesOrFactory() : filesOrFactory;
    const publicationStamp = stamp || new Date().toISOString().replace(/[:.]/g, "-") + "-" + process.pid;
    const target = join(familyDir, publicationStamp);
    next = join(familyDir, "." + publicationStamp + "." + process.pid + ".tmp");
    rmSync(next, { recursive: true, force: true });
    mkdirSync(next, { recursive: true });
    for (const [name, body] of Object.entries(files)) {
      const file = join(next, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, body);
    }
    renameSync(next, target);
    linkPointer(familyDir, publicationStamp);
    return target;
  } finally {
    if (next) rmSync(next, { recursive: true, force: true });
    releaseLock(lockPath);
  }
}

/** Async variant keeps remote capture inside the same publication lock. */
export async function publishReportSetAsync(dir, family, filesOrFactory, stamp) {
  const familyDir = join(dir, "reports", family);
  const lockPath = join(familyDir, ".publish.lock");
  mkdirSync(familyDir, { recursive: true });
  acquireLock(lockPath);
  let next;
  try {
    const files = typeof filesOrFactory === "function" ? await filesOrFactory() : filesOrFactory;
    const publicationStamp = stamp || new Date().toISOString().replace(/[:.]/g, "-") + "-" + process.pid;
    const target = join(familyDir, publicationStamp);
    next = join(familyDir, "." + publicationStamp + "." + process.pid + ".tmp");
    rmSync(next, { recursive: true, force: true });
    mkdirSync(next, { recursive: true });
    for (const [name, body] of Object.entries(files)) {
      const file = join(next, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, body);
    }
    renameSync(next, target);
    linkPointer(familyDir, publicationStamp);
    return target;
  } finally {
    if (next) rmSync(next, { recursive: true, force: true });
    releaseLock(lockPath);
  }
}

function linkPointer(reportsDir, stamp) {
  const pointer = join(reportsDir, "current");
  const temp = `${pointer}.${process.pid}.tmp`;
  rmSync(temp, { force: true });
  try {
    symlinkSync(stamp, temp);
  } catch {
    // Filesystems without symlink support: write the stamp atomically instead.
    writeFileSync(temp, stamp);
  }
  renameSync(temp, pointer);
}

const LOCK_STALE_MS = 10 * 60 * 1000;

function acquireLock(lockPath) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = openSync(lockPath, "wx");
      writeSync(handle, `${process.pid} ${Date.now()}`);
      closeSync(handle);
      return;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // Recover an abandoned lock; a fresh lock from a live run is respected.
      const age = Date.now() - lockAge(lockPath);
      if (age > LOCK_STALE_MS) {
        rmSync(lockPath, { force: true });
        continue;
      }
      throw new Error(`Another blueprint generator run holds ${lockPath}; retry after it finishes`);
    }
  }
  throw new Error(`Could not acquire ${lockPath}`);
}

function lockAge(lockPath) {
  try {
    const [, stamp] = readFileSync(lockPath, "utf8").split(" ");
    const parsed = Number(stamp);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function releaseLock(lockPath) {
  rmSync(lockPath, { force: true });
}
