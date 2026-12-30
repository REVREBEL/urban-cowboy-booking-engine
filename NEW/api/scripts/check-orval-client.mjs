#!/usr/bin/env node
// Regenerates the Orval client from NEW/api/contracts/openapi.yaml, typechecks it,
// and ensures the committed generated client has zero drift.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const clientFile = resolve(apiRoot, "client/generated/client.ts");

const orval = spawnSync("pnpm", ["exec", "orval", "--config", "orval.config.ts"], {
  cwd: apiRoot,
  stdio: "inherit",
});
if (orval.status !== 0) {
  throw new Error("Orval client generation failed");
}

// Orval 8.56 emits an unused Zod import with the fetch client.
const output = readFileSync(clientFile, "utf8");
const withoutImport = output.replace(/import\s*\{\s*z as zod\s*\}\s*from 'zod';\n/, "");
if (!/\bzod\s*\./.test(withoutImport.replace(/\/\*[\s\S]*?\*\//g, ""))) {
  writeFileSync(clientFile, withoutImport);
}

const tsc = spawnSync(
  "pnpm",
  [
    "exec",
    "tsc",
    "--noEmit",
    "--target",
    "ES2023",
    "--module",
    "ESNext",
    "--moduleResolution",
    "Bundler",
    "--lib",
    "ES2023,DOM,DOM.Iterable",
    "--skipLibCheck",
    "client/generated/client.ts",
  ],
  { cwd: apiRoot, stdio: "inherit" },
);
if (tsc.status !== 0) {
  throw new Error("Generated Orval client failed TypeScript typecheck");
}

const diff = spawnSync("git", ["diff", "--exit-code", "--", "client/generated/client.ts"], {
  cwd: apiRoot,
  stdio: "inherit",
});
if (diff.status !== 0) {
  throw new Error("Generated Orval client is out of date with contracts/openapi.yaml");
}

console.log("  ok  Orval client matches contracts/openapi.yaml and passes tsc --noEmit");
