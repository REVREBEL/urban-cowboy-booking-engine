#!/usr/bin/env node
/**
 * Urban Cowboy deployment: render public Worker bindings from the shared .env
 * and pass explicitly allowlisted private bindings using --secrets-file.
 *
 * pnpm run deploy                deploy code, rendered vars and Worker secrets
 * pnpm run deploy:render         generate the ignored config, no remote writes
 * pnpm run deploy:check          build + Wrangler dry-run, no remote writes
 *
 * The committed wrangler.toml is a template. Never deploy it directly.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const args = new Set(argv);
const option = (name) => {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) fail("Missing value for " + name);
  if (argv.lastIndexOf(name) !== index) fail("Duplicate option " + name);
  return value;
};
const configArg = option("--config");
const envFlag = option("--env");
if (envFlag && envFlag !== "staging") fail("Unsupported Wrangler environment: " + envFlag);
const configTemplate = configArg ? resolve(root, configArg) : join(root, "wrangler.toml");
const renderedConfig = configTemplate === join(root, "wrangler.toml")
  ? join(root, envFlag === "staging" ? ".wrangler.staging.generated.toml" : ".wrangler.generated.toml")
  : join(root, "." + configTemplate.split("/").at(-1).replace(/\.toml$/, envFlag === "staging" ? ".staging.generated.toml" : ".generated.toml"));
const renderOnly = args.has("--render-only");
if (!renderOnly && configTemplate !== join(root, "wrangler.toml")) fail("CF deploy requires the approved booking template");
const dryRun = args.has("--dry-run");
const envArg = option("--env-file");
const sourcePath = envArg ? resolve(root, envArg) : join(root, ".env");
const workerSecretNames = ["WEBFLOW_CMS_API_TOKEN", "ADMIN_TOKEN"];
const requiredVars = [
  "MEWS_CLIENT",
  "MEWS_BASE_URL",
  "MEWS_APP_BASE_URL",
  "MEWS_HOTEL_ID",
  "MEWS_CONFIG_ID",
  // Baseline Webflow content must never deploy silently empty/default.
  "WEBFLOW_SITE_ID",
  "WEBFLOW_RATE_CARD_COLLECTION_ID",
  "WEBFLOW_CONTENT_SETTINGS_COLLECTION_ID",
  "WEBFLOW_POLICY_LANGUAGE_ITEM_ID",
  "WEBFLOW_ADD_ON_COLLECTION_ID",
  "WEBFLOW_ROOM_TYPE_COLLECTION_ID",
  "WEBFLOW_LOCATION_COLLECTION_ID",
  "WEBFLOW_BUILDING_COLLECTION_ID",
  "WEBFLOW_AMENITY_COLLECTION_ID",
  "WEBFLOW_PHOTO_HOTSPOT_COLLECTION_ID",
  "WEBFLOW_LOCATION_ITEM_ID",
];
const requiredWebflowFlags = [
  "CONTENT_SOURCE",
  "CONTENT_SOURCE_POLICY_LANGUAGE",
  "CONTENT_SOURCE_SITE_SETTINGS",
  "CONTENT_SOURCE_ADD_ONS",
  "CONTENT_SOURCE_ROOM_GALLERIES",
  "PHOTO_HOTSPOT_SOURCE",
];
const requiredSecrets = ["ADMIN_TOKEN"];


function fail(message) {
  console.error("Deploy configuration error: " + message);
  process.exit(1);
}
const productionEnvPath = join(root, ".env");
const stagingEnvPath = join(root, ".env.staging");
function sameEnvFile(first, second) {
  if (!existsSync(first) || !existsSync(second)) return false;
  const a = statSync(first);
  const b = statSync(second);
  return a.dev === b.dev && a.ino === b.ino;
}
function requireStagingEnvFile() {
  if (sourcePath !== stagingEnvPath) {
    fail("Staging deployment requires a separate .env.staging file; production .env cannot be used to render, check or deploy staging");
  }
}
if (envFlag === "staging") {
  requireStagingEnvFile();
  if (sameEnvFile(sourcePath, productionEnvPath)) fail("Staging environment file must not reference production .env");
} else if (sourcePath === stagingEnvPath || sameEnvFile(sourcePath, stagingEnvPath)) {
  fail("Staging environment file requires --env staging");
}
if (!existsSync(sourcePath)) fail("Shared environment file missing: " + sourcePath);
if (!existsSync(configTemplate)) fail("Missing Wrangler config: " + configTemplate);
const envText = readFileSync(sourcePath, "utf8");
// Duplicate assignments in a shared .env are dangerous: later demo values can
// silently override production credentials. Fail before any build or deploy.
const assignments = [...envText.matchAll(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=/gm)];
const seen = new Set();
for (const [, key] of assignments) {
  if (seen.has(key)) fail("Duplicate .env key " + key + "; keep one active value per key");
  seen.add(key);
}
const fromFile = parseEnv(envText);
// The selected file is authoritative for application runtime bindings.
// Cloudflare credentials may come from the process environment, as in CI.
const value = (key) => fromFile[key]?.trim();
const accountId = value("CLOUDFLARE_ACCOUNT_ID") || process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = (process.env.CLOUDFLARE_API_TOKEN || value("CLOUDFLARE_API_TOKEN") || "")
  .replace(/^Bearer\s+/i, "").trim();

if (!accountId || !/^[0-9a-f]{32}$/i.test(accountId)) fail("Missing/invalid CLOUDFLARE_ACCOUNT_ID");
const expectedAccountId = "4c154709ffe87621073f9ecfa86a57dd";
if (accountId.toLowerCase() !== expectedAccountId) {
  fail("Cloudflare account mismatch. Urban Cowboy belongs to " + expectedAccountId + ", but .env points to " + accountId);
}
if (process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.CLOUDFLARE_ACCOUNT_ID.toLowerCase() !== expectedAccountId) {
  fail("Shell CLOUDFLARE_ACCOUNT_ID conflicts with the Urban Cowboy account. Unset or correct it.");
}
for (const key of requiredVars) if (!value(key)) fail("Missing required " + key);
for (const key of requiredVars.filter((name) => name.startsWith("WEBFLOW_"))) {
  if (!/^[0-9a-f]{24}$/i.test(value(key))) {
    fail(key + " must be a 24-character Webflow identifier");
  }
}
for (const key of requiredWebflowFlags) {
  const flag = value(key);
  if (!flag) fail("Missing required baseline content flag " + key);
  if (flag.toLowerCase() !== "webflow") {
    fail(key + " must remain webflow for the baseline deployment; cutover requires the reviewed Gate 2 runbook");
  }
}
if (!renderOnly) {
  for (const key of requiredSecrets) if (!value(key)) fail("Missing required Worker secret " + key);
  if (!dryRun && !apiToken) fail("Missing CLOUDFLARE_API_TOKEN");
}

let template = readFileSync(configTemplate, "utf8");
if (/^account_id\s*=/m.test(template)) fail("Remove hardcoded account_id from the TOML template");
if (!template.includes('[[d1_databases]]')) fail("Missing D1 database configuration");
const envSection = envFlag
  ? (() => {
      const at = template.search(new RegExp("^\\[env\\." + envFlag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\]", "m"));
      if (at === -1) fail("Missing [env." + envFlag + "] section in the Wrangler config");
      return template.slice(at);
    })()
  : null;
// Named-environment sections override the top-level declarations, exactly as
// the Wrangler CLI merges them; guards therefore run against the section.
const guardScope = envSection ?? template;
const scopeMatch = (re) => guardScope.match(re);
const workerName = scopeMatch(/^\s*name\s*=\s*"([^"]+)"\s*$/m)?.[1];
const databaseName = scopeMatch(/^\s*database_name\s*=\s*"([^"]+)"\s*$/m)?.[1];
const databaseId = scopeMatch(/^\s*database_id\s*=\s*"([^"]+)"\s*$/m)?.[1];
const approvedTargets = {
  "book-urbancowboy": {
    databaseName: "urban-cowboy-content",
    databaseId: "0d09ca5a-74fe-4e83-a058-b8aa5fb21562",
  },
  "book-catskills-urbancowboy": {
    databaseName: "urban-cowboy-content",
    databaseId: "0d09ca5a-74fe-4e83-a058-b8aa5fb21562",
  },
  "book-staging-urbancowboy": {
    databaseName: "urban-cowboy-content-staging",
    databaseId: "201fa7ba-a04e-414d-95f6-67a18a1e599e",
  },
};
if (envFlag === "staging" && workerName !== "book-staging-urbancowboy") {
  fail("Named staging environment must explicitly declare the dedicated staging Worker");
}
if (!envFlag && workerName === "book-staging-urbancowboy") {
  fail("Staging Worker requires --env staging");
}
const approvedTarget = approvedTargets[workerName];
if (!approvedTarget || databaseName !== approvedTarget.databaseName || databaseId !== approvedTarget.databaseId) {
  fail("Worker name and D1 binding do not match an approved Urban Cowboy environment");
}
if (workerName === "book-staging-urbancowboy") {
  if (!guardScope.includes('pattern = "book-staging.urbancowboy.revrebel.io"') ||
      guardScope.includes('pattern = "book.urbancowboy.revrebel.io"') ||
      guardScope.includes('pattern = "book-catskills.urbancowboy.revrebel.io"')) {
    fail("Staging Worker must use only book-staging.urbancowboy.revrebel.io");
  }
  const triggersHeader = envSection ? "env\\.staging\\.triggers" : "triggers";
  const emptyStagingCrons = new RegExp("^\\s*\\[" + triggersHeader + "\\]\\s*(?:#[^\\n]*)?\\n[ \\t]*crons[ \\t]*=[ \\t]*\\[[ \\t]*\\][ \\t]*(?:#[^\\n]*)?$", "m");
  if (!emptyStagingCrons.test(guardScope) || /crons\s*=\s*\[\s*"/.test(guardScope)) {
    fail("Staging Worker must explicitly disable production scheduled triggers with crons = []");
  }
  if (!guardScope.includes('id = "c94ac8389aa84282991859c8935e0df8"') ||
      guardScope.includes('id = "3bfe21477c2640289fb9af878b965706"')) {
    fail("Staging Worker must use its dedicated calendar cache namespace");
  }
  requireStagingEnvFile();
}
const substituted = [];
template = template.replace(
  /^(\s*)([A-Z][A-Z0-9_]*)\s*=\s*"__ENV_([A-Z][A-Z0-9_]*)__"\s*$/gm,
  (line, indent, key, referencedKey) => {
    if (key !== referencedKey) fail("Mismatched environment template variable: " + key);
    if (workerSecretNames.includes(key) || key.startsWith("CLOUDFLARE_")) {
      fail("Secret or Cloudflare credential attempted as a plaintext Worker variable: " + key);
    }
    substituted.push(key);
    const v = value(key);
    // Omit optional bindings rather than deploying empty strings.
    return v ? indent + key + " = " + JSON.stringify(v) : "";
  },
);
if (substituted.length === 0 || /__ENV_[A-Z][A-Z0-9_]*__/.test(template)) {
  fail("Unresolved or missing Wrangler variable placeholders");
}
// Account must appear before all TOML tables, not inside [[d1_databases]].
template = "account_id = " + JSON.stringify(accountId) + "\n" + template;

// Nonsecret values, but keep file private and outside version control anyway.
writeFileSync(renderedConfig, template, { encoding: "utf8", mode: 0o600 });
console.log("Rendered " + substituted.length + " Worker variable declarations from " + sourcePath);
console.log("Mews API endpoint: " + value("MEWS_BASE_URL") + (renderOnly ? " (render-only)" : ""));
console.log("Configuration: " + renderedConfig.split("/").at(-1) + " (gitignored)");
if (renderOnly) process.exit(0);

const mode = envFlag === "staging" ? "staging" : "production";
const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId.toLowerCase(),
  UC_CF_PROJECT: "booking", UC_CF_BOOKING_MODE: mode,
  UC_CF_BOOKING_VARS: JSON.stringify(Object.fromEntries(substituted
    .filter(key => value(key)).map(key => [key, value(key)]))),
  UC_CF_HAS_WEBFLOW_SECRET: value("WEBFLOW_CMS_API_TOKEN") ? "1" : "0",
};
if (apiToken) env.CLOUDFLARE_API_TOKEN = apiToken;
const cf = join(root, "node_modules", ".bin", "cf");
if (!existsSync(cf)) fail("Install dependencies with pnpm install --frozen-lockfile before deploying");

function run(command, commandArgs) {
  const proc = spawnSync(command, commandArgs, { cwd: root, env, stdio: "inherit" });
  if (proc.error) fail("Could not start " + command + ": " + proc.error.message);
  if (proc.status !== 0) throw new Error(`Command failed (${proc.status ?? "unknown"}): ${command}`);
}

// The prebuilt output directory is shared by the two booking modes. Do not
// allow a competing build to replace the artifact between build and deploy.
const lock = join(root, ".cf-deploy-output.lock");
try { mkdirSync(lock, { mode: 0o700 }); }
catch (error) {
  if (error.code === "EEXIST") fail("Cloudflare deployment already running; inspect the output lock");
  throw error;
}
const releaseLock = () => rmSync(lock, { recursive: true, force: true });
process.once("exit", releaseLock);
try {
  run("pnpm", ["exec", "vite", "build", "--mode", mode]);
  // Verify the actual artifact, not just the template that was rendered.
  const output = join(root, ".cloudflare", "output", "v1");
  const build = JSON.parse(readFileSync(join(output, "config.json"), "utf8"));
  const worker = JSON.parse(readFileSync(join(output, "workers", "default", "worker.config.json"), "utf8"));
  const expectedCache = mode === "staging" ? "c94ac8389aa84282991859c8935e0df8" : "3bfe21477c2640289fb9af878b965706";
  if (build.settings?.accountId !== accountId.toLowerCase() || build.buildContext?.mode !== mode ||
      worker.name !== workerName || worker.env?.DB?.id !== databaseId ||
      worker.env?.CALENDAR_CACHE?.id !== expectedCache ||
      (mode === "staging" && worker.triggers?.some(trigger => trigger.type === "scheduled"))) {
    throw new Error("CF build output does not match the approved booking deployment target");
  }
  const flags = ["deploy", "--prebuilt", "--mode", mode, "--no-provision"];
  if (dryRun) {
    run(cf, [...flags, "--dry-run"]);
    console.log("Dry-run passed. No Worker secrets uploaded and no deployment performed.");
  } else {
    const temp = mkdtempSync(join(tmpdir(), "uc-worker-secrets-"));
    const secretsFile = join(temp, "worker-secrets.json");
    try {
      // Only worker-facing secrets. Never upload the Cloudflare API token or
      // other shared-project credentials to the Worker.
      const secrets = Object.fromEntries(workerSecretNames
        .filter((key) => value(key))
        .map((key) => [key, value(key)]));
      writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
      run(cf, [...flags, "--secrets-file", secretsFile]);
      console.log("Worker deployed with rendered vars and approved secrets.");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

} finally { process.removeListener("exit", releaseLock); releaseLock(); }
