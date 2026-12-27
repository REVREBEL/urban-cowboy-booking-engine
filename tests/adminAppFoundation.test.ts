// COW-90: the standalone Cloudflare Next.js (vinext) admin foundation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BOOKING_API_ORIGIN, getAdminRuntimeConfig } from "../admin-app/lib/env.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const json = (path: string) => JSON.parse(read(path)) as Record<string, unknown>;
const withEnv = <T>(key: string, value: string | undefined, run: () => T): T => {
  const previous = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
};

test("admin app is a pnpm workspace with delegation scripts", () => {
  const rootPkg = json("package.json");
  const workspaces = read("pnpm-workspace.yaml");
  const scripts = rootPkg.scripts as Record<string, string>;
  assert.ok(/^[ \t]+- admin-app$/m.test(workspaces));
  for (const script of ["dev:admin", "build:admin", "typecheck:admin"]) {
    assert.match(scripts[script], /--filter admin-app run/);
  }
  assert.equal(scripts["deploy:admin"], "node scripts/deploy.mjs admin");
  assert.equal(scripts["deploy:admin:check"], "node scripts/deploy.mjs admin --dry-run");
});

test("admin app dependencies are pinned, not floating on latest", () => {
  const pkg = json("admin-app/package.json");
  for (const group of ["dependencies", "devDependencies"]) {
    const deps = pkg[group] as Record<string, string>;
    assert.ok(deps && Object.keys(deps).length > 0, `${group} is populated`);
    for (const [name, version] of Object.entries(deps)) {
      assert.notEqual(version, "latest", `${name} must be pinned`);
    }
  }
  assert.equal(pkg.type, "module");
  assert.equal(pkg.private, true);
});

test("admin runtime config fails closed on malformed environment", () => {
  withEnv("API_BASE_URL", undefined, () => {
    withEnv("API_REQUEST_TIMEOUT_MS", undefined, () => {
      assert.deepEqual(getAdminRuntimeConfig(), {
        apiBaseUrl: "",
        requestTimeoutMs: 8_000,
      });
    });
  });

  assert.equal(BOOKING_API_ORIGIN, "https://book.urbancowboy.revrebel.io");
  withEnv("API_BASE_URL", `${BOOKING_API_ORIGIN}///`, () => {
    assert.equal(getAdminRuntimeConfig().apiBaseUrl, BOOKING_API_ORIGIN);
  });

  assert.throws(
    () => withEnv("API_BASE_URL", "api.example.com", () => getAdminRuntimeConfig()),
    /absolute http\(s\) origin/,
  );
  for (const invalid of [
    `https://user:pass@${new URL(BOOKING_API_ORIGIN).host}`,
    `${BOOKING_API_ORIGIN}/v1`,
    `${BOOKING_API_ORIGIN}?tenant=x`,
    `${BOOKING_API_ORIGIN}/#fragment`,
    "ftp://api.example.com",
    "https://unrelated.example",
    "https://book-urbancowboy.revrebel.workers.dev",
    "https://be-admin.urbancowboy.revrebel.io",
  ]) {
    assert.throws(
      () => withEnv("API_BASE_URL", invalid, () => getAdminRuntimeConfig()),
      undefined,
      `${invalid} must be rejected`,
    );
  }
  assert.throws(
    () => withEnv("API_REQUEST_TIMEOUT_MS", "5", () => getAdminRuntimeConfig()),
    /between 1000 and 60000/,
  );
});

test("numeric loopback is normalized only for explicit local preview", () => {
  withEnv("API_BASE_URL", "http://127.0.0.1:8787", () => {
    withEnv("NODE_ENV", "development", () => {
      withEnv("ADMIN_LOCAL_PREVIEW", "1", () => {
        assert.equal(getAdminRuntimeConfig().apiBaseUrl, "http://localhost:8787");
      });
      withEnv("ADMIN_LOCAL_PREVIEW", undefined, () => {
        assert.throws(() => getAdminRuntimeConfig(), /not an approved/);
      });
    });
    withEnv("NODE_ENV", "production", () => withEnv("ADMIN_LOCAL_PREVIEW", "1", () => {
      assert.throws(() => getAdminRuntimeConfig(), /not an approved/);
    }));
  });
});

test("Cloudflare worker config stays cache-free and keeps proxy ahead of assets", () => {
  const config = read("admin-app/cloudflare.config.ts");
  assert.match(config, /name: "be-admin-urbancowboy"/);
  assert.match(config, /domains: \["be-admin\.urbancowboy\.revrebel\.io"\]/);
  assert.match(config, /triggers\.fetch\(\{ pattern: "be-admin\.urbancowboy\.com\/\*", zone: "revrebel\.io" \}\)/);
  assert.match(config, /compatibilityFlags: \["nodejs_compat", "global_fetch_strictly_public"\]/);
  assert.match(config, /runWorkerFirst: \["\/\*", "!\/_next\/static\/\*", "!\/\*\/_next\/static\/\*"\]/);
  for (const name of [
    "CF_ACCESS_TEAM_DOMAIN",
    "CF_ACCESS_AUD",
    "ADMIN_EMAILS",
    "ADMIN_GROUPS",
    "TENANT_ID",
    "API_BASE_URL",
    "API_REQUEST_TIMEOUT_MS",
  ]) {
    assert.match(config, new RegExp(`${name}: textBinding\\("${name}"`), `${name} is a deployable text binding`);
  }
  assert.doesNotMatch(config, /bindings\.secret\(/);
  const deploy = read("scripts/deploy-admin.mjs");
  assert.ok(deploy.includes(`trustedBookingApiOrigin = "${BOOKING_API_ORIGIN}"`));
  assert.match(deploy, /expectedAdminAud = "[a-f0-9]{64}"/);
});


test("booking Worker exposes the production aliases on one Wrangler deployment", () => {
  const config = read("wrangler.toml");
  assert.match(config, /^name = "book-urbancowboy"$/m);
  assert.match(config, /pattern = "book\.urbancowboy\.revrebel\.io"\s+custom_domain = true/);
  assert.match(config, /pattern = "book-catskills\.urbancowboy\.revrebel\.io"\s+custom_domain = true/);
  const production = config.split(/^\[env\.staging\]/m)[0];
  assert.equal((production.match(/custom_domain = true/g) ?? []).length, 2);
});

test("admin route group owns error, loading and not-found boundaries", () => {
  for (const file of ["layout.tsx", "page.tsx", "loading.tsx", "error.tsx", "not-found.tsx"]) {
    assert.ok(read(`admin-app/app/(admin)/${file}`).length > 0, `${file} exists`);
  }
  assert.match(read("admin-app/app/(admin)/error.tsx"), /"use client"/);
  assert.match(read("admin-app/proxy.ts"), /no-store, private/);
  assert.match(read("admin-app/app/api/health/route.ts"), /no-store, private/);
});

test("admin app owns its Tailwind theme while scanning shared booking component sources", () => {
  const css = read("admin-app/app/globals.css");
  assert.match(css, /@import "\.\.\/styles\/index\.css"/);
  assert.doesNotMatch(css, /@import "\.\.\/\.\.\/src\/styles/);
  assert.match(css, /@source "\.\.\/\.\.\/src\/dashboard"/);
  assert.match(css, /@source "\.\.\/\.\.\/src\/components"/);
  assert.match(read("admin-app/styles/index.css"), /@import "tailwindcss"/);
  assert.match(read("admin-app/vite.config.ts"), /new URL\("\.\.\/src", import\.meta\.url\)/);
  const paths = (json("admin-app/tsconfig.json").compilerOptions as {
    paths: Record<string, string[]>;
  }).paths;
  assert.deepEqual(paths, { "@/*": ["../src/*"], "@admin/*": ["./*"] });
});
