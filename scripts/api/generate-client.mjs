import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const run = spawnSync("pnpm", ["exec", "orval", "--config", "orval.config.ts"], { cwd: root, stdio: "inherit" });
if (run.status !== 0) throw new Error("Orval generation failed");
const file = resolve(root, "src/lib/api/generated/client.ts");
// Orval 8.56 emits an unused Zod import with the fetch client. Remove it
// only if Zod is not used by generated executable code.
const output = readFileSync(file, "utf8");
const withoutImport = output.replace(/import\s*\{\s*z as zod\s*\}\s*from 'zod';\n/, "");
if (!/\bzod\s*\./.test(withoutImport.replace(/\/\*[\s\S]*?\*\//g, ""))) writeFileSync(file, withoutImport);
