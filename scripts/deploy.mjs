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
  console.log("Usage: pnpm run deploy [prod|staging|admin|docs] [--dry-run|--render-only]");
  console.log("Admin dry-run validates deployment configuration only; admin render-only is unsupported.");
  process.exit(0);
}
if (positionals.length > 1) fail("Select exactly one deployment target");
const name = positionals[0] ?? "prod";
if (!Object.hasOwn(targets, name)) fail("Unknown target " + JSON.stringify(name) + ". Options: " + Object.keys(targets).join(", "));
if (values["render-only"] && values["dry-run"]) fail("Choose either --render-only or --dry-run");
const target = targets[name];
if (values["render-only"] && target.render === false) fail("Admin render-only is unsupported; use --dry-run to validate its configuration");
const args = [...target.args];
if (values["render-only"]) args.push("--render-only");
if (values["dry-run"]) args.push(target.check ?? "--dry-run");

const result = spawnSync(process.execPath, [join(root, "scripts", target.script), ...args], {
  cwd: root,
  stdio: "inherit",
});
if (result.error) fail("Could not start " + name + " deployment: " + result.error.message);
process.exit(result.status ?? 1);
