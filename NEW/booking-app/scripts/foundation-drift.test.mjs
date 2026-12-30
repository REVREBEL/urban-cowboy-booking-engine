import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const runner = fileURLToPath(new URL("./foundation-drift.mjs", import.meta.url));

test("nested booking app checks the committed Git index and reports drift", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "foundation-test-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const app = path.join(repo, "NEW", "booking-app");
  const css = "src/styles/theme.css";
  const primitive = "src/components/primitives/button.tsx";
  const page = "src/components/pages/arrival/Arrival.tsx";
  const write = (name, text) => {
    const file = path.join(app, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  const cli = (...args) => spawnSync(process.execPath, [runner, ...args], {
    cwd: app, encoding: "utf8",
  });
  const checked = (...args) => {
    const result = cli("check", ...args, "--format", "json");
    assert.notEqual(result.stdout, "", result.stderr);
    return { code: result.status, report: JSON.parse(result.stdout) };
  };

  git("init", "-q");
  git("config", "user.name", "Foundation test");
  git("config", "user.email", "foundation-test@example.invalid");
  write(css, ":root { --color-test: #112233; }\n");
  write(primitive, "export function Button() { return <button />; }\n");
  write(".foundation/config.json", JSON.stringify({
    styles: ["src/styles"], primitives: ["src/components/primitives"],
    components: ["src/components"], scan: ["src"],
  }));
  const init = cli("init");
  assert.equal(init.status, 0, init.stderr);
  assert.equal(checked("--all").code, 0);
  git("add", "NEW/booking-app/src", "NEW/booking-app/.foundation/config.json",
      "NEW/booking-app/.foundation/style-definitions.lock.json",
      "NEW/booking-app/.foundation/component-definition-props.json");
  git("commit", "-qm", "Baseline");
  assert.equal(checked("--staged").code, 0);

  // A violation in the index must not be hidden by a clean unstaged working copy.
  write(page, 'export function Arrival() { return <button className="bg-[#ff0000]">Book</button>; }\n');
  git("add", "NEW/booking-app/" + page);
  write(page, "// Unstaged fix\n");
  const staged = checked("--staged");
  assert.equal(staged.code, 1);
  assert.ok(staged.report.items.some((item) => item.rule === "rogue-hardcoded-style"));
  assert.ok(staged.report.items.some((item) => item.rule === "unregistered-component"));
  assert.ok(staged.report.items.every((item) => item.file === page));
  assert.equal(checked("--all").code, 0);

  // The same finding must remain open if a user marks it fixed without fixing it.
  const item = staged.report.items.find((entry) => entry.rule === "unregistered-component");
  // Record the resolution via CLI, then stage it; the index still has the violation.
  checked("--staged");
  assert.equal(cli("resolve", "--id", item.id, "--action", "fixed").status, 0);
  git("add", "NEW/booking-app/.foundation/drift-overrides.json");
  assert.equal(checked("--staged").code, 1);

  // A renamed/removed locked file and any canonical stylesheet change must block.
  git("reset", "-q", "HEAD");
  fs.rmSync(path.join(app, page));
  fs.rmSync(path.join(app, ".foundation/drift-overrides.json"));
  fs.rmSync(path.join(app, css));
  git("add", "-u", "NEW/booking-app/" + css);
  const removed = checked("--staged");
  assert.equal(removed.code, 1);
  assert.ok(removed.report.items.some((entry) => entry.rule === "removed-locked-css-file"));
  git("restore", "--staged", "--worktree", "NEW/booking-app/" + css);
  write(css, ":root { --color-test: #112233; }\n@keyframes demo { to { opacity: 1; } }\n");
  git("add", "NEW/booking-app/" + css);
  assert.equal(checked("--staged").code, 1);
  git("commit", "-qm", "Simulate changed branch");
  assert.equal(checked("--base", "HEAD~1").code, 1);
  assert.equal(checked("--diff", "HEAD~1..HEAD").code, 1);
});
