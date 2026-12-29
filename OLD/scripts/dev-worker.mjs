import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const envPath = resolve(root, ".env");
const devVarsPath = resolve(root, ".dev.vars");
const project = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
const devVars = existsSync(devVarsPath) ? parseEnv(readFileSync(devVarsPath, "utf8")) : {};
const bindingNames = [
  "MEWS_CLIENT", "MEWS_BASE_URL", "MEWS_APP_BASE_URL", "MEWS_HOTEL_ID", "MEWS_CONFIG_ID",
  "MEWS_ADULT_AGE_CATEGORY_ID", "MEWS_CHILD_AGE_CATEGORY_ID", "WEBHOOK_EVENTS",
  "CF_ACCESS_TEAM_DOMAIN", "CF_ACCESS_AUD", "ADMIN_EMAILS", "ADMIN_GROUPS",
  "PORTFOLIO_ADMIN_EMAILS", "PORTFOLIO_ADMIN_GROUPS", "PROPERTY_GRANTS", "TENANT_ID",
];
const selected = Object.fromEntries(bindingNames.flatMap(key => {
  const value = project[key]?.trim();
  return value ? [[key, value]] : [];
}));
const eventSecrets = Object.fromEntries(["OPENAI_API_KEY", "GOOGLE_MAPS_API_KEY"].flatMap(key => {
  const secret = devVars[key]?.trim() || project[key]?.trim() || process.env[key]?.trim();
  return secret ? [[key, secret]] : [];
}));
const env = { ...process.env, ...eventSecrets, UC_CF_PROJECT: "booking",
  UC_CF_BOOKING_VARS: JSON.stringify(selected),
  UC_CF_LOCAL_DEV_PREVIEW: devVars.LOCAL_DEV_PREVIEW === "1" ? "1" : "0",
  ADMIN_TOKEN: devVars.ADMIN_TOKEN || project.ADMIN_TOKEN || process.env.ADMIN_TOKEN || randomBytes(32).toString("hex"),
  VITE_SHOW_API_DEBUGGER: "true" };
const build = spawnSync("pnpm", ["exec", "vite", "build", "--mode", "development"], { cwd: root, stdio: "inherit", env });
if (build.error || build.status !== 0) process.exit(build.status ?? 1);
const workerPort = process.env.UC_CF_DEV_PORT?.trim() || "8787";
const result = spawnSync("pnpm", ["exec", "vite", "--mode", "development", "--port", workerPort, "--host", "127.0.0.1", "--strictPort", ...process.argv.slice(2)], { cwd: root, stdio: "inherit", env });
process.exit(result.status ?? 1);
