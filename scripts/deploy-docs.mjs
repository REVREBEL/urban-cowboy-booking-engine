#!/usr/bin/env node
// Build and deploy the static documentation export. No booking or admin bindings.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocs, runDocsCommand, withDocsBuildLock } from "./fumadocs/build-docs.mjs";
import { parseArgs, parseEnv } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const expectedAccountId = "4c154709ffe87621073f9ecfa86a57dd";
function fail(message) {
  console.error("Docs deploy configuration error: " + message);
  process.exit(1);
}
let values;
try {
  ({ values } = parseArgs({
    strict: true,
    options: {
      "render-only": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      check: { type: "boolean", default: false },
    },
  }));
} catch (error) {
  fail(error.message);
}
const renderOnly = values["render-only"];
const dryRun = values["dry-run"] || values.check;
if (renderOnly && dryRun) fail("Choose either --render-only or --dry-run");

const source = join(root, ".env");
const envText = existsSync(source) ? readFileSync(source, "utf8") : "";
const credentialKeys = new Set();
for (const [, key] of envText.matchAll(/^\s*(?:export\s+)?(CLOUDFLARE_ACCOUNT_ID|CLOUDFLARE_API_TOKEN)\s*=/gm)) {
  if (credentialKeys.has(key)) fail("Duplicate .env key " + key);
  credentialKeys.add(key);
}
const fromFile = parseEnv(envText);
const accountIds = [process.env.CLOUDFLARE_ACCOUNT_ID, fromFile.CLOUDFLARE_ACCOUNT_ID]
  .map((value) => value?.trim().toLowerCase()).filter(Boolean);
if (accountIds.some((id) => id !== expectedAccountId)) fail("Cloudflare account mismatch. Urban Cowboy belongs to " + expectedAccountId);
const token = (process.env.CLOUDFLARE_API_TOKEN || fromFile.CLOUDFLARE_API_TOKEN || "")
  .replace(/^Bearer\s+/i, "").trim();
if (!renderOnly && !dryRun && (!accountIds.length || !token)) {
  fail("Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN");
}

const buildEnv = { ...process.env, DOCS_BASE_PATH: "/" };
// Build steps do not need Cloudflare deployment credentials.
delete buildEnv.CLOUDFLARE_API_TOKEN;
delete buildEnv.CLOUDFLARE_ACCOUNT_ID;
try {
  withDocsBuildLock(root, () => {
    buildDocs(root, buildEnv);
    runDocsCommand(root, ["run", "docs:smoke"], buildEnv);
    if (renderOnly) {
      console.log("Docs root export built and validated. No deployment performed.");
      return;
    }
    const deploymentEnv = { ...buildEnv, CLOUDFLARE_ACCOUNT_ID: expectedAccountId };
    if (token && !dryRun) deploymentEnv.CLOUDFLARE_API_TOKEN = token;
    // Static CF deployment also writes the root Build Output directory.
    const lock = join(root, ".cf-deploy-output.lock");
    try { mkdirSync(lock, { mode: 0o700 }); }
    catch (error) {
      if (error.code === "EEXIST") throw new Error("Cloudflare deployment already running; inspect the output lock");
      throw error;
    }
    try {
      runDocsCommand(root, ["exec", "cf", "deploy", "docs-app/out", "--mode", "docs", "--no-provision", ...(dryRun ? ["--dry-run"] : [])], deploymentEnv);
    } finally { rmSync(lock, { recursive: true, force: true }); }
  });
} catch (error) {
  fail(error.message);
}
