import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, mkdtempSync, mkdirSync, linkSync, symlinkSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));

const baselineEnvLines = [
  "CLOUDFLARE_ACCOUNT_ID=4c154709ffe87621073f9ecfa86a57dd",
  "CLOUDFLARE_API_TOKEN=private-cloudflare-api-token",
  'MEWS_BASE_URL="https://api.mews-demo.com"',
  "MEWS_APP_BASE_URL=https://api.mews-demo.com",
  "MEWS_HOTEL_ID=test-hotel-id",
  "MEWS_CONFIG_ID=test-config-id",
  "MEWS_ADULT_AGE_CATEGORY_ID=test-adult-category",
  "MEWS_CHILD_AGE_CATEGORY_ID=test-child-category",
  "MEWS_CLIENT=REVREBEL Urban Cowboy Booking Engine 1.0.0",
  "WEBFLOW_CMS_API_TOKEN=private-webflow-token",
  "ADMIN_TOKEN=private-admin-token",
  "WEBFLOW_SITE_ID=111111111111111111111111",
  "WEBFLOW_RATE_CARD_COLLECTION_ID=222222222222222222222222",
  "WEBFLOW_CONTENT_SETTINGS_COLLECTION_ID=333333333333333333333333",
  "WEBFLOW_POLICY_LANGUAGE_ITEM_ID=444444444444444444444444",
  "WEBFLOW_ADD_ON_COLLECTION_ID=555555555555555555555555",
  "WEBFLOW_ROOM_TYPE_COLLECTION_ID=666666666666666666666666",
  "WEBFLOW_LOCATION_COLLECTION_ID=777777777777777777777777",
  "WEBFLOW_BUILDING_COLLECTION_ID=888888888888888888888888",
  "WEBFLOW_AMENITY_COLLECTION_ID=999999999999999999999999",
  "WEBFLOW_PHOTO_HOTSPOT_COLLECTION_ID=aaaaaaaaaaaaaaaaaaaaaaaa",
  "WEBFLOW_LOCATION_ITEM_ID=bbbbbbbbbbbbbbbbbbbbbbbb",
  "CONTENT_SOURCE=webflow",
  "CONTENT_SOURCE_POLICY_LANGUAGE=webflow",
  "CONTENT_SOURCE_SITE_SETTINGS=webflow",
  "CONTENT_SOURCE_ADD_ONS=webflow",
  "CONTENT_SOURCE_ROOM_GALLERIES=webflow",
  "PHOTO_HOTSPOT_SOURCE=webflow",
];

test("deployment renderer uses shared .env, keeps credentials private and emits valid config keys", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-render-test-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(root, ".dev.vars"), "MEWS_BASE_URL=https://wrong-environment.example\n");
    writeFileSync(join(root, ".env"), baselineEnvLines.join("\n") + "\n", { mode: 0o600 });

    const result = spawnSync(process.execPath, [
      join(root, "scripts", "deploy-worker.mjs"),
      "--render-only",
    ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.equal(result.status, 0, result.stderr);
    const rendered = readFileSync(join(root, ".wrangler.generated.toml"), "utf8");
    assert.match(rendered, /^account_id = "4c154709ffe87621073f9ecfa86a57dd"$/m);
    assert.ok(rendered.indexOf("account_id = ") < rendered.indexOf("[assets]"),
      "account_id must precede every TOML table");
    assert.doesNotMatch(rendered.slice(rendered.indexOf("[[d1_databases]]")), /^account_id\s*=/m);
    assert.match(rendered, /^MEWS_BASE_URL = "https:\/\/api.mews-demo.com"$/m);
    assert.match(rendered, /^MEWS_HOTEL_ID = "test-hotel-id"$/m);
    assert.match(rendered, /^MEWS_CLIENT = "REVREBEL Urban Cowboy Booking Engine 1.0.0"$/m);
    assert.match(rendered, /^WEBFLOW_SITE_ID = "111111111111111111111111"$/m);
    assert.match(rendered, /^CONTENT_SOURCE_SITE_SETTINGS = "webflow"$/m);
    assert.match(rendered, /^PHOTO_HOTSPOT_SOURCE = "webflow"$/m);
    assert.match(rendered, /^\[\[d1_databases\]\]$/m);
    assert.doesNotMatch(rendered, /__ENV_|private-|wrong-environment|CLOUDFLARE_API_TOKEN\s*=/);
    assert.doesNotMatch(rendered, /^WEBHOOK_EVENTS =/m); // omitted if absent
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("deployment renderer fails when required .env values are missing", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-render-missing-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(root, ".env"), "CLOUDFLARE_ACCOUNT_ID=4c154709ffe87621073f9ecfa86a57dd\n");
    const result = spawnSync(process.execPath, [
      join(root, "scripts", "deploy-worker.mjs"),
      "--render-only",
    ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Missing required MEWS_CLIENT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("deployment renderer rejects a Cloudflare account that does not own Urban Cowboy D1", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-wrong-account-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(root, ".env"), [
      // Must be a valid 32-hex Cloudflare account ID, otherwise the format
      // check rejects it before the ownership check can run.
      "CLOUDFLARE_ACCOUNT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "MEWS_CLIENT=Urban Cowboy Booking Engine",
      "MEWS_BASE_URL=https://api.mews.com",
      "MEWS_APP_BASE_URL=https://app.mews.com",
      "MEWS_HOTEL_ID=test-hotel",
      "MEWS_CONFIG_ID=test-config",
    ].join("\n") + "\n");
    const result = spawnSync(process.execPath,
      [join(root, "scripts", "deploy-worker.mjs"), "--render-only"],
      { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Cloudflare account mismatch/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("deployment renderer rejects a missing Webflow content identifier", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-missing-webflow-id-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    const lines = baselineEnvLines.filter((line) => !line.startsWith("WEBFLOW_LOCATION_COLLECTION_ID="));
    writeFileSync(join(root, ".env"), lines.join("\n") + "\n", { mode: 0o600 });
    const result = spawnSync(process.execPath,
      [join(root, "scripts", "deploy-worker.mjs"), "--render-only"],
      { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Missing required WEBFLOW_LOCATION_COLLECTION_ID/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("deployment renderer rejects a placeholder Webflow identifier", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-placeholder-webflow-id-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    const lines = baselineEnvLines.map((line) =>
      line.startsWith("WEBFLOW_LOCATION_COLLECTION_ID=")
        ? "WEBFLOW_LOCATION_COLLECTION_ID=__SET_WEBFLOW_LOCATION_COLLECTION_ID__"
        : line,
    );
    writeFileSync(join(root, ".env"), lines.join("\n") + "\n", { mode: 0o600 });
    const result = spawnSync(process.execPath,
      [join(root, "scripts", "deploy-worker.mjs"), "--render-only"],
      { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /WEBFLOW_LOCATION_COLLECTION_ID must be a 24-character Webflow identifier/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("deployment renderer refuses a D1 cutover under the baseline guard", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-baseline-flag-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    const lines = baselineEnvLines.map((line) =>
      line === "CONTENT_SOURCE_SITE_SETTINGS=webflow"
        ? "CONTENT_SOURCE_SITE_SETTINGS=d1"
        : line,
    );
    writeFileSync(join(root, ".env"), lines.join("\n") + "\n", { mode: 0o600 });
    const result = spawnSync(process.execPath,
      [join(root, "scripts", "deploy-worker.mjs"), "--render-only"],
      { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CONTENT_SOURCE_SITE_SETTINGS must remain webflow/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("staging renderer binds the dedicated Worker, D1 database and KV cache without production schedules", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-staging-render-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(root, ".env"), baselineEnvLines.join("\n") + "\n", { mode: 0o600 });

    writeFileSync(join(root, ".env.staging"), baselineEnvLines.map((line) =>
      line.startsWith("MEWS_HOTEL_ID=") ? "MEWS_HOTEL_ID=staging-hotel-id" : line,
    ).join("\n") + "\n", { mode: 0o600 });

    const production = spawnSync(process.execPath, [join(root, "scripts", "deploy-worker.mjs"), "--render-only"],
      { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.equal(production.status, 0, production.stderr);
    const productionConfig = readFileSync(join(root, ".wrangler.generated.toml"), "utf8");
    const result = spawnSync(process.execPath, [
      join(root, "scripts", "deploy-worker.mjs"),
      "--env", "staging", "--env-file", ".env.staging",
      "--render-only",
    ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    assert.equal(result.status, 0, result.stderr);
    const rendered = readFileSync(join(root, ".wrangler.staging.generated.toml"), "utf8");
    assert.equal(readFileSync(join(root, ".wrangler.generated.toml"), "utf8"), productionConfig);
    assert.match(productionConfig, /^MEWS_HOTEL_ID = "test-hotel-id"$/m);
    assert.ok(/^\[env\.staging\]/m.test(rendered), "staging section must survive rendering");
    const staging = rendered.slice(rendered.search(/^\[env\.staging\]/m));
    assert.match(staging, /^name = "book-staging-urbancowboy"$/m);
    assert.match(staging, /pattern = "book-staging\.urbancowboy\.revrebel\.io"/);
    assert.match(staging, /^\s*database_name = "urban-cowboy-content-staging"$/m);
    assert.match(staging, /^\s*database_id = "201fa7ba-a04e-414d-95f6-67a18a1e599e"$/m);
    assert.match(staging, /^\s*id = "c94ac8389aa84282991859c8935e0df8"$/m);
    assert.doesNotMatch(staging, /book\.urbancowboy\.revrebel\.io|book-catskills\.urbancowboy\.revrebel\.io/);
    assert.match(staging, /^\s*\[env\.staging\.triggers\]\s*\n\s*crons = \[\]$/m);
    assert.match(staging, /^\s*MEWS_HOTEL_ID = "staging-hotel-id"$/m);
    assert.doesNotMatch(staging, /test-hotel-id/);
    assert.doesNotMatch(staging, /crons\s*=\s*\[\s*"/);
    assert.doesNotMatch(staging, /0d09ca5a-74fe-4e83-a058-b8aa5fb21562|3bfe21477c2640289fb9af878b965706/);
    assert.doesNotMatch(rendered, /__ENV_|private-/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("all staging commands refuse production or missing staging files", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-staging-env-guard-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    cpSync(join(repo, "scripts", "lib", "deploy-output-lock.mjs"), join(root, "scripts", "lib", "deploy-output-lock.mjs"));
    writeFileSync(join(root, ".env"), baselineEnvLines.join("\n") + "\n", { mode: 0o600 });
    for (const mode of [[], ["--render-only"], ["--dry-run"]]) {
      for (const file of [[], ["--env-file", ".env"]]) {
        const result = spawnSync(process.execPath, [
          join(root, "scripts", "deploy-worker.mjs"), "--env", "staging", ...file, ...mode,
        ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Staging deployment requires a separate \.env\.staging file/);
      }
      const result = spawnSync(process.execPath, [
        join(root, "scripts", "deploy-worker.mjs"), "--env", "staging", "--env-file", ".env.staging", ...mode,
      ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
      assert.notEqual(result.status, 0, result.stderr);
      // Node 24 may reject a missing --env-file itself before the script runs.
      assert.match(result.stderr, /Shared environment file missing:.*\.env\.staging|\.env\.staging: not found/);
    }
    assert.throws(() => readFileSync(join(root, ".wrangler.generated.toml")), /ENOENT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("staging renderer refuses missing or nonempty scheduled-trigger override", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-staging-cron-guard-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    writeFileSync(join(root, ".env.staging"), baselineEnvLines.join("\n") + "\n", { mode: 0o600 });
    const original = readFileSync(join(repo, "wrangler.toml"), "utf8");
    const override = /^\s*\[env\.staging\.triggers\]\s*\n\s*crons = \[\]/m;
    assert.match(original, override);
    for (const replacement of ["", '\n  [env.staging.triggers]\n  crons = ["*/15 * * * *"]']) {
      writeFileSync(join(root, "wrangler.toml"), original.replace(override, replacement));
      const result = spawnSync(process.execPath, [
        join(root, "scripts", "deploy-worker.mjs"), "--env", "staging",
        "--env-file", ".env.staging", "--render-only",
      ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /must explicitly disable production scheduled triggers/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("staging package scripts delegate to the central deployment dispatcher", () => {
  const { scripts } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
  assert.equal(scripts["deploy:staging"], "node scripts/deploy.mjs staging");
  assert.equal(scripts["deploy:staging:check"], "node scripts/deploy.mjs staging --dry-run");
  assert.equal(scripts["deploy:staging:render"], undefined);
});

test("staging env selection, file identity and named target cannot fall back to production", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-stage-boundary-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    const original = readFileSync(join(repo, "wrangler.toml"), "utf8");
    const config = join(root, "wrangler.toml");
    const production = join(root, ".env");
    const staging = join(root, ".env.staging");
    writeFileSync(config, original);
    writeFileSync(production, baselineEnvLines.join("\n") + "\n");
    writeFileSync(staging, baselineEnvLines.join("\n") + "\n");
    const run = (...args: string[]) => spawnSync(process.execPath, [
      join(root, "scripts", "deploy-worker.mjs"), ...args, "--render-only",
    ], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    for (const flags of [["--env-file", ".env.staging"], ["--env", "--env-file", ".env.staging"]]) {
      const result = run(...flags);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /requires --env staging|Missing value for --env/);
    }

    for (const link of [symlinkSync, linkSync]) {
      rmSync(staging);
      link(production, staging);
      const result = run("--env", "staging", "--env-file", ".env.staging");
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /must not reference production/);
    }
    rmSync(staging);
    writeFileSync(staging, baselineEnvLines.join("\n") + "\n");

    for (const missing of [
      /^name = "book-staging-urbancowboy"$/m,
      /^\s*database_name = "urban-cowboy-content-staging"$/m,
      /^\s*database_id = "201fa7ba-a04e-414d-95f6-67a18a1e599e"$/m,
    ]) {
      assert.match(original, missing);
      writeFileSync(config, original.replace(missing, ""));
      const result = run("--env", "staging", "--env-file", ".env.staging");
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /must explicitly declare|do not match an approved/);
    }
    for (const name of [".wrangler.generated.toml", ".wrangler.staging.generated.toml"]) {
      assert.throws(() => readFileSync(join(root, name)), /ENOENT/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("renderer fails closed on noncanonical unresolved placeholder syntax", () => {
  const root = mkdtempSync(join(tmpdir(), "urban-cowboy-unresolved-placeholder-"));
  try {
    mkdirSync(join(root, "scripts"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    const original = readFileSync(join(repo, "wrangler.toml"), "utf8");
    writeFileSync(join(root, ".env"), baselineEnvLines.join("\n") + "\n");
    for (const value of ["'__ENV_MEWS_HOTEL_ID__'", '"literal-__ENV_MEWS_HOTEL_ID__"']) {
      writeFileSync(join(root, "wrangler.toml"), original.replace('"__ENV_MEWS_HOTEL_ID__"', value));
      const result = spawnSync(process.execPath, [join(root, "scripts", "deploy-worker.mjs"), "--render-only"],
        { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /Unresolved or missing Wrangler variable placeholders/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("CF deploy and dry-run explicitly select the validated mode", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "urban-cowboy-deploy-env-")));
  try {
    mkdirSync(join(root, "scripts", "lib"), { recursive: true });
    mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
    mkdirSync(join(root, "bin"));
    cpSync(join(repo, "wrangler.toml"), join(root, "wrangler.toml"));
    cpSync(join(repo, "scripts", "deploy-worker.mjs"), join(root, "scripts", "deploy-worker.mjs"));
    cpSync(join(repo, "scripts", "lib", "deploy-output-lock.mjs"), join(root, "scripts", "lib", "deploy-output-lock.mjs"));
    writeFileSync(join(root, ".env"), baselineEnvLines.join("\n") + "\n", { mode: 0o600 });
    writeFileSync(join(root, ".env.staging"), baselineEnvLines.join("\n") + "\n", { mode: 0o600 });
    // Stub both commands: exercise the real deploy handler without network or writes to Cloudflare.
    writeFileSync(join(root, "bin", "pnpm"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const mode = process.env.UC_CF_BOOKING_MODE;
const staging = mode === "staging";
if (JSON.stringify(args.slice(0, 4)) !== JSON.stringify(["exec", "vite", "build", "--mode"]) || args[4] !== mode) {
  throw new Error("deploy handler must invoke vite build --mode " + mode);
}
const output = ".cloudflare/output/v1";
fs.mkdirSync(output + "/workers/default", { recursive: true });
fs.writeFileSync(output + "/config.json", JSON.stringify({
  settings: { accountId: process.env.CLOUDFLARE_ACCOUNT_ID },
  buildContext: { mode },
}));
const rawAssets = process.env.UC_TEST_RUN_WORKER_FIRST;
const assets = rawAssets === "missing"
  ? undefined
  : { runWorkerFirst: rawAssets === undefined ? ["/api*"] : JSON.parse(rawAssets) };
fs.writeFileSync(output + "/workers/default/worker.config.json", JSON.stringify({
  name: staging ? "book-staging-urbancowboy" : "book-urbancowboy",
  ...(assets === undefined ? {} : { assets }),
  env: {
    DB: { id: staging ? "201fa7ba-a04e-414d-95f6-67a18a1e599e" : "0d09ca5a-74fe-4e83-a058-b8aa5fb21562" },
    CALENDAR_CACHE: { id: staging ? "c94ac8389aa84282991859c8935e0df8" : "3bfe21477c2640289fb9af878b965706" },
  },
  triggers: staging ? [] : [{ type: "scheduled" }],
}));
`, { mode: 0o700 });
    writeFileSync(join(root, "node_modules", ".bin", "cf"),
      `#!/usr/bin/env node
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const secretsIndex = args.indexOf("--secrets-file");
if (secretsIndex !== -1) {
  assert.deepEqual(JSON.parse(readFileSync(args[secretsIndex + 1], "utf8")), {
    WEBFLOW_CMS_API_TOKEN: "private-webflow-token", ADMIN_TOKEN: "private-admin-token",
  });
}
console.log(JSON.stringify(args));
`, { mode: 0o700 });

    for (const staging of [false, true]) {
      for (const dryRun of [false, true]) {
        const result = spawnSync(process.execPath, [
          join(root, "scripts", "deploy-worker.mjs"),
          ...(staging ? ["--env", "staging", "--env-file", ".env.staging"] : []),
          ...(dryRun ? ["--dry-run"] : []),
        ], { cwd: root, encoding: "utf8", env: { PATH: join(root, "bin") + ":" + process.env.PATH } });
        assert.equal(result.status, 0, result.stderr);
        const invocation = result.stdout.split("\n").find((line) => line.startsWith('["deploy"'));
        assert.ok(invocation, result.stdout);
        const actual = JSON.parse(invocation);
        const expected = [
          "deploy", "--prebuilt", "--mode", staging ? "staging" : "production", "--no-provision",
        ];
        if (dryRun) {
          assert.deepEqual(actual, [...expected, "--dry-run"]);
        } else {
          assert.deepEqual(actual.slice(0, -1), [...expected, "--secrets-file"]);
          assert.match(actual.at(-1), /worker-secrets\.json$/);
        }
      }
    }

    const rejectedRouting = [
      ["missing", "missing"],
      ["incorrect wildcard", JSON.stringify(["/api/*"])],
      ["empty routing rules", JSON.stringify([])],
      ["disabled routing", "false"],
    ];
    for (const [label, runWorkerFirst] of rejectedRouting) {
      for (const staging of [false, true]) {
        const result = spawnSync(process.execPath, [
          join(root, "scripts", "deploy-worker.mjs"),
          ...(staging ? ["--env", "staging", "--env-file", ".env.staging"] : []),
          "--dry-run",
        ], {
          cwd: root,
          encoding: "utf8",
          env: { PATH: join(root, "bin") + ":" + process.env.PATH, UC_TEST_RUN_WORKER_FIRST: runWorkerFirst },
        });
        assert.equal(result.status, 1, `${label} routing must fail deployment: ${result.stderr}`);
        assert.match(
          result.stderr,
          /CF build output does not match the approved booking deployment target/,
          `${label} routing must be rejected by the deployment target guard`,
        );
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
