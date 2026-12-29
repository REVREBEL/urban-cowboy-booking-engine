import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hostname } from "node:os";
import { acquireIconGenerationLock } from "../scripts/lib-icon-generation-lock.mjs";

const script = fileURLToPath(new URL("../scripts/build-icons.mjs", import.meta.url));
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#000" stroke="black" d="M0 0h24v24z"/></svg>';

test("icon generation preserves nested PascalCase components, currentColor, exports and clean", () => {
  const root = mkdtempSync(join(tmpdir(), "uc-icon-build-"));
  try {
    const source = join(root, "public/assets/icons/nested");
    const output = join(root, "src/components/icons/generated");
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, "room_icon.svg"), svg);
    writeFileSync(join(source, "2-beds.SVG"), svg);
    writeFileSync(join(source, "notes.txt"), "not an icon");
    const legacy = join(root, "public/assets/icons/icons-simple");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "estonian-sauna.svg"), svg);
    writeFileSync(join(legacy, "estonian_sauna.svg"), svg.replace("#000", "#fff"));
    writeFileSync(join(legacy, "mini_bar.svg"), svg);
    writeFileSync(join(legacy, "minibar.svg"), svg.replace("#000", "#fff"));
    const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
    const generated = run();
    assert.equal(generated.status, 0, generated.stderr);
    const component = readFileSync(join(output, "nested/RoomIcon.tsx"), "utf8");
    assert.match(component, /SVGProps/);
    assert.match(component, /fill="currentColor"/);
    assert.match(component, /stroke="currentColor"/);
    assert.match(component, /width="1em"/);
    const index = readFileSync(join(output, "nested/index.tsx"), "utf8");
    assert.match(index, /export \{ default as RoomIcon \} from '\.\/RoomIcon'/);
    assert.match(index, /export \{ default as Svg2Beds \} from '\.\/2Beds'/);
    assert.equal(existsSync(join(output, "nested/notes.tsx")), false);
    assert.equal(existsSync(join(output, "index.tsx")), false);
    const legacyIndex = readFileSync(join(output, "icons-simple/index.tsx"), "utf8");
    assert.equal(legacyIndex.match(/default as EstonianSauna/g)?.length, 1);
    assert.match(legacyIndex, /default as MiniBar.*MiniBar/);
    assert.match(legacyIndex, /default as Minibar.*MinibarLegacy/);
    assert.match(readFileSync(join(output, "icons-simple/EstonianSauna.tsx"), "utf8"), /fill="currentColor"/);
    assert.match(readFileSync(join(output, "icons-simple/MinibarLegacy.tsx"), "utf8"), /fill="#fff"/);
    writeFileSync(join(source, "room-icon.svg"), svg);
    assert.notEqual(run().status, 0);
    assert.equal(readFileSync(join(output, "nested/RoomIcon.tsx"), "utf8"), component);
    assert.equal(run("--clean").status, 0);
    assert.equal(existsSync(output), false);
    assert.equal(readFileSync(join(source, "room_icon.svg"), "utf8"), svg);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test("duplicate public export names fail before replacing the generated tree", () => {
  const root = mkdtempSync(join(tmpdir(), "uc-icon-export-collision-"));
  try {
    const source = join(root, "public/assets/icons/nested");
    const output = join(root, "src/components/icons/generated/nested");
    mkdirSync(source, { recursive: true });
    mkdirSync(output, { recursive: true });
    writeFileSync(join(source, "2-beds.svg"), svg);
    writeFileSync(join(source, "svg-2-beds.svg"), svg);
    writeFileSync(join(output, "preserved.tsx"), "existing generation");
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Conflicting icon export name Svg2Beds/);
    assert.equal(readFileSync(join(output, "preserved.tsx"), "utf8"), "existing generation");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("clean works without installed SVG generator dependencies", () => {
  const root = mkdtempSync(join(tmpdir(), "uc-icon-clean-no-deps-"));
  try {
    const scripts = join(root, "scripts");
    const output = join(root, "src/components/icons/generated");
    mkdirSync(scripts, { recursive: true });
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, "old.tsx"), "old");
    const lockSource = fileURLToPath(new URL("../scripts/lib-icon-generation-lock.mjs", import.meta.url));
    writeFileSync(join(scripts, "lib-icon-generation-lock.mjs"), readFileSync(lockSource, "utf8"));
    const cleanScript = join(scripts, "build-icons.mjs");
    writeFileSync(cleanScript, readFileSync(script, "utf8"));
    const result = spawnSync(process.execPath, [cleanScript, "--clean"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(output), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});


test("icon generation lock serializes writers and recovers a dead local owner", () => {
  const root = mkdtempSync(join(tmpdir(), "uc-icon-lock-"));
  try {
    const release = acquireIconGenerationLock(root);
    assert.throws(() => acquireIconGenerationLock(root), /already running/);
    release();
    const lock = join(root, ".icons-generation.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "owner.json"), JSON.stringify({ pid: 99999999, host: hostname(), startedAt: Date.now() }));
    const recovered = acquireIconGenerationLock(root);
    assert.equal(existsSync(lock), true);
    recovered();
    assert.equal(existsSync(lock), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
