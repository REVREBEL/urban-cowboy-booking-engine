import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const repo = fileURLToPath(new URL("../", import.meta.url));
function fixture(prefix: string, run: (root: string) => void) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  try {
    mkdirSync(join(root, "scripts"));
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("dispatcher selects exactly one guarded handler with the expected flags", () => {
  fixture("uc-deploy-dispatch-", (root) => {
    cpSync(join(repo, "scripts/deploy.mjs"), join(root, "scripts/deploy.mjs"));
    writeFileSync(join(root, ".env.staging"), "TEST_FIXTURE=staging\n");
    for (const script of ["deploy-worker.mjs", "deploy-admin.mjs", "deploy-docs.mjs"]) {
      writeFileSync(join(root, "scripts", script),
        `console.log(JSON.stringify({script: ${JSON.stringify(script)}, args: process.argv.slice(2), cwd: process.cwd()}));`);
    }
    const cases: [string[], string, string[]][] = [
      [[], "deploy-worker.mjs", []],
      [["prod", "--render-only"], "deploy-worker.mjs", ["--render-only"]],
      [["--dry-run"], "deploy-worker.mjs", ["--dry-run"]],
      [["staging"], "deploy-worker.mjs", ["--env", "staging", "--env-file", ".env.staging"]],
      [["staging", "--dry-run"], "deploy-worker.mjs", ["--env", "staging", "--env-file", ".env.staging", "--dry-run"]],
      [["staging", "--render-only"], "deploy-worker.mjs", ["--env", "staging", "--env-file", ".env.staging", "--render-only"]],
      [["admin"], "deploy-admin.mjs", []],
      [["admin", "--dry-run"], "deploy-admin.mjs", ["--check"]],
      [["docs"], "deploy-docs.mjs", []],
      [["docs", "--dry-run"], "deploy-docs.mjs", ["--dry-run"]],
      [["docs", "--render-only"], "deploy-docs.mjs", ["--render-only"]],
    ];
    for (const [flags, script, args] of cases) {
      const r = spawnSync(process.execPath, [join(root, "scripts/deploy.mjs"), ...flags],
        { cwd: tmpdir(), encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout), { script, args, cwd: root });
    }
    for (const flags of [
      ["catskills"], ["toString"], ["staging", "prod"], ["--env", "staging"],
      ["admin", "--render-only"], ["all", "--render-only"], ["all", "prod"], ["--dry-run", "--render-only"], ["--dry-rn"],
    ]) {
      const r = spawnSync(process.execPath, [join(root, "scripts/deploy.mjs"), ...flags], { encoding: "utf8" });
      assert.equal(r.status, 1, flags.join(" "));
      assert.equal(r.stdout, "", "no child handler may start for invalid input");
    }
    writeFileSync(join(root, "scripts/deploy-worker.mjs"), "process.exit(23);");
    assert.equal(spawnSync(process.execPath, [join(root, "scripts/deploy.mjs")]).status, 23);
  });
});

test("all dispatches guarded Workers in order, skips failed dependencies and still checks every target", () => {
  fixture("uc-deploy-all-", (root) => {
    cpSync(join(repo, "scripts/deploy.mjs"), join(root, "scripts/deploy.mjs"));
    writeFileSync(join(root, ".env.staging"), "TEST_FIXTURE=staging\n");
    for (const script of ["deploy-worker.mjs", "deploy-admin.mjs", "deploy-docs.mjs"]) {
      writeFileSync(join(root, "scripts", script),
        `console.log(JSON.stringify({script: ${JSON.stringify(script)}, args: process.argv.slice(2), cwd: process.cwd()}));`);
    }
    const run = (flags: string[]) => spawnSync(process.execPath, [join(root, "scripts/deploy.mjs"), "all", ...flags],
      { cwd: tmpdir(), encoding: "utf8" });
    const calls = (stdout: string) => stdout.trim().split("\n").map((line) => JSON.parse(line));
    const expected = [
      { script: "deploy-worker.mjs", args: [], cwd: root },
      { script: "deploy-worker.mjs", args: ["--env", "staging", "--env-file", ".env.staging"], cwd: root },
      { script: "deploy-admin.mjs", args: [], cwd: root },
      { script: "deploy-docs.mjs", args: [], cwd: root },
    ];
    const live = run([]);
    assert.equal(live.status, 0, live.stderr);
    assert.deepEqual(calls(live.stdout), expected);
    assert.match(live.stderr, /all deployments completed: prod, staging, admin, docs/);
    const dry = run(["--dry-run"]);
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(calls(dry.stdout), expected.map((call, i) => ({
      ...call, args: [...call.args, i === 2 ? "--check" : "--dry-run"],
    })));
    assert.match(dry.stderr, /all checks completed: prod, staging, admin, docs/);

    writeFileSync(join(root, "scripts/deploy-admin.mjs"), "process.exit(23);");
    for (const flags of [[], ["--dry-run"]]) {
      const failed = run(flags);
      assert.equal(failed.status, 23);
      assert.deepEqual(calls(failed.stdout).map((call) => call.script), ["deploy-worker.mjs", "deploy-worker.mjs", "deploy-docs.mjs"]);
      assert.match(failed.stderr, /admin failed \(exit 23\); continuing independent targets/);
      assert.match(failed.stderr, /completed: prod, staging, docs; failed: admin \(exit 23\)/);
    }
    writeFileSync(join(root, "scripts/deploy-worker.mjs"), "process.exit(process.argv.includes('staging') ? 0 : 17);");
    const multiple = run([]);
    assert.equal(multiple.status, 17, "the first failure is returned even when another target fails");
    assert.match(multiple.stderr, /completed: staging, docs; failed: prod \(exit 17\); skipped: admin \(production booking dependency failed\)/);
    assert.doesNotMatch(multiple.stderr, /starting admin deployment/);
    const multipleChecks = run(["--dry-run"]);
    assert.equal(multipleChecks.status, 17);
    assert.match(multipleChecks.stderr, /completed: staging, docs; failed: prod \(exit 17\), admin \(exit 23\); skipped: none/);
    assert.match(multiple.stderr, /Deploy: docs completed/);
    writeFileSync(join(root, "scripts/deploy-worker.mjs"), "if (process.argv.includes('staging')) process.kill(process.pid, 'SIGTERM');");
    for (const flags of [[], ["--dry-run"]]) {
      const cancelled = run(flags);
      assert.equal(cancelled.status, 143);
      assert.match(cancelled.stderr, /staging terminated by SIGTERM/);
      assert.match(cancelled.stderr, /skipped: admin \(deployment cancelled\), docs \(deployment cancelled\)/);
      assert.doesNotMatch(cancelled.stderr, /starting (?:admin|docs)/);
    }
    const single = spawnSync(process.execPath, [join(root, "scripts/deploy.mjs"), "staging"], { encoding: "utf8" });
    assert.equal(single.status, 143);
    assert.match(single.stderr, /staging terminated by SIGTERM/);

  });
});

test("the static docs deployment builds at root, checks assets, and only deploys on explicit live invocation", () => {
  fixture("uc-deploy-docs-", (root) => {
    cpSync(join(repo, "scripts/deploy-docs.mjs"), join(root, "scripts/deploy-docs.mjs"));
    mkdirSync(join(root, "scripts/lib"), { recursive: true });
    cpSync(join(repo, "scripts/lib/deploy-output-lock.mjs"), join(root, "scripts/lib/deploy-output-lock.mjs"));
    mkdirSync(join(root, "scripts/fumadocs"));
    cpSync(join(repo, "scripts/fumadocs/build-docs.mjs"), join(root, "scripts/fumadocs/build-docs.mjs"));
    mkdirSync(join(root, "docs/api"), { recursive: true });
    writeFileSync(join(root, "docs/api/reference.html"), '<script data-url="./openapi.yaml"></script>');
    writeFileSync(join(root, "docs/api/openapi.yaml"), "openapi: 3.1.0\n");
    const log = join(root, "calls.jsonl");
    const bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "pnpm"), `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({
  args: process.argv.slice(2), base: process.env.DOCS_BASE_PATH,
  account: process.env.CLOUDFLARE_ACCOUNT_ID ?? null,
  token: Boolean(process.env.CLOUDFLARE_API_TOKEN),
}) + "\\n");
`, { mode: 0o700 });
    const account = "4c154709ffe87621073f9ecfa86a57dd";
    const env = {
      PATH: bin + ":" + process.env.PATH,
      DOCS_BASE_PATH: "/old-pages-path",
      UC_CF_DEPLOY_LOCK_PATH: join(root, ".test-deploy-lock"),
    };
    const run = (args: string[], extra: Record<string, string> = {}) => {
      rmSync(log, { force: true });
      return spawnSync(process.execPath, [join(root, "scripts/deploy-docs.mjs"), ...args],
        { cwd: root, encoding: "utf8", env: { ...env, ...extra } });
    };
    const calls = () => readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const build = [
      { args: ["run", "docs:prepare"], base: "/", account: null, token: false },
      { args: ["--filter", "@urban-cowboy/docs", "run", "build"], base: "/", account: null, token: false },
      { args: ["exec", "node", "scripts/fumadocs/finalize-docs-assets.mjs", "docs-app/out"], base: "/", account: null, token: false },
      { args: ["exec", "node", "scripts/fumadocs/generate-legacy-doc-redirects.mjs", "docs-app/out"], base: "/", account: null, token: false },
      { args: ["run", "docs:smoke"], base: "/", account: null, token: false },
    ];
    assert.equal(run(["--render-only"]).status, 0);
    assert.deepEqual(calls(), build);
    assert.equal(readFileSync(join(root, "docs-app/out/api/openapi.yaml"), "utf8"), "openapi: 3.1.0\n");
    assert.match(readFileSync(join(root, "docs-app/out/api/reference.html"), "utf8"), /openapi\.yaml/);
    assert.equal(run(["--dry-run"], { CLOUDFLARE_API_TOKEN: "fake-token" }).status, 0);
    assert.deepEqual(calls(), [...build, {
      args: ["exec", "cf", "deploy", "docs-app/out", "--mode", "docs", "--no-provision", "--dry-run"],
      base: "/", account, token: false,
    }]);
    assert.equal(run([], { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: "fake-token" }).status, 0);
    assert.deepEqual(calls(), [...build, {
      args: ["exec", "cf", "deploy", "docs-app/out", "--mode", "docs", "--no-provision"],
      base: "/", account, token: true,
    }]);
    for (const [flags, extra] of [
      [[], {}],
      [["--dry-run"], { CLOUDFLARE_ACCOUNT_ID: "a".repeat(32) }],
      [["--render-only", "--dry-run"], {}],
      [["--dry-rn"], {}],
    ] as [string[], Record<string, string>][]) {
      assert.equal(run(flags, extra).status, 1);
      assert.equal(existsSync(log), false);
    }
    const lock = join(root, ".docs-build.lock");
    assert.equal(existsSync(lock), false);
    mkdirSync(lock);
    const blocked = run(["--dry-run"]);
    assert.equal(blocked.status, 1, blocked.stderr);
    assert.match(blocked.stderr, /Documentation build already running/);
    assert.equal(existsSync(log), false);
    assert.equal(existsSync(lock), true, "a competing deployment cannot remove the lock");
    const blockedPages = spawnSync(process.execPath, [join(root, "scripts/fumadocs/build-docs.mjs")],
      { cwd: root, encoding: "utf8", env });
    assert.equal(blockedPages.status, 1);
    assert.match(blockedPages.stderr, /Documentation build already running/);
    rmSync(lock, { recursive: true });

    for (const duplicate of [
      "CLOUDFLARE_ACCOUNT_ID=" + account,
      "CLOUDFLARE_API_TOKEN=fake-token",
    ]) {
      writeFileSync(join(root, ".env"), "CLOUDFLARE_ACCOUNT_ID=" + account + "\nCLOUDFLARE_API_TOKEN=fake-token\n" + duplicate + "\n");
      const rejected = run(["--dry-run"]);
      assert.equal(rejected.status, 1);
      assert.match(rejected.stderr, /Duplicate \.env key CLOUDFLARE_/);
      assert.equal(existsSync(log), false);
    }
    writeFileSync(join(root, ".env"), "CLOUDFLARE_ACCOUNT_ID=" + account + "\nCLOUDFLARE_API_TOKEN=fake-token\n");
    assert.equal(run([]).status, 0);
    assert.deepEqual(calls(), [...build, {
      args: ["exec", "cf", "deploy", "docs-app/out", "--mode", "docs", "--no-provision"],
      base: "/", account, token: true,
    }]);
  });
});

test("docs config serves static export without production booking bindings", () => {
  const config = readFileSync(join(repo, "wrangler.docs.toml"), "utf8");
  assert.match(config, /^name = "be-docs-urbancowboy"$/m);
  assert.match(config, /pattern = "be-docs\.urbancowboy\.revrebel\.io"\s+custom_domain = true/);
  assert.match(config, /^directory = "\.\/docs-app\/out"$/m);
  assert.match(config, /^not_found_handling = "404-page"$/m);
  assert.doesNotMatch(config, /^main\s*=|\[\[?(?:vars|secrets|d1_databases|kv_namespaces|triggers)\b/m);
  const scripts = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).scripts;
  assert.equal(scripts.deploy, "node scripts/deploy.mjs");
  assert.equal(scripts["deploy:check"], "node scripts/deploy.mjs --dry-run");
  assert.equal(scripts["deploy:render"], "node scripts/deploy.mjs --render-only");
  assert.equal(scripts["deploy:all"], "node scripts/deploy.mjs all");
  assert.equal(scripts["deploy:all:check"], "node scripts/deploy.mjs all --dry-run");
  assert.equal(scripts["deploy:d1"], "node scripts/deploy-d1.mjs");
  assert.equal(scripts["docs:build"], "node scripts/fumadocs/build-docs.mjs");
  const admin = JSON.parse(readFileSync(join(repo, "admin-app/package.json"), "utf8")).scripts;
  assert.equal(admin.deploy, "node ../scripts/deploy.mjs admin");
  assert.match(readFileSync(join(repo, "scripts/deploy-admin.mjs"), "utf8"), /\["--filter", "admin-app", "exec", "vinext-cloudflare", "deploy"\]/);
});
