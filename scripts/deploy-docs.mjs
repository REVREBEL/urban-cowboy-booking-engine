#!/usr/bin/env node
// Build and deploy the static documentation export. No booking or admin bindings.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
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
const fromFile = existsSync(source) ? parseEnv(readFileSync(source, "utf8")) : {};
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
function run(args, env) {
  const result = spawnSync("pnpm", args, { cwd: root, env, stdio: "inherit" });
  if (result.error) fail("Could not start pnpm: " + result.error.message);
  if (result.status !== 0) fail("Command failed: pnpm " + args.join(" "));
}
run(["run", "docs:build"], buildEnv);
run(["run", "docs:smoke"], buildEnv);
if (renderOnly) {
  console.log("Docs root export built and validated. No deployment performed.");
  process.exit(0);
}
const deploymentEnv = { ...buildEnv, CLOUDFLARE_ACCOUNT_ID: expectedAccountId };
if (token && !dryRun) deploymentEnv.CLOUDFLARE_API_TOKEN = token;
run(["exec", "wrangler", "deploy", "--config", "wrangler.docs.toml", ...(dryRun ? ["--dry-run"] : [])], deploymentEnv);
