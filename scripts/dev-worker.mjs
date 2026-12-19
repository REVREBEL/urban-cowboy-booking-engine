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
  "MEWS_ADULT_AGE_CATEGORY_ID", "MEWS_CHILD_AGE_CATEGORY_ID", "WEBFLOW_SITE_ID",
  "WEBFLOW_RATE_CARD_COLLECTION_ID", "WEBFLOW_CONTENT_SETTINGS_COLLECTION_ID",
  "WEBFLOW_POLICY_LANGUAGE_ITEM_ID", "WEBFLOW_ADD_ON_COLLECTION_ID", "WEBFLOW_ROOM_TYPE_COLLECTION_ID",
  "WEBFLOW_LOCATION_COLLECTION_ID", "WEBFLOW_BUILDING_COLLECTION_ID", "WEBFLOW_AMENITY_COLLECTION_ID",
  "WEBFLOW_PHOTO_HOTSPOT_COLLECTION_ID", "WEBFLOW_LOCATION_ITEM_ID", "WEBHOOK_EVENTS",
  "CF_ACCESS_TEAM_DOMAIN", "CF_ACCESS_AUD", "ADMIN_EMAILS", "ADMIN_GROUPS",
  "PORTFOLIO_ADMIN_EMAILS", "PORTFOLIO_ADMIN_GROUPS", "PROPERTY_GRANTS", "TENANT_ID",
  "CONTENT_SOURCE", "CONTENT_SOURCE_POLICY_LANGUAGE", "CONTENT_SOURCE_SITE_SETTINGS",
  "CONTENT_SOURCE_ADD_ONS", "CONTENT_SOURCE_ROOM_GALLERIES", "PHOTO_HOTSPOT_SOURCE",
];
const selected = Object.fromEntries(bindingNames.flatMap(key => {
  const value = project[key]?.trim();
  return value ? [[key, value]] : [];
}));
const env = { ...process.env, UC_CF_PROJECT: "booking",
  UC_CF_BOOKING_VARS: JSON.stringify(selected),
  UC_CF_LOCAL_DEV_PREVIEW: devVars.LOCAL_DEV_PREVIEW === "1" ? "1" : "0",
  ADMIN_TOKEN: devVars.ADMIN_TOKEN || project.ADMIN_TOKEN || process.env.ADMIN_TOKEN || randomBytes(32).toString("hex"),
  WEBFLOW_CMS_API_TOKEN: devVars.WEBFLOW_CMS_API_TOKEN || project.WEBFLOW_CMS_API_TOKEN || process.env.WEBFLOW_CMS_API_TOKEN || "",
  UC_CF_HAS_WEBFLOW_SECRET: (devVars.WEBFLOW_CMS_API_TOKEN || project.WEBFLOW_CMS_API_TOKEN || process.env.WEBFLOW_CMS_API_TOKEN) ? "1" : "0",
  VITE_SHOW_API_DEBUGGER: "true" };
const build = spawnSync("pnpm", ["exec", "vite", "build", "--mode", "development"], { cwd: root, stdio: "inherit", env });
if (build.error || build.status !== 0) process.exit(build.status ?? 1);
const workerPort = process.env.UC_CF_DEV_PORT?.trim() || "8787";
const result = spawnSync("pnpm", ["exec", "vite", "--mode", "development", "--port", workerPort, "--host", "127.0.0.1", "--strictPort", ...process.argv.slice(2)], { cwd: root, stdio: "inherit", env });
process.exit(result.status ?? 1);
