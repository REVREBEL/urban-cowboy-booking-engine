#!/usr/bin/env node
// Single deployment entry point. Dispatch only to the reviewed target handlers.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targets = {
  prod: { script: "deploy-worker.mjs", args: [] },
  staging: { script: "deploy-worker.mjs", args: ["--env", "staging", "--env-file", ".env.staging"] },
  admin: { script: "deploy-admin.mjs", args: [], check: "--check", render: false },
  docs: { script: "deploy-docs.mjs", args: [] },
};

function fail(message) {
  console.error("Deploy: " + message);
  process.exit(1);
}
let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    strict: true,
    options: {
      "render-only": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
} catch (error) {
  fail(error.message);
}
const { values, positionals } = parsed;
if (values.help) {
  console.log("Usage: pnpm run deploy [prod|staging|admin|docs|all] [--dry-run|--render-only]");
  console.log("Admin dry-run validates deployment configuration only; admin/all render-only is unsupported.");
  process.exit(0);
}
if (positionals.length > 1) fail("Select exactly one deployment target");
const name = positionals[0] ?? "prod";
if (name !== "all" && !Object.hasOwn(targets, name)) fail("Unknown target " + JSON.stringify(name) + ". Options: " + [...Object.keys(targets), "all"].join(", "));
if (values["render-only"] && values["dry-run"]) fail("Choose either --render-only or --dry-run");
const selected = name === "all" ? Object.keys(targets) : [name];
// Validate the whole selection before starting any handlers.
if (values["render-only"] && selected.some((key) => targets[key].render === false)) {
  fail("Admin render-only is unsupported; use --dry-run to validate its configuration");
}

function runTarget(key) {
  const target = targets[key];
  const args = [...target.args];
  if (values["render-only"]) args.push("--render-only");
  if (values["dry-run"]) args.push(target.check ?? "--dry-run");

  const result = spawnSync(process.execPath, [join(root, "scripts", target.script), ...args], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) console.error("Deploy: Could not start " + key + " deployment: " + result.error.message);
  return result.status ?? 1;
}

if (name !== "all") process.exit(runTarget(name));

const completed = [];
const mode = values["dry-run"] ? "check" : "deployment";
for (const [index, key] of selected.entries()) {
  console.error(`Deploy: starting ${key} ${mode}`);
  const status = runTarget(key);
  if (status !== 0) {
    console.error(`Deploy: ${key} failed (exit ${status}); completed: ${completed.join(", ") || "none"}; skipped: ${selected.slice(index + 1).join(", ") || "none"}`);
    process.exit(status);
  }
  completed.push(key);
  console.error(`Deploy: ${key} completed`);
}
console.error(`Deploy: all ${mode}s completed: ${completed.join(", ")}`);
