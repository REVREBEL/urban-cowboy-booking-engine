/**
 * Guarded, read-only remote D1 capture for the COW-141 blueprint generators.
 *
 * Every remote call goes through here so the approved-account guard, the
 * rendered-config pin and the identifier allowlist cannot drift between the
 * schema reference and the migration inventory.
 *
 * Read-only by construction: only SELECT and pragma_* statements are built,
 * and every identifier is validated against a strict allowlist first.
 */
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertApprovedTarget, D1_TARGET } from "../../lib/d1-target.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const cli = join(root, "node_modules", ".bin", "wrangler");
const envPath = join(root, ".env");
const configPath = join(root, ".wrangler.generated.toml");

/** Wrangler prints an ANSI banner before the JSON payload. */
const JSON_START = /^\s*\[\s*$/m;

export const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** Reject anything that is not a plain lowercase SQL identifier. */
export function assertIdentifier(value, label = "identifier") {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) {
    throw new Error(`Refusing to query: ${label} ${JSON.stringify(value)} is not a plain SQL identifier`);
  }
  return value;
}

/** Escape a value for use inside a single-quoted SQL string literal. */
export function quote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function renderConfig() {
  const result = spawnSync(process.execPath, [join(root, "scripts/deploy-worker.mjs"), "--render-only"], {
    cwd: root,
    encoding: "utf8",
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Error("Could not render the Wrangler configuration");
}

/**
 * Verify the rendered config belongs to the approved account and database, then
 * return the environment to run Wrangler with. Ambient credentials are never
 * used: the token and account come from assertApprovedTarget.
 */
export function approvedEnv() {
  const { accountId, token } = assertApprovedTarget(envPath);
  if (!existsSync(configPath)) renderConfig();
  const config = readFileSync(configPath, "utf8");
  if (!config.startsWith(`account_id = "${accountId}"\n`)) {
    throw new Error("Rendered Wrangler config does not match the approved Cloudflare account");
  }
  if (!config.includes(`database_id = "${D1_TARGET.databaseId}"`)) {
    throw new Error("Rendered Wrangler config does not match the approved D1 database");
  }
  return {
    ...process.env,
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CI: "1",
  };
}

/**
 * Run one multi-statement read-only batch against the approved remote database.
 * A single batch is a single API request, so every statement in it observes the
 * same database state.
 */
export function capture(sql) {
  const env = approvedEnv();
  const result = spawnSync(
    cli,
    [
      "d1",
      "execute",
      D1_TARGET.dbName,
      "--remote",
      "--config",
      configPath,
      "--command",
      sql,
      "--json",
    ],
    {
      cwd: root,
      env,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      // A stalled Wrangler request must fail the capture, not hang it.
      timeout: 120_000,
    },
  );
  if (result.error) throw new Error(`D1 capture failed: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`D1 capture failed: ${(result.stderr || result.stdout || "").slice(0, 400)}`);
  }
  const start = result.stdout.search(JSON_START);
  if (start === -1) throw new Error("D1 capture returned no JSON payload");
  return JSON.parse(result.stdout.slice(start)).flatMap((block) => block.results ?? []);
}

/**
 * Write a JSON/Markdown report pair atomically: stage both files, then rename.
 * A lock prevents two generator runs from interleaving the pair.
 */
export function writePair(lockPath, files) {
  const token = `${process.pid}`;
  let handle;
  try {
    handle = openLock(lockPath, token);
  } catch {
    throw new Error(`Another blueprint generator run holds ${lockPath}; retry after it finishes`);
  }
  const staged = [];
  try {
    for (const [path, body] of Object.entries(files)) {
      const temp = `${path}.${token}.tmp`;
      writeFileSync(temp, body);
      staged.push([temp, path]);
    }
    for (const [temp, path] of staged) renameSync(temp, path);
  } finally {
    staged.forEach(([temp]) => {
      if (existsSync(temp)) rmSync(temp, { force: true });
    });
    rmSync(lockPath, { force: true });
    if (handle) closeSync(handle);
  }
}

function openLock(lockPath, token) {
  // openSync with "wx" is the atomic primitive; the token records the owner.
  const handle = openSync(lockPath, "wx");
  writeSync(handle, token);
  return handle;
}