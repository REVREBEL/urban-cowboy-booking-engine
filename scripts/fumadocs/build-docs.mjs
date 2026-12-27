#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Both Pages and Worker export builds share generated source assets and out/.
// Hold the lock through any Worker packaging/upload as well as the build.
export function withDocsBuildLock(projectRoot, run) {
  const lock = join(projectRoot, ".docs-build.lock");
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error("Documentation build already running (or stale .docs-build.lock); retry after confirming no build is active");
    }
    throw error;
  }
  try {
    return run();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

// All arguments are fixed internal commands. Windows pnpm may be a .cmd shim.
export function runDocsCommand(projectRoot, args, env) {
  const result = spawnSync("pnpm", args, {
    cwd: projectRoot, env, stdio: "inherit", shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Command failed: pnpm " + args.join(" "));
}

export function buildDocs(projectRoot, env) {
  runDocsCommand(projectRoot, ["run", "docs:prepare"], env);
  runDocsCommand(projectRoot, ["--filter", "@urban-cowboy/docs", "run", "build"], env);
  runDocsCommand(projectRoot, ["exec", "node", "scripts/fumadocs/finalize-docs-assets.mjs", "docs-app/out"], env);
  runDocsCommand(projectRoot, ["exec", "node", "scripts/fumadocs/generate-legacy-doc-redirects.mjs", "docs-app/out"], env);
  const apiOut = join(projectRoot, "docs-app", "out", "api");
  mkdirSync(apiOut, { recursive: true });
  cpSync(join(projectRoot, "docs", "api"), apiOut, { recursive: true });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    withDocsBuildLock(root, () => buildDocs(root, process.env));
  } catch (error) {
    console.error("Docs build failed: " + error.message);
    process.exitCode = 1;
  }
}
