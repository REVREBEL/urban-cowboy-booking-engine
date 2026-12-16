import { bindings, defineConfig, defineWorker, triggers } from "cf/config";

const ADMIN_ACCESS_AUD = "4bf8d1515fc028e57532548fc1687b5750d68f534a7d0cee0c1542cdf99a3255";

const textBinding = (name: string, fallback?: string) => {
  const value = process.env[name]?.trim() || fallback;
  return value === undefined ? undefined : bindings.text(value);
};

export default defineConfig({
  worker: defineWorker({
    name: "be-admin-urbancowboy",
    domains: ["be-admin.urbancowboy.revrebel.io"],
    // Custom hostname is served by Cloudflare for SaaS on the revrebel.io provider zone.
    triggers: [triggers.fetch({ pattern: "be-admin.urbancowboy.com/*", zone: "revrebel.io" })],
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-11-23",
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // Deployed nonsecret defaults keep preview builds usable. The root deploy
      // wrapper pins the production values before uploading a version.
      CF_ACCESS_TEAM_DOMAIN: textBinding("CF_ACCESS_TEAM_DOMAIN"),
      CF_ACCESS_AUD: textBinding("CF_ACCESS_AUD", ADMIN_ACCESS_AUD),
      ADMIN_EMAILS: textBinding("ADMIN_EMAILS"),
      ADMIN_GROUPS: textBinding("ADMIN_GROUPS"),
      PORTFOLIO_ADMIN_EMAILS: textBinding("PORTFOLIO_ADMIN_EMAILS"),
      PORTFOLIO_ADMIN_GROUPS: textBinding("PORTFOLIO_ADMIN_GROUPS"),
      PROPERTY_GRANTS: textBinding("PROPERTY_GRANTS"),
      TENANT_ID: textBinding("TENANT_ID"),
      // Server-only. The same-origin proxy forwards the verified assertion to
      // this origin, so the booking Worker must use the same Access AUD.
      API_BASE_URL: textBinding("API_BASE_URL"),
      API_REQUEST_TIMEOUT_MS: textBinding("API_REQUEST_TIMEOUT_MS"),
      // Declared so local dev can expose the opt-in flag at runtime. The
      // deployment wrapper never supplies it, and preview-auth additionally
      // requires a non-production runtime before it can take effect.
      ADMIN_LOCAL_PREVIEW: bindings.text(process.env.ADMIN_LOCAL_PREVIEW === "1" ? "1" : ""),
    },
  }),
});
