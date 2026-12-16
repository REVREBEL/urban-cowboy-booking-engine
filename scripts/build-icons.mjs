import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { acquireIconGenerationLock } from "./lib-icon-generation-lock.mjs";

const ROOT = process.cwd();
const SOURCE_ROOT = path.join(ROOT, "public/assets/icons");
const OUTPUT_ROOT = path.join(ROOT, "src/components/icons/generated");

function relative(filePath) {
  return path.relative(ROOT, filePath) || ".";
}

function fail(message) {
  console.error(`❌ ${message}`);
  process.exit(1);
}

// Safety guard: this script may delete OUTPUT_ROOT, so keep that target explicit.
const expectedOutput = path.join(ROOT, "src/components/icons/generated");
if (OUTPUT_ROOT !== expectedOutput) {
  fail("Refusing to clean an unexpected output directory.");
}

const releaseLock = acquireIconGenerationLock(ROOT);
if (process.argv.includes("--clean")) {
  try { rmSync(OUTPUT_ROOT, { recursive: true, force: true }); }
  finally { releaseLock(); }
  console.log(`🧹 Removed ${relative(OUTPUT_ROOT)}`);
  process.exit(0);
}

if (!existsSync(SOURCE_ROOT)) {
  releaseLock();
  fail(`SVG source directory not found: ${relative(SOURCE_ROOT)}`);
}

console.log(`🎨 SVG source: ${relative(SOURCE_ROOT)}`);
console.log(`⚛️  React output: ${relative(OUTPUT_ROOT)}`);
console.log("Source SVG filenames and files are never modified.");

// Original CLI raced these existing duplicate filenames. Retain the
// established canonical names without duplicate barrel exports.
const legacyAliases = new Map([
  ["cowboy_robe_dark.svg", "CowboyRobeDark"],
  ["cowboy_robe_light.svg", "CowboyRobeLight"],
  ["estonian_sauna.svg", "EstonianSauna"],
  ["marshall_speaker.svg", "MarshallSpeaker"],
]);

function generate(source, destination, transform, camelCase, jsx) {
  const config = {
    typescript: true, icon: true, jsxRuntime: "automatic", prettier: false, svgo: false,
    replaceAttrValues: { "#000": "currentColor", "#000000": "currentColor", black: "currentColor" },
    plugins: [jsx],
  };
  const pascal = (name) => camelCase(name, { pascalCase: true });
  const exports = [];
  const filenames = new Map();
  const exportNames = new Set();
  for (const entry of readdirSync(source, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const file = path.join(source, entry.name);
    if (entry.isDirectory()) {
      generate(file, path.join(destination, entry.name), transform, camelCase, jsx);
      continue;
    }
    if (!entry.isFile() || ![".svg", ".SVG"].includes(path.extname(entry.name))) continue;
    const name = pascal(path.basename(entry.name, path.extname(entry.name)));
    const legacyDirectory = path.relative(SOURCE_ROOT, source) === "icons-simple";
    // Both minibar SVGs differ; keep both public export names using
    // distinct physical filenames on case-insensitive filesystems.
    const outputName = legacyDirectory && entry.name === "minibar.svg" ? "MinibarLegacy" : name;
    const key = outputName.toLowerCase();
    const previous = filenames.get(key);
    if (previous && legacyDirectory && legacyAliases.get(entry.name) === previous) continue;
    if (!name || previous || key === "index") {
      throw new Error(`Conflicting icon filename: ${relative(file)}`);
    }
    filenames.set(key, outputName);
    const output = path.join(destination, `${outputName}.tsx`);
    const code = transform.sync(readFileSync(file, "utf8"), config, {
      filePath: file, caller: { name: "@svgr/cli" },
    });
    mkdirSync(destination, { recursive: true });
    writeFileSync(output, code);
    const exportName = /^\d/.test(name) ? `Svg${name}` : pascal(name);
    if (exportNames.has(exportName)) throw new Error(`Conflicting icon export name ${exportName}: ${relative(file)}`);
    exportNames.add(exportName);
    exports.push(`export { default as ${exportName} } from './${outputName}'`);
  }
  if (exports.length) writeFileSync(path.join(destination, "index.tsx"), exports.join("\n"));
}

// Generate into a sibling directory, then replace the published tree with
// rollback protection. The shared lock also serializes SVG normalization.
mkdirSync(path.dirname(OUTPUT_ROOT), { recursive: true });
const backup = `${OUTPUT_ROOT}.backup-${process.pid}`;
for (const entry of readdirSync(path.dirname(OUTPUT_ROOT))) {
  if (entry.startsWith(path.basename(OUTPUT_ROOT) + ".backup-") && !existsSync(OUTPUT_ROOT)) {
    renameSync(path.join(path.dirname(OUTPUT_ROOT), entry), OUTPUT_ROOT);
    break;
  }
}
const temporary = mkdtempSync(path.join(path.dirname(OUTPUT_ROOT), ".icons-"));
try {
  const [{ transform }, { default: jsx }, { default: camelCase }] = await Promise.all([
    import("@svgr/core"), import("@svgr/plugin-jsx"), import("camelcase"),
  ]);
  generate(SOURCE_ROOT, temporary, transform, camelCase, jsx);
  let movedOld = false;
  if (existsSync(OUTPUT_ROOT)) {
    renameSync(OUTPUT_ROOT, backup);
    movedOld = true;
  }
  try {
    renameSync(temporary, OUTPUT_ROOT);
  } catch (error) {
    if (movedOld && !existsSync(OUTPUT_ROOT)) renameSync(backup, OUTPUT_ROOT);
    throw error;
  }
  if (movedOld) rmSync(backup, { recursive: true, force: true });
} finally {
  rmSync(temporary, { recursive: true, force: true });
  releaseLock();
}

console.log("");
console.log("✅ React icon components generated.");
console.log("   Example:");
console.log(
  '   import { MarshallSpeaker, HeatedFloors } from "@/components/icons/generated/amenities/simple";',
);
