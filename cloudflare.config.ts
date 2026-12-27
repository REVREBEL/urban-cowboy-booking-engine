import { bindings, defineConfig, triggers } from "cf/config";
import { D1_TARGET, D1_STAGING_TARGET } from "./scripts/lib/d1-target.mjs";

const keys = [
  "MEWS_CLIENT",
  "MEWS_BASE_URL",
  "MEWS_APP_BASE_URL",
  "MEWS_HOTEL_ID",
  "MEWS_CONFIG_ID",
  "MEWS_ADULT_AGE_CATEGORY_ID",
  "MEWS_CHILD_AGE_CATEGORY_ID",
  "WEBHOOK_EVENTS",
  "CF_ACCESS_TEAM_DOMAIN",
  "CF_ACCESS_AUD",
  "ADMIN_EMAILS",
  "ADMIN_GROUPS",
  "PORTFOLIO_ADMIN_EMAILS",
  "PORTFOLIO_ADMIN_GROUPS",
  "PROPERTY_GRANTS",
  "TENANT_ID",
] as const;

export default defineConfig(({ mode }) => {
  const accountId = D1_TARGET.accountId;
  if (mode === undefined) return { accountId };
  if (mode === "docs") {
    return {
      accountId,
      worker: {
        name: "be-docs-urbancowboy",
        compatibilityDate: "2025-05-01",
        workersDev: false,
        domains: ["be-docs.urbancowboy.revrebel.io"],
        triggers: [triggers.fetch({ pattern: "be-docs.urbancowboy.com/*", zone: "revrebel.io" })],
        assets: { htmlHandling: "auto-trailing-slash", notFoundHandling: "404-page" },
      },
    };
  }
  if (!["development", "production", "staging"].includes(mode)) {
    throw new Error("Unsupported booking deployment mode: " + mode);
  }
  const local = mode === "development";
  const staging = mode === "staging";
  const target = staging ? D1_STAGING_TARGET : D1_TARGET;
  if (!local && process.env.UC_CF_BOOKING_MODE !== mode) {
    throw new Error("Use the guarded pnpm deploy command for the selected mode");
  }
  const selected = JSON.parse(process.env.UC_CF_BOOKING_VARS || "{}") as Record<string, string>;
  const text = Object.fromEntries(keys.flatMap(key => {
    const value = selected[key];
    return value ? [[key, bindings.text(value)]] : [];
  }));
  const domains = staging ? ["book-staging.urbancowboy.revrebel.io"] :
    ["book.urbancowboy.revrebel.io", "book-catskills.urbancowboy.revrebel.io"];
  const routes = staging ? ["book-staging.urbancowboy.com/*"] :
    ["book.urbancowboy.com/*", "book-catskills.urbancowboy.com/*"];
  return {
    accountId,
    worker: {
      name: local ? "book-urbancowboy-local" : staging ? "book-staging-urbancowboy" : "book-urbancowboy",
      entrypoint: "worker/index.ts",
      compatibilityDate: "2025-05-01",
      workersDev: false,
      domains: local ? [] : domains,
      triggers: local ? [] : [
        ...routes.map(pattern => triggers.fetch({ pattern, zone: "revrebel.io" })),
        ...(staging ? [] : [triggers.scheduled({ schedule: "*/15 * * * *" })]),
      ],
      // API dispatch, including explicit unknown-route errors, must run before
      // SPA asset fallbacks in every environment. The prefix glob covers the
      // bare path, descendants and percent-encoded separators.
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api*"],
      },
      observability: {
        logs: { enabled: true, headSamplingRate: 1, invocationLogs: true, persist: true },
        traces: { enabled: true, headSamplingRate: 1, persist: true },

      },
      unsafe: { metadata: { observability: { logs: { enabled: true, head_sampling_rate: 1, invocation_logs: true, persist: true }, traces: { enabled: true, head_sampling_rate: 1, persist: true }, issue_detection: { enabled: true } } } },
      env: {
        ...text,
        LOCAL_DEV_PREVIEW: bindings.text(local && process.env.UC_CF_LOCAL_DEV_PREVIEW === "1" ? "1" : "0"),
        ADMIN_TOKEN: bindings.secret(),
        // Optional local secrets are loaded by the development launcher. Remote
        // keys are uploaded separately by the guarded deploy --secrets-file.
        ...(local && process.env.OPENAI_API_KEY ? { OPENAI_API_KEY: bindings.secret() } : {}),
        ...(local && process.env.GOOGLE_MAPS_API_KEY ? { GOOGLE_MAPS_API_KEY: bindings.secret() } : {}),
        DB: bindings.d1({ name: target.dbName, id: target.databaseId }),
        ...(local ? { MEDIA_BUCKET: bindings.r2({ name: "urban-cowboy-media-local" }) } : {}),
        EVENT_IMAGES: bindings.r2({ name: local ? "urban-cowboy-event-images-local" : staging ? "urban-cowboy-event-images-staging" : "urban-cowboy-event-images" }),
        CALENDAR_CACHE: bindings.kv({ id: staging ? "c94ac8389aa84282991859c8935e0df8" : "3bfe21477c2640289fb9af878b965706" }),
        ASSETS: bindings.assets(),
      },
    },
  };
});
