#!/usr/bin/env node
/**
 * Foundation Drift CLI Runner
 *
 * Manages Foundation design-system lock files and detects style, component,
 * and prop drift on commits and pull requests.
 *
 * Commands:
 *   init       Scan CSS + components and create initial lock files
 *   update     Manually update lock files with latest styles & components (CI manual trigger)
 *   check      Check staged, diff, specific files, or full repo for drift
 *   resolve    Record fixed / skipped / override status for drift checklist items
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import readline from "node:readline";

const VERSION = "1.0.0";
const DEFAULT_LOCK_DIR = ".foundation";
const STYLE_LOCK_NAME = "style-definitions.lock.json";
const COMPONENT_LOCK_NAME = "component-definition-props.json";
const OVERRIDES_FILE_NAME = "drift-overrides.json";
const REPORT_JSON_NAME = "last-drift-report.json";

const BANNED_LEGACY_TOKENS = [
  "--ap-action-primary",
  "--ap-action-primary-text",
  "--ap-action-emphasis",
  "--ap-action-emphasis-text",
  "--ap-bg-surface",
  "--ap-bg-surface-subtle",
  "--ap-bg-surface-dark",
  "--ap-border-subtle",
  "--ap-focus",
  "--ap-radius-md",
  "--ap-radius-lg",
  "--ap-radius-full",
  "--ap-text-primary",
  "--ap-text-secondary",
  "--ap-text-muted",
  "--ap-text-inverse",
  "--ap-status-",
  "--ap-overlay-backdrop",
  "font-display",
  "--button-bg",
  "--button-text",
  "--button-border",
];

// Standard React / HTML / Base UI attributes allowed on components extending native/React props
const STANDARD_REACT_PROPS = new Set([
  "key",
  "ref",
  "children",
  "className",
  "style",
  "id",
  "role",
  "tabIndex",
  "title",
  "hidden",
  "dir",
  "lang",
  "slot",
  "draggable",
  "spellCheck",
  "contentEditable",
  "suppressContentEditableWarning",
  "suppressHydrationWarning",
  "dangerouslySetInnerHTML",
  "autoFocus",
  "disabled",
  "required",
  "readOnly",
  "name",
  "value",
  "defaultValue",
  "checked",
  "defaultChecked",
  "placeholder",
  "type",
  "href",
  "target",
  "rel",
  "download",
  "src",
  "alt",
  "width",
  "height",
  "loading",
  "decoding",
  "htmlFor",
  "form",
  "min",
  "max",
  "step",
  "minLength",
  "maxLength",
  "pattern",
  "multiple",
  "accept",
  "autoComplete",
  "inputMode",
  "rows",
  "cols",
  "wrap",
  "open",
  "defaultOpen",
  "onOpenChange",
  "onClick",
  "onChange",
  "onInput",
  "onSubmit",
  "onReset",
  "onFocus",
  "onBlur",
  "onKeyDown",
  "onKeyUp",
  "onKeyPress",
  "onMouseEnter",
  "onMouseLeave",
  "onMouseDown",
  "onMouseUp",
  "onPointerDown",
  "onPointerUp",
  "onTouchStart",
  "onTouchEnd",
  "onScroll",
  "onWheel",
  "onDrag",
  "onDragOver",
  "onDragLeave",
  "onDrop",
  "render",
  "asChild",
  "colSpan",
  "rowSpan",
  "scope",
]);

const FOUNDATION_UTILITY_PREFIXES = [
  "btn",
  "pill",
  "switch",
  "slider",
  "checkbox",
  "radio",
  "progress",
  "control-filled",
  "control-outline",
  "control-transparent",
  "control-translucent",
  "control-border-",
  "control-color-",
  "input-rounded",
  "type-lockup",
];

const RAW_HTML_SUBSTITUTES = {
  button: { replacement: "Button or IconButton", message: "Use <Button> or <IconButton> from @components/primitives instead of raw <button>" },
  input: { replacement: "Input, Checkbox, Radio, or Switch", message: "Use <Input> (or control primitive) from @components/primitives instead of raw <input>" },
  textarea: { replacement: "Textarea", message: "Use <Textarea> from @components/primitives instead of raw <textarea>" },
  select: { replacement: "NativeSelect or Select", message: "Use <NativeSelect> or <Select> from @components/primitives instead of raw <select>" },
  img: { replacement: "Image / SmartImage", message: "Use <Image> from @components/primitives (or <SmartImage>) instead of raw <img>" },
};

const RUNTIME_HEADLESS_VARS = new Set([
  "--anchor-width",
  "--anchor-height",
  "--available-width",
  "--available-height",
  "--transform-origin",
  "--popup-width",
  "--popup-height",
  "--accordion-panel-height",
  "--accordion-panel-width",
  "--collapsible-panel-height",
  "--collapsible-panel-width",
  "--active-tab-left",
  "--active-tab-width",
  "--active-tab-top",
  "--active-tab-height",
  "--scroll-area-overflow-x-start",
  "--scroll-area-overflow-x-end",
  "--scroll-area-overflow-y-start",
  "--scroll-area-overflow-y-end",
  "--toast-swipe-movement-x",
  "--toast-swipe-movement-y",
  "--drawer-swipe-movement-x",
  "--drawer-swipe-movement-y",
]);

// ---------------------------------------------------------------------------
// Helpers: CLI Parsing, File Discovery, Hashing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] && !args[0].startsWith("-") ? args[0] : "help";
  const rest = command === "help" && args[0]?.startsWith("-") ? args : args.slice(1);
  const flags = {};
  const positional = [];

  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === "--") {
      positional.push(...rest.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = rest[i + 1];
        if (next && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token.startsWith("-") && token.length === 2) {
      const key = token.slice(1);
      const next = rest[i + 1];
      if (next && !next.startsWith("-")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { command, flags, positional };
}

function sha256(str) {
  return crypto.createHash("sha256").update(str).digest("hex").slice(0, 16);
}

function walkFiles(dir, exts, results = []) {
  if (!dir || !fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist" || entry.name === "build") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, results);
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results.sort();
}

function resolveExistingDirs(root, candidates, flagVal) {
  if (flagVal) {
    return String(flagVal)
      .split(",")
      .map((s) => path.resolve(root, s.trim()))
      .filter((p) => fs.existsSync(p));
  }
  const found = [];
  for (const rel of candidates) {
    const abs = path.resolve(root, rel);
    if (fs.existsSync(abs)) {
      // Avoid adding parent `components` if we want all under it, just keep top-most matching candidate
      found.push(abs);
    }
  }
  return found;
}

function detectWorkspacePaths(root, flags) {
  const configPath = path.join(root, flags["lock-dir"] || DEFAULT_LOCK_DIR, "config.json");
  let config = {};
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {
      config = {};
    }
  }

  const styleDirs = resolveExistingDirs(
    root,
    config.styles || ["app/styles", "src/styles", "styles"],
    flags.styles,
  );
  const primitiveDirs = resolveExistingDirs(
    root,
    config.primitives || ["app/primitives", "src/primitives", "primitives"],
    flags.primitives,
  );
  const componentDirs = resolveExistingDirs(
    root,
    config.components || ["app/components", "src/components", "components"],
    flags.components,
  );
  const scanDirs = resolveExistingDirs(
    root,
    config.scan || ["app", "src", "primitives", "components"],
    flags.scan,
  );

  return {
    root,
    lockDir: path.resolve(root, flags["lock-dir"] || config.lockDir || DEFAULT_LOCK_DIR),
    styleDirs,
    primitiveDirs,
    componentDirs,
    scanDirs: scanDirs.length > 0 ? scanDirs : [...primitiveDirs, ...componentDirs],
  };
}

function toPosix(root, filePath) {
  return path.relative(root, filePath).split(path.sep).join("/");
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function lineAndColAt(text, index) {
  let line = 1;
  let lastNl = -1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastNl = i;
    }
  }
  return { line, col: index - lastNl };
}

// ---------------------------------------------------------------------------
// 1. CSS Parser -> style-definitions.lock.json
// ---------------------------------------------------------------------------

function stripCssCommentsPreserveLines(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "));
}

function extractCssDefinitions(root, styleDirs) {
  const cssFiles = [];
  for (const dir of styleDirs) {
    walkFiles(dir, [".css"], cssFiles);
  }

  const tokens = {};
  const themeUtilities = {};
  const utilities = {};
  const keyframes = {};
  const filesMeta = {};

  for (const file of cssFiles) {
    const raw = fs.readFileSync(file, "utf8");
    const rel = toPosix(root, file);
    filesMeta[rel] = { sha256: sha256(raw), bytes: Buffer.byteLength(raw, "utf8") };

    const clean = stripCssCommentsPreserveLines(raw);

    // Parse top-level and block declarations with a brace stack
    let i = 0;
    const len = clean.length;
    const stack = [];
    let tokenStart = 0;

    while (i < len) {
      const ch = clean[i];
      if (ch === '"' || ch === "'") {
        const quote = ch;
        i++;
        while (i < len && clean[i] !== quote) {
          if (clean[i] === "\\") i++;
          i++;
        }
        i++;
        continue;
      }

      if (ch === "{") {
        const header = clean.slice(tokenStart, i).trim().replace(/\s+/g, " ");
        const line = lineNumberAt(clean, tokenStart);
        stack.push({ header, bodyStart: i + 1, line });
        tokenStart = i + 1;
      } else if (ch === "}") {
        const popped = stack.pop();
        if (popped) {
          const body = clean.slice(popped.bodyStart, i);
          const hdr = popped.header;

          if (hdr.startsWith("@utility ")) {
            const utilName = hdr.slice("@utility ".length).trim();
            const consumedVars = Array.from(
              new Set(Array.from(body.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g), (m) => m[1])),
            ).sort();
            const decls = {};
            for (const m of body.matchAll(/^\s*([a-z-]+|--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/gm)) {
              decls[m[1].trim()] = m[2].trim().replace(/\s+/g, " ");
            }
            utilities[utilName] = {
              name: utilName,
              file: rel,
              line: popped.line,
              consumedTokens: consumedVars,
              declarations: decls,
              hash: sha256(body.trim()),
            };
          } else if (hdr.startsWith("@keyframes ")) {
            const kfName = hdr.slice("@keyframes ".length).trim();
            keyframes[kfName] = {
              name: kfName,
              file: rel,
              line: popped.line,
              hash: sha256(body.trim()),
            };
          } else if (stack.length === 0 || hdr.startsWith("@theme") || hdr.startsWith(":root") || hdr.startsWith(".dark") || hdr.startsWith("[data-") || hdr.startsWith(".")) {
            // Collect custom properties inside direct block body (excluding inner braces)
            const directBody = body.replace(/\{[^{}]*\}/g, "");
            for (const m of directBody.matchAll(/(?:^|[;\s])(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+);/g)) {
              const name = m[1].trim();
              const value = m[2].trim().replace(/\s+/g, " ");
              const declLine = popped.line + lineNumberAt(directBody, m.index) - 1;
              const isTheme = hdr.startsWith("@theme");

              if (!tokens[name]) {
                tokens[name] = {
                  name,
                  layer: name.startsWith("--_") ? "private" : name.startsWith("--ap-") ? "application" : isTheme ? "theme" : "base",
                  definitions: [],
                };
              }
              tokens[name].definitions.push({
                selector: hdr,
                value,
                file: rel,
                line: declLine,
              });

              if (isTheme) {
                const mapped = mapThemeTokenToUtility(name);
                if (mapped) {
                  themeUtilities[mapped] = {
                    utility: mapped,
                    token: name,
                    value,
                    file: rel,
                    line: declLine,
                  };
                }
              }
            }
          }
        }
        tokenStart = i + 1;
      } else if (ch === ";") {
        // Handle at-rules or declarations cleanly at top-level
        if (stack.length === 0) {
          tokenStart = i + 1;
        }
      }
      i++;
    }
  }

  return {
    schemaVersion: "1.0.0",
    generator: `foundation-drift/${VERSION}`,
    generatedAt: new Date().toISOString(),
    files: filesMeta,
    summary: {
      cssFileCount: cssFiles.length,
      tokenCount: Object.keys(tokens).length,
      utilityCount: Object.keys(utilities).length,
      themeUtilityCount: Object.keys(themeUtilities).length,
      keyframeCount: Object.keys(keyframes).length,
    },
    tokens: sortObjectKeys(tokens),
    utilities: sortObjectKeys(utilities),
    themeUtilities: sortObjectKeys(themeUtilities),
    keyframes: sortObjectKeys(keyframes),
    bannedLegacyTokens: BANNED_LEGACY_TOKENS,
  };
}

function mapThemeTokenToUtility(tokenName) {
  if (tokenName.startsWith("--color-")) {
    const suffix = tokenName.slice("--color-".length);
    return `color:${suffix}`;
  }
  if (tokenName.startsWith("--radius-")) return `rounded-${tokenName.slice("--radius-".length)}`;
  if (tokenName.startsWith("--shadow-")) return `shadow-${tokenName.slice("--shadow-".length)}`;
  if (tokenName.startsWith("--font-")) return `font-${tokenName.slice("--font-".length)}`;
  if (tokenName.startsWith("--text-")) return `text-${tokenName.slice("--text-".length)}`;
  if (tokenName.startsWith("--animate-")) return `animate-${tokenName.slice("--animate-".length)}`;
  if (tokenName.startsWith("--spacing")) return "spacing";
  return null;
}

function sortObjectKeys(obj) {
  const out = {};
  for (const key of Object.keys(obj).sort()) {
    out[key] = obj[key];
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. TSX Component & Props Extractor -> component-definition-props.json
// ---------------------------------------------------------------------------

function stripTsCommentsPreserveLines(code) {
  let out = "";
  let i = 0;
  const len = code.length;
  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && code[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) {
        out += code[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      out += ch;
      i++;
      while (i < len && code[i] !== q) {
        if (code[i] === "\\") {
          out += code[i] + (code[i + 1] || "");
          i += 2;
          continue;
        }
        out += code[i];
        i++;
      }
      if (i < len) {
        out += code[i];
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function parseUnionLiterals(rhs) {
  const trimmed = rhs.trim();
  const parts = trimmed
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const literals = [];
  for (const p of parts) {
    const m = p.match(/^["']([^"']+)["']$/);
    if (m) {
      literals.push(m[1]);
    } else if (p === "boolean" || p === "true" || p === "false" || p === "number" || p === "string" || p === "null" || p === "undefined") {
      if (p === "true" || p === "false") literals.push(p);
      else return null;
    } else {
      return null;
    }
  }
  return literals.length > 0 ? literals : null;
}

function extractMatchingBlock(text, openBraceIdx) {
  let depth = 0;
  let i = openBraceIdx;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      i++;
      while (i < text.length && text[i] !== q) {
        if (text[i] === "\\") i++;
        i++;
      }
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return { body: text.slice(openBraceIdx + 1, i), endIdx: i };
      }
    }
    i++;
  }
  return null;
}

function parsePropsBody(body, typeAliases) {
  const props = {};
  const lines = body.split("\n");
  let buffer = "";
  let braceDepth = 0;
  let angleDepth = 0;
  let parenDepth = 0;

  const flushMember = (stmt) => {
    const clean = stmt.trim().replace(/;$/, "").trim();
    if (!clean) return;
    const m = clean.match(/^([a-zA-Z0-9_$]+)(\?)?\s*:\s*([\s\S]+)$/);
    if (!m) return;
    const propName = m[1];
    const optional = Boolean(m[2]);
    const rawType = m[3].replace(/\s+/g, " ").trim();
    const entry = {
      type: rawType,
      required: !optional,
    };
    const inlineLiterals = parseUnionLiterals(rawType);
    if (inlineLiterals) {
      entry.allowedValues = inlineLiterals;
    } else if (typeAliases[rawType] && typeAliases[rawType].allowedValues) {
      entry.allowedValues = typeAliases[rawType].allowedValues;
      entry.typeRef = rawType;
    }
    props[propName] = entry;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    buffer += (buffer ? " " : "") + trimmed;
    for (const ch of trimmed) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
      else if (ch === "<") angleDepth++;
      else if (ch === ">") angleDepth = Math.max(0, angleDepth - 1);
      else if (ch === "(") parenDepth++;
      else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    }
    if (braceDepth === 0 && angleDepth === 0 && parenDepth === 0 && (trimmed.endsWith(";") || trimmed.endsWith(","))) {
      flushMember(buffer.replace(/[,;]$/, ""));
      buffer = "";
    }
  }
  if (buffer.trim()) flushMember(buffer);
  return props;
}

function extractComponentDefinitions(root, primitiveDirs, componentDirs) {
  const sourceFiles = [];
  for (const d of [...primitiveDirs, ...componentDirs]) {
    walkFiles(d, [".tsx", ".ts"], sourceFiles);
  }

  // Deduplicate if componentDirs overlaps primitiveDirs
  const uniqueFiles = Array.from(new Set(sourceFiles)).sort();
  const components = {};
  const typeAliasesGlobal = {};
  const barrels = {};

  // First pass: collect type aliases and props interfaces across all component files
  const fileASTs = [];

  for (const file of uniqueFiles) {
    const raw = fs.readFileSync(file, "utf8");
    const rel = toPosix(root, file);
    const clean = stripTsCommentsPreserveLines(raw);

    if (path.basename(file) === "index.ts" || path.basename(file) === "index.tsx") {
      const reExports = Array.from(raw.matchAll(/export\s+\*\s+from\s+["']([^"']+)["']/g), (m) => m[1]);
      barrels[rel] = { exports: reExports, sha256: sha256(raw) };
      continue;
    }

    const isPrimitive = primitiveDirs.some((pd) => file.startsWith(pd + path.sep));
    const tier = isPrimitive
      ? "primitive"
      : rel.includes("/global/forms/")
        ? "global/forms"
        : rel.includes("/global/ui/")
          ? "global/ui"
          : "composite";

    const localTypes = {};
    // Match `export type Foo = ...;` (possibly multiline)
    for (const m of clean.matchAll(/export\s+type\s+([A-Z][A-Za-z0-9_]*)\s*(?:<[^>]+>)?\s*=\s*([^;]+);/g)) {
      const name = m[1];
      const rhs = m[2].replace(/\s+/g, " ").trim();
      const allowedValues = parseUnionLiterals(rhs);
      localTypes[name] = { name, raw: rhs, allowedValues };
      typeAliasesGlobal[name] = { ...localTypes[name], file: rel };
    }

    const propsInterfaces = {};
    for (const m of clean.matchAll(/export\s+interface\s+([A-Z][A-Za-z0-9_]*Props)\s*(?:<[^>{]+>)?\s*(?:extends\s+([^{]+))?\s*\{/g)) {
      const ifaceName = m[1];
      const extendsClause = m[2] ? m[2].replace(/\s+/g, " ").trim() : "";
      const braceIdx = m.index + m[0].length - 1;
      const block = extractMatchingBlock(clean, braceIdx);
      if (block) {
        const parsedProps = parsePropsBody(block.body, localTypes);
        const spreadsNativeOrExternal = /React\.|ComponentProps|Base|DayPicker|UseForm|Cmdk|HTML|SVG/i.test(extendsClause);
        propsInterfaces[ifaceName] = {
          name: ifaceName,
          extends: extendsClause || null,
          spreadsExternalProps: spreadsNativeOrExternal,
          props: parsedProps,
        };
      }
    }

    for (const m of clean.matchAll(/export\s+type\s+([A-Z][A-Za-z0-9_]*Props)\s*(?:<[^>]+>)?\s*=\s*([\s\S]*?);/g)) {
      const tName = m[1];
      const rhs = m[2].replace(/\s+/g, " ").trim();
      if (!propsInterfaces[tName] && !rhs.startsWith("{")) {
        propsInterfaces[tName] = {
          name: tName,
          extends: rhs,
          spreadsExternalProps: /React\.|ComponentProps|Base|DayPicker|UseForm|Cmdk|HTML|SVG/i.test(rhs),
          props: {},
        };
      }
    }

    fileASTs.push({ file, rel, raw, clean, tier, localTypes, propsInterfaces });
  }

  const allPropsInterfaces = {};
  for (const info of fileASTs) {
    Object.assign(allPropsInterfaces, info.propsInterfaces);
  }

  // Second pass: resolve inheritance & extract component exports
  for (const info of fileASTs) {
    const { rel, clean, tier, propsInterfaces } = info;
    const exportedComponents = [];

    for (const m of clean.matchAll(/export\s+(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/g)) {
      const compName = m[1];
      const line = lineNumberAt(clean, m.index);
      const expectedPropsName = `${compName}Props`;
      let propSpec = propsInterfaces[expectedPropsName];

      const snippet = clean.slice(m.index, m.index + 600);
      const sigMatch = snippet.match(/function\s+[A-Z][A-Za-z0-9_]*\s*(?:<[^>]+>)?\s*\(([\s\S]*?)\)\s*[:{]/);
      const inlinePropNames = [];
      let inferredPropsType = expectedPropsName;
      if (sigMatch) {
        const paramTypeMatch = sigMatch[1].match(/:\s*([A-Z][A-Za-z0-9_]*Props)\b/);
        if (paramTypeMatch) {
          inferredPropsType = paramTypeMatch[1];
          if (!propSpec && propsInterfaces[inferredPropsType]) {
            propSpec = propsInterfaces[inferredPropsType];
          }
        }
        const destructured = sigMatch[1].match(/\{([\s\S]*?)\}/);
        if (destructured) {
          for (const part of destructured[1].split(",")) {
            const p = part.trim().split(/[:=]/)[0].trim();
            if (p && !p.startsWith("...") && /^[a-zA-Z0-9_$]+$/.test(p)) {
              inlinePropNames.push(p);
            }
          }
        }
      }

      // Check for `export const Foo = Bar;` alias
      const aliasMatch = snippet.match(/^export\s+const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_.]*)\s*;/);
      if (aliasMatch && components[aliasMatch[2]]) {
        const target = components[aliasMatch[2]];
        components[compName] = {
          ...target,
          name: compName,
          aliasOf: aliasMatch[2],
          file: rel,
          line,
        };
        exportedComponents.push(compName);
        continue;
      }

      const propsMap = propSpec ? { ...propSpec.props } : {};
      let spreadsExternal = propSpec ? propSpec.spreadsExternalProps : true;
      if (propSpec?.extends) {
        for (const ext of propSpec.extends.split(/[&,]/).map((s) => s.trim())) {
          if (allPropsInterfaces[ext]) {
            Object.assign(propsMap, allPropsInterfaces[ext].props, propsMap);
            if (allPropsInterfaces[ext].spreadsExternalProps) spreadsExternal = true;
          }
          const typeofMatch = ext.match(/typeof\s+([A-Z][A-Za-z0-9_]*)\b/);
          if (typeofMatch && allPropsInterfaces[`${typeofMatch[1]}Props`]) {
            const targetSpec = allPropsInterfaces[`${typeofMatch[1]}Props`];
            Object.assign(propsMap, targetSpec.props, propsMap);
            if (targetSpec.spreadsExternalProps) spreadsExternal = true;
          }
        }
      }
      for (const p of inlinePropNames) {
        if (!propsMap[p]) {
          propsMap[p] = { type: "inferred", required: false };
        }
      }

      const variants = {};
      for (const [pName, pMeta] of Object.entries(propsMap)) {
        if (pMeta.allowedValues) {
          variants[pName] = pMeta.allowedValues;
        }
      }

      components[compName] = {
        name: compName,
        tier,
        file: rel,
        line,
        propsInterface: propSpec ? propSpec.name : inferredPropsType,
        spreadsExternalProps: spreadsExternal,
        props: sortObjectKeys(propsMap),
        variants: sortObjectKeys(variants),
        hash: sha256(JSON.stringify({ props: propsMap, tier })),
      };
      exportedComponents.push(compName);
    }

    for (const m of clean.matchAll(/export\s+const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*([A-Za-z0-9_.]+)\s*;/g)) {
      const compName = m[1];
      if (components[compName]) continue;
      const rhs = m[2];
      const line = lineNumberAt(clean, m.index);
      const propSpec = propsInterfaces[`${compName}Props`];
      components[compName] = {
        name: compName,
        tier,
        file: rel,
        line,
        aliasOf: rhs,
        propsInterface: propSpec ? propSpec.name : null,
        spreadsExternalProps: true,
        props: propSpec ? sortObjectKeys(propSpec.props) : {},
        variants: {},
        hash: sha256(rhs),
      };
      exportedComponents.push(compName);
    }
  }

  return {
    schemaVersion: "1.0.0",
    generator: `foundation-drift/${VERSION}`,
    generatedAt: new Date().toISOString(),
    summary: {
      sourceFileCount: fileASTs.length,
      componentCount: Object.keys(components).length,
      variantTypeCount: Object.keys(typeAliasesGlobal).filter((k) => typeAliasesGlobal[k].allowedValues).length,
      barrelCount: Object.keys(barrels).length,
    },
    barrels: sortObjectKeys(barrels),
    variantTypes: sortObjectKeys(
      Object.fromEntries(
        Object.entries(typeAliasesGlobal).filter(([, v]) => v.allowedValues),
      ),
    ),
    components: sortObjectKeys(components),
  };
}

// ---------------------------------------------------------------------------
// 3. Drift Scanner (Style + Component + Props)
// ---------------------------------------------------------------------------

function makeFindingId(finding) {
  return sha256(`${finding.category}|${finding.rule}|${finding.file}|${finding.component}|${finding.detail}`);
}

function loadOverrides(lockDir) {
  const p = path.join(lockDir, OVERRIDES_FILE_NAME);
  if (!fs.existsSync(p)) return { version: "1.0.0", overrides: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    return { version: parsed.version || "1.0.0", overrides: parsed.overrides || {} };
  } catch {
    return { version: "1.0.0", overrides: {} };
  }
}

function saveOverrides(lockDir, data) {
  fs.mkdirSync(lockDir, { recursive: true });
  fs.writeFileSync(path.join(lockDir, OVERRIDES_FILE_NAME), JSON.stringify(data, null, 2) + "\n", "utf8");
}

function git(root, args, options = {}) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
}

function getChangedFilesFromGit(root, flags) {
  const args = ["diff", "--name-only", "-z", "--relative", "--no-renames", "--diff-filter=ACMRD"];
  if (flags.staged) args.push("--cached");
  else if (flags.diff) args.push(String(flags.diff));
  else if (flags.base) args.push(String(flags.base) + "...HEAD");
  else return null;

  // Git normally reports repo-relative names, even when invoked from a subdirectory.
  // Restrict the diff to the app and make names relative to its root.
  const names = git(root, [...args, "--", "."]).split("\0").filter(Boolean);
  if (names.some((name) => name.startsWith(".foundation/") || name === "scripts/foundation-drift.mjs")) {
    return null;
  }
  // Include deleted paths so removal of a locked component or style is detectable.
  return names.map((rel) => path.resolve(root, rel));
}

function scanStagedSnapshot(root, flags, targetFiles) {
  // The index, not the working tree, is what the commit will contain.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "foundation-index-"));
  try {
    const prefix = git(root, ["rev-parse", "--show-prefix"]).trim();
    const names = git(root, ["ls-files", "-z", "--", "."]);
    git(root, ["checkout-index", "--stdin", "-z", "--prefix=" + temp + path.sep], { input: names });
    const snapshotRoot = path.resolve(temp, prefix);
    const snapshotPaths = detectWorkspacePaths(snapshotRoot, flags);
    const styleLock = JSON.parse(fs.readFileSync(path.join(snapshotPaths.lockDir, STYLE_LOCK_NAME), "utf8"));
    const compLock = JSON.parse(fs.readFileSync(path.join(snapshotPaths.lockDir, COMPONENT_LOCK_NAME), "utf8"));
    return scanCodeForDrift({
      root: snapshotRoot,
      pathsInfo: snapshotPaths,
      styleLock,
      compLock,
      targetFiles: targetFiles?.map((file) => path.resolve(snapshotRoot, path.relative(root, file))) ?? null,
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function scanCodeForDrift({ root, pathsInfo, styleLock, compLock, targetFiles, strictRawHtml = false }) {
  const findings = [];
  let totalChecks = 0;

  const knownTokens = new Set(Object.keys(styleLock.tokens || {}));
  const knownUtilities = new Set(Object.keys(styleLock.utilities || {}));
  const knownThemeUtilities = new Set(Object.keys(styleLock.themeUtilities || {}));
  const knownComponents = compLock.components || {};
  const lockedComponentFiles = new Set(Object.values(knownComponents).map((c) => c.file));

  // 3A. Check CSS files against style-definitions.lock.json (unlocked CSS edits = drift!)
  const liveStyleDefs = extractCssDefinitions(root, pathsInfo.styleDirs);
  const lockedFiles = styleLock.files || {};
  const liveFiles = liveStyleDefs.files || {};

  for (const [relFile, meta] of Object.entries(liveFiles)) {
    const absFile = path.resolve(root, relFile);
    if (targetFiles && !targetFiles.includes(absFile)) continue;
    totalChecks++;

    if (!lockedFiles[relFile]) {
      findings.push({
        category: "style",
        rule: "unlocked-css-file",
        severity: "error",
        component: path.basename(relFile),
        file: relFile,
        line: 1,
        col: 1,
        rogueValue: relFile,
        detail: `New CSS file '${relFile}' is not in ${STYLE_LOCK_NAME}. Run manual 'update' in CI if intentional.`,
        fixable: false,
      });
    } else if (lockedFiles[relFile].sha256 !== meta.sha256) {
      findings.push({
        category: "style",
        rule: "locked-css-file-changed",
        severity: "error",
        component: path.basename(relFile),
        file: relFile, line: 1, col: 1, rogueValue: meta.sha256,
        detail: "Canonical stylesheet changed without a manual Foundation lock update.",
        fixable: false,
      });
      const liveTokNames = new Set(
        Object.values(liveStyleDefs.tokens)
          .filter((t) => t.definitions.some((d) => d.file === relFile))
          .map((t) => t.name),
      );
      const lockedTokNames = new Set(
        Object.values(styleLock.tokens)
          .filter((t) => t.definitions.some((d) => d.file === relFile))
          .map((t) => t.name),
      );

      for (const tok of liveTokNames) {
        totalChecks++;
        if (!lockedTokNames.has(tok)) {
          const def = liveStyleDefs.tokens[tok].definitions.find((d) => d.file === relFile);
          findings.push({
            category: "style",
            rule: "unlocked-css-token-added",
            severity: "error",
            component: tok,
            file: relFile,
            line: def?.line || 1,
            col: 1,
            rogueValue: `${tok}: ${def?.value || ""}`,
            detail: `CSS token '${tok}' was added/modified outside ${STYLE_LOCK_NAME}. Use manual CI 'update' to lock new tokens.`,
            fixable: false,
          });
        } else {
          const liveDefs = liveStyleDefs.tokens[tok].definitions.filter((d) => d.file === relFile);
          const lockDefs = styleLock.tokens[tok].definitions.filter((d) => d.file === relFile);
          if (JSON.stringify(liveDefs.map((d) => d.value)) !== JSON.stringify(lockDefs.map((d) => d.value))) {
            findings.push({
              category: "style",
              rule: "unlocked-css-token-changed",
              severity: "error",
              component: tok,
              file: relFile,
              line: liveDefs[0]?.line || 1,
              col: 1,
              rogueValue: `${tok}: ${liveDefs[0]?.value} (locked: ${lockDefs[0]?.value})`,
              detail: `CSS token '${tok}' value drifted from ${STYLE_LOCK_NAME}.`,
              fixable: false,
            });
          }
        }
      }
      for (const tok of lockedTokNames) {
        totalChecks++;
        if (!liveTokNames.has(tok)) {
          const lockDef = styleLock.tokens[tok].definitions.find((d) => d.file === relFile);
          findings.push({
            category: "style",
            rule: "unlocked-css-token-removed",
            severity: "error",
            component: tok,
            file: relFile,
            line: lockDef?.line || 1,
            col: 1,
            rogueValue: tok,
            detail: `Locked CSS token '${tok}' was removed from '${relFile}' without updating ${STYLE_LOCK_NAME}.`,
            fixable: false,
          });
        }
      }

      for (const [uName, uMeta] of Object.entries(liveStyleDefs.utilities)) {
        if (uMeta.file !== relFile) continue;
        totalChecks++;
        const lockedU = styleLock.utilities[uName];
        if (!lockedU) {
          findings.push({
            category: "style",
            rule: "unlocked-utility-added",
            severity: "error",
            component: `.${uName}`,
            file: relFile,
            line: uMeta.line,
            col: 1,
            rogueValue: `@utility ${uName}`,
            detail: `New @utility '${uName}' is not locked in ${STYLE_LOCK_NAME}.`,
            fixable: false,
          });
        } else if (lockedU.hash !== uMeta.hash) {
          findings.push({
            category: "style",
            rule: "unlocked-utility-modified",
            severity: "error",
            component: `.${uName}`,
            file: relFile,
            line: uMeta.line,
            col: 1,
            rogueValue: `@utility ${uName}`,
            detail: `@utility '${uName}' modified without running manual CI 'update'.`,
            fixable: false,
          });
        }
      }
    }
  }

  for (const relFile of Object.keys(lockedFiles)) {
    if (targetFiles && !targetFiles.includes(path.resolve(root, relFile))) continue;
    if (!liveFiles[relFile]) {
      findings.push({
        category: "style", rule: "removed-locked-css-file", severity: "error",
        component: path.basename(relFile), file: relFile, line: 1, col: 1,
        rogueValue: relFile, detail: "Locked stylesheet was removed without a manual lock update.",
        fixable: false,
      });
    }
  }

  // Component-specific styles belong inside their owning components, not in standalone files.
  const appCssFiles = new Set(pathsInfo.scanDirs.flatMap((dir) => walkFiles(dir, [".css"])));
  for (const file of appCssFiles) {
    if (targetFiles && !targetFiles.includes(file)) continue;
    if (pathsInfo.styleDirs.some((dir) => file.startsWith(dir + path.sep))) continue;
    const rel = toPosix(root, file);
    totalChecks++;
    findings.push({
      category: "style", rule: "noncanonical-stylesheet", severity: "error",
      component: path.basename(file), file: rel, line: 1, col: 1, rogueValue: rel,
      detail: "Keep component-specific CSS inside its owning component. Canonical styles belong in src/styles.",
      fixable: false,
    });
  }

  // 3B. Check Component Definitions against component-definition-props.json
  const liveCompDefs = extractComponentDefinitions(root, pathsInfo.primitiveDirs, pathsInfo.componentDirs);
  for (const [compName, liveComp] of Object.entries(liveCompDefs.components)) {
    const absCompFile = path.resolve(root, liveComp.file);
    if (targetFiles && !targetFiles.includes(absCompFile)) continue;
    totalChecks++;

    const lockedComp = knownComponents[compName];
    if (!lockedComp) {
      findings.push({
        category: "component",
        rule: "unregistered-component",
        severity: "error",
        component: compName,
        file: liveComp.file,
        line: liveComp.line,
        col: 1,
        rogueValue: compName,
        detail: `New component '${compName}' detected in '${liveComp.file}' but missing from ${COMPONENT_LOCK_NAME}. Run manual CI 'update' if intended.`,
        fixable: false,
      });
    } else if (lockedComp.hash !== liveComp.hash) {
      const livePropKeys = Object.keys(liveComp.props || {});
      const lockPropKeys = Object.keys(lockedComp.props || {});
      const addedProps = livePropKeys.filter((k) => !lockPropKeys.includes(k));
      const removedProps = lockPropKeys.filter((k) => !livePropKeys.includes(k));
      const changedVariants = [];

      for (const [vProp, vVals] of Object.entries(liveComp.variants || {})) {
        const lockVals = lockedComp.variants?.[vProp];
        if (JSON.stringify(vVals) !== JSON.stringify(lockVals)) {
          changedVariants.push(`${vProp}: [${(vVals || []).join("|")}] vs locked [${(lockVals || []).join("|")}]`);
        }
      }

      const changedProps = livePropKeys.filter((key) =>
        lockPropKeys.includes(key) && JSON.stringify(liveComp.props[key]) !== JSON.stringify(lockedComp.props[key]));
      if (addedProps.length || removedProps.length || changedVariants.length || changedProps.length || liveComp.tier !== lockedComp.tier) {
        findings.push({
          category: "props",
          rule: "component-props-contract-drift",
          severity: "error",
          component: compName,
          file: liveComp.file,
          line: liveComp.line,
          col: 1,
          rogueValue: [
            addedProps.length ? `+props(${addedProps.join(",")})` : "",
            removedProps.length ? `-props(${removedProps.join(",")})` : "",
            changedVariants.length ? `variants(${changedVariants.join("; ")})` : "",
            changedProps.length ? `~props(${changedProps.join(",")})` : "",
            liveComp.tier !== lockedComp.tier ? `tier(${lockedComp.tier} -> ${liveComp.tier})` : "",
          ]
            .filter(Boolean)
            .join(" "),
          detail: `Component '${compName}' props/variants drifted from ${COMPONENT_LOCK_NAME}.`,
          fixable: false,
        });
      }
    }
  }

  for (const [compName, lockedComp] of Object.entries(knownComponents)) {
    const absCompFile = path.resolve(root, lockedComp.file);
    if (targetFiles && !targetFiles.includes(absCompFile)) continue;
    totalChecks++;
    if (!liveCompDefs.components[compName]) {
      findings.push({
        category: "component",
        rule: "removed-locked-component",
        severity: "error",
        component: compName,
        file: lockedComp.file,
        line: lockedComp.line,
        col: 1,
        rogueValue: compName,
        detail: `Locked component '${compName}' is missing from '${lockedComp.file}'.`,
        fixable: false,
      });
    }
  }

  // 3C. Scan TSX/JSX files for usage drift
  const codeFiles = [];
  if (targetFiles) {
    for (const f of targetFiles) {
      if ((f.endsWith(".tsx") || f.endsWith(".ts") || f.endsWith(".jsx")) && fs.existsSync(f)) {
        codeFiles.push(f);
      }
    }
  } else {
    for (const dir of pathsInfo.scanDirs) {
      walkFiles(dir, [".tsx", ".ts", ".jsx"], codeFiles);
    }
  }

  const uniqueCodeFiles = Array.from(new Set(codeFiles)).sort();

  for (const file of uniqueCodeFiles) {
    const raw = fs.readFileSync(file, "utf8");
    const rel = toPosix(root, file);
    const clean = stripTsCommentsPreserveLines(raw);
    const isPrimitiveFile = pathsInfo.primitiveDirs.some((pd) => file.startsWith(pd + path.sep));
    const isLockedFoundationFile = isPrimitiveFile || (lockedComponentFiles.has(rel) && rel.includes("/global/"));

    // Collect local inline CSS var definitions like `"--sidebar-width": ...`
    const localInlineVars = new Set(
      Array.from(clean.matchAll(/["'](--[a-zA-Z0-9_-]+)["']\s*:/g), (m) => m[1]),
    );

    totalChecks++;

    // (1) Primitive strict isolation check
    if (isPrimitiveFile && path.basename(file) !== "index.ts") {
      for (const m of clean.matchAll(/import\s+(?:type\s+)?[\s\S]*?from\s+["']([^"']+)["']/g)) {
        totalChecks++;
        const imp = m[1];
        if (imp.startsWith("./") || imp.startsWith("../") || imp.startsWith("@/") || imp.startsWith("@components") || imp.startsWith("@primitives") || imp.startsWith("@lib") || /^@(api|data|hooks|icons|styles|types)(?:\/|$)/.test(imp)) {
          const pos = lineAndColAt(clean, m.index);
          findings.push({
            category: "component",
            rule: "primitive-local-import",
            severity: "error",
            component: path.basename(file, path.extname(file)),
            file: rel,
            line: pos.line,
            col: pos.col,
            rogueValue: imp,
            detail: `Primitive '${rel}' imports local module '${imp}'. Primitives must have zero local imports.`,
            fixable: false,
          });
        }
      }
    }

    // (2) Deep relative imports outside primitives
    if (!isPrimitiveFile) {
      for (const m of clean.matchAll(/import\s+(?:type\s+)?[\s\S]*?from\s+["'](\.\.\/[^"']*(?:primitives|components)[^"']*)["']/g)) {
        totalChecks++;
        const pos = lineAndColAt(clean, m.index);
        findings.push({
          category: "component",
          rule: "deep-relative-component-import",
          severity: "warning",
          component: path.basename(file, path.extname(file)),
          file: rel,
          line: pos.line,
          col: pos.col,
          rogueValue: m[1],
          detail: `Use '@components/primitives' or '@components/global/*' alias instead of deep relative import '${m[1]}'.`,
          fixable: false,
        });
      }
    }

    // (3) Tailwind v4 bare [var(--...)] syntax
    for (const m of clean.matchAll(/([a-z0-9-]+)-\[var\((--[a-zA-Z0-9_-]+)\)\]/g)) {
      totalChecks++;
      const pos = lineAndColAt(clean, m.index);
      const prefix = m[1];
      const tok = m[2];
      const needsLengthHint = prefix === "text" && /size|text-|fs-|leading/.test(tok)
        ? `text-(length:${tok})`
        : prefix === "border" && /width/.test(tok)
          ? `border-(length:${tok})`
          : `${prefix}-(${tok})`;
      findings.push({
        category: "style",
        rule: "tw4-bare-var-bracket",
        severity: "error",
        component: inferNearestComponentName(clean, m.index, rel),
        file: rel,
        line: pos.line,
        col: pos.col,
        rogueValue: m[0],
        suggestedFix: needsLengthHint,
        detail: `Use Tailwind v4 shorthand '${needsLengthHint}' instead of legacy '${m[0]}'.`,
        fixable: true,
      });
    }

    // (4) Untyped text-(--*size*) in Tailwind v4
    for (const m of clean.matchAll(/\btext-\((--[a-zA-Z0-9_-]+)\)/g)) {
      totalChecks++;
      const tok = m[1];
      if (/font-size|text-|size|leading|fs-/.test(tok)) {
        const pos = lineAndColAt(clean, m.index);
        findings.push({
          category: "style",
          rule: "tw4-untyped-text-length",
          severity: "error",
          component: inferNearestComponentName(clean, m.index, rel),
          file: rel,
          line: pos.line,
          col: pos.col,
          rogueValue: m[0],
          suggestedFix: `text-(length:${tok})`,
          detail: `Overloaded 'text-()' length token must be typed: 'text-(length:${tok})'.`,
          fixable: true,
        });
      }
    }

    // (5) Banned §9 legacy tokens
    for (const banned of BANNED_LEGACY_TOKENS) {
      const re = new RegExp(`(?<![\\w-])${banned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g");
      for (const m of clean.matchAll(re)) {
        totalChecks++;
        const pos = lineAndColAt(clean, m.index);
        findings.push({
          category: "style",
          rule: "banned-legacy-token",
          severity: "error",
          component: inferNearestComponentName(clean, m.index, rel),
          file: rel,
          line: pos.line,
          col: pos.col,
          rogueValue: m[0],
          detail: `Banned legacy §9 token '${m[0]}' detected.`,
          fixable: false,
        });
      }
    }

    // (6) Unknown CSS token references (--*) in TSX/JSX class strings or inline styles
    for (const m of clean.matchAll(/(?:var\(|[a-z0-9-]+-\((?:length:|color:)?)(--[a-zA-Z0-9_-]+)/g)) {
      const tok = m[1];
      const lookahead = clean.slice(m.index, m.index + m[0].length + 4);
      if (lookahead.includes("${")) continue;
      if (tok.startsWith("--_") || RUNTIME_HEADLESS_VARS.has(tok) || localInlineVars.has(tok)) continue;
      totalChecks++;
      if (!knownTokens.has(tok)) {
        const pos = lineAndColAt(clean, m.index);
        findings.push({
          category: "style",
          rule: "unknown-css-token",
          severity: "error",
          component: inferNearestComponentName(clean, m.index, rel),
          file: rel,
          line: pos.line,
          col: pos.col,
          rogueValue: tok,
          detail: `Token '${tok}' is not defined in ${STYLE_LOCK_NAME}.`,
          fixable: false,
        });
      }
    }

    // (7) Rogue hardcoded hex / rgb / oklch / pixel arbitrary values in JSX className or style
    for (const m of clean.matchAll(/(?:className|style)\s*[:=][\s\S]{0,180}?(#[0-9a-fA-F]{3,8}\b|(?:rgb|rgba|hsl|hsla|oklch)\([^)]+\)|(?:bg|text|border|rounded|p|px|py|gap|w|h)-\[[0-9.]+px\])/g)) {
      totalChecks++;
      const pos = lineAndColAt(clean, m.index);
      findings.push({
        category: "style",
        rule: "rogue-hardcoded-style",
        severity: "error",
        component: inferNearestComponentName(clean, m.index, rel),
        file: rel,
        line: pos.line,
        col: pos.col,
        rogueValue: m[1],
        detail: `Hardcoded style literal '${m[1]}' bypasses Foundation theme tokens.`,
        fixable: false,
      });
    }

    // (8) Rogue custom utility classes in className / class lists
    const strictUtilRe = /\b((?:btn-(?:xs|sm|md|lg|xl|rounded|card|card-fitted|[a-z0-9-]+)|pill-(?:xs|sm|default|lg|rounded)|switch-(?:sm|md|lg|[a-z0-9-]+)|slider-(?:sm|md|lg|[a-z0-9-]+)|checkbox-(?:sm|md|lg|[a-z0-9-]+)|radio-(?:sm|md|lg|[a-z0-9-]+)|progress-(?:sm|md|lg|[a-z0-9-]+)|control-(?:filled|outline|transparent|translucent)|control-(?:color|border)-[a-z0-9-]+))\b/g;
    for (const cm of clean.matchAll(/(?:className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([\s\S]{0,600}?)\})|joinClasses\(([\s\S]{0,600}?)\);)/g)) {
      const seg = cm[1] ?? cm[2] ?? cm[3] ?? cm[4] ?? "";
      if (!seg || seg.includes("${")) continue;
      for (const m of seg.matchAll(strictUtilRe)) {
        const uName = m[1];
        if (/^(?:radio-group|radio-group-field|radio-item|radio-indicator|switch-field|slider-control)$/.test(uName)) continue;
        totalChecks++;
        if (!knownUtilities.has(uName) && !knownThemeUtilities.has(uName)) {
          const pos = lineAndColAt(clean, cm.index + m.index);
          findings.push({
            category: "style",
            rule: "rogue-utility-class",
            severity: "error",
            component: inferNearestComponentName(clean, cm.index, rel),
            file: rel,
            line: pos.line,
            col: pos.col,
            rogueValue: uName,
            detail: `Utility class '${uName}' is not registered in ${STYLE_LOCK_NAME}.`,
            fixable: false,
          });
        }
      }
    }

    // (9) JSX Component Usage & Prop / Variant Compliance
    const jsxElements = scanJsxElements(clean);
    for (const el of jsxElements) {
      totalChecks++;
      const pos = lineAndColAt(clean, el.index);

      // Raw HTML substitute check on feature/app files (or locked files only with --strict-raw-html)
      if ((!isLockedFoundationFile || strictRawHtml) && !isPrimitiveFile && RAW_HTML_SUBSTITUTES[el.tag]) {
        const sub = RAW_HTML_SUBSTITUTES[el.tag];
        const around = clean.slice(el.index, el.index + 240);
        if (el.tag === "input" && /type=["']file["']/.test(around)) {
          continue;
        }
        if (!rel.endsWith("/SmartImage.tsx")) {
          findings.push({
            category: "component",
            rule: "raw-html-substitute",
            severity: "warning",
            component: `<${el.tag}>`,
            file: rel,
            line: pos.line,
            col: pos.col,
            rogueValue: `<${el.tag}> -> ${sub.replacement}`,
            detail: sub.message,
            fixable: false,
          });
        }
      }

      const compSpec = knownComponents[el.tag];
      if (!compSpec) {
        if (/^[A-Z]/.test(el.tag) && !isDefinedOrExternalImport(clean, el.tag)) {
          findings.push({
            category: "component",
            rule: "untracked-component-usage",
            severity: "warning",
            component: el.tag,
            file: rel,
            line: pos.line,
            col: pos.col,
            rogueValue: `<${el.tag}>`,
            detail: `Component '<${el.tag}>' is not recorded in ${COMPONENT_LOCK_NAME}.`,
            fixable: false,
          });
        }
        continue;
      }

      const compProps = compSpec.props || {};
      const compVariants = compSpec.variants || {};

      for (const attr of el.attrs) {
        totalChecks++;
        if (attr.isSpread) continue;

        const propExists = Boolean(compProps[attr.name]);
        const isDomOrAria =
          attr.name.startsWith("aria-") ||
          attr.name.startsWith("data-") ||
          STANDARD_REACT_PROPS.has(attr.name);

        if (!propExists && !compSpec.spreadsExternalProps && !isDomOrAria) {
          findings.push({
            category: "props",
            rule: "unknown-component-prop",
            severity: "error",
            component: el.tag,
            file: rel,
            line: attr.line,
            col: attr.col,
            rogueValue: `${attr.name}=${attr.rawValue ?? "true"}`,
            detail: `Component '<${el.tag}>' received unrecorded prop '${attr.name}' (recorded props: ${Object.keys(compProps).slice(0, 10).join(", ") || "none"}).`,
            fixable: false,
          });
        }

        if (compVariants[attr.name] && attr.stringLiteral !== null) {
          const allowed = compVariants[attr.name];
          if (!allowed.includes(attr.stringLiteral)) {
            findings.push({
              category: "props",
              rule: "rogue-prop-variant",
              severity: "error",
              component: el.tag,
              file: rel,
              line: attr.line,
              col: attr.col,
              rogueValue: `${attr.name}="${attr.stringLiteral}"`,
              detail: `Component '<${el.tag}>' has rogue prop value '${attr.name}="${attr.stringLiteral}"'. Allowed: ${allowed.join(" | ")}.`,
              fixable: false,
            });
          }
        }
      }
    }
  }

  // Deduplicate & assign stable IDs + apply overrides
  const overridesData = loadOverrides(pathsInfo.lockDir);
  const seenIds = new Set();
  const items = [];

  for (const f of findings) {
    const id = makeFindingId(f);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const ov = overridesData.overrides[id];
    const status = ov?.status === "fixed" ? "open" : ov?.status || "open";
    items.push({
      id,
      ...f,
      status,
      resolutionReason: ov?.reason || null,
      resolvedBy: ov?.by || null,
      resolvedAt: ov?.at || null,
    });
  }

  const unresolvedItems = items.filter((it) => it.status === "open" || it.status === "skipped");
  const effectiveChecks = Math.max(totalChecks, items.length, 1);
  let driftRate = Math.min(100, Math.round((unresolvedItems.length / effectiveChecks) * 100));
  if (unresolvedItems.length > 0 && driftRate === 0) {
    driftRate = 1;
  }
  const complianceScore = Math.max(0, 100 - driftRate);

  return {
    checkedAt: new Date().toISOString(),
    filesScanned: uniqueCodeFiles.length + Object.keys(liveFiles).length,
    totalChecks: effectiveChecks,
    complianceScore,
    driftScore: driftRate,
    counts: {
      total: items.length,
      open: items.filter((i) => i.status === "open").length,
      fixed: items.filter((i) => i.status === "fixed").length,
      skipped: items.filter((i) => i.status === "skipped").length,
      override: items.filter((i) => i.status === "override").length,
    },
    items,
  };
}

function inferNearestComponentName(text, index, fallbackFile) {
  const before = text.slice(Math.max(0, index - 3000), index);
  const matches = Array.from(before.matchAll(/(?:export\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/g));
  if (matches.length > 0) return matches[matches.length - 1][1];
  return path.basename(fallbackFile, path.extname(fallbackFile));
}

function isDefinedOrExternalImport(code, tag) {
  const identifier = tag.split(".")[0];
  const importRe = new RegExp(`import[\\s\\S]*?\\b${identifier}\\b[\\s\\S]*?from\\s+["']([^"']+)["']`);
  const impMatch = code.match(importRe);
  if (impMatch) {
    const src = impMatch[1];
    if (!src.startsWith(".") && !src.startsWith("@components") && !src.startsWith("@primitives")) {
      return true;
    }
  }
  const localDefRe = new RegExp(`(?:function|const|class|type)\\s+${identifier}\\b`);
  return localDefRe.test(code);
}

function scanJsxElements(code) {
  const elements = [];
  // Match JSX opening tags `<TagName ...>` avoiding TypeScript generics like `Array<string>` or `useState<boolean>`
  const tagRe = /(?:^|[\s(=:{?,\[&|!>])<([A-Za-z][A-Za-z0-9_.]*)(?=[\s/>])/gm;
  let match;
  while ((match = tagRe.exec(code)) !== null) {
    const tag = match[1];
    const tagStart = match.index + match[0].indexOf("<");
    // Skip TypeScript type parameters on calls like `foo<Bar>(...)` or `React.ComponentProps<...>`
    const beforeChar = code.slice(Math.max(0, tagStart - 30), tagStart);
    if (/(?:extends|implements|as|:)\s*$/.test(beforeChar) || /[a-zA-Z0-9_]$/.test(beforeChar)) {
      continue;
    }

    // Parse attributes up to closing `>` or `/>` respecting braces and quotes
    let i = tagStart + 1 + tag.length;
    const attrs = [];
    let braceDepth = 0;
    let closed = false;

    while (i < code.length) {
      const ch = code[i];
      if (braceDepth === 0 && (ch === ">" || (ch === "/" && code[i + 1] === ">"))) {
        closed = true;
        break;
      }
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "{" && code.slice(i, i + 4) === "{...") {
        attrs.push({ isSpread: true });
        braceDepth = 1;
        i += 4;
        while (i < code.length && braceDepth > 0) {
          if (code[i] === "{") braceDepth++;
          else if (code[i] === "}") braceDepth--;
          i++;
        }
        continue;
      }
      // Attribute name
      const attrMatch = code.slice(i).match(/^([a-zA-Z_$][a-zA-Z0-9_$-]*)/);
      if (!attrMatch) {
        // Not a valid JSX tag (likely comparison or TS generic)
        break;
      }
      const attrName = attrMatch[1];
      const attrPos = lineAndColAt(code, i);
      i += attrName.length;
      while (i < code.length && /\s/.test(code[i])) i++;

      let rawValue = null;
      let stringLiteral = null;

      if (code[i] === "=") {
        i++;
        while (i < code.length && /\s/.test(code[i])) i++;
        if (code[i] === '"' || code[i] === "'") {
          const q = code[i];
          const valStart = i + 1;
          i++;
          while (i < code.length && code[i] !== q) {
            if (code[i] === "\\") i++;
            i++;
          }
          stringLiteral = code.slice(valStart, i);
          rawValue = `${q}${stringLiteral}${q}`;
          i++;
        } else if (code[i] === "{") {
          const exprStart = i;
          braceDepth = 1;
          i++;
          while (i < code.length && braceDepth > 0) {
            if (code[i] === '"' || code[i] === "'" || code[i] === "`") {
              const q = code[i];
              i++;
              while (i < code.length && code[i] !== q) {
                if (code[i] === "\\") i++;
                i++;
              }
            } else if (code[i] === "{") braceDepth++;
            else if (code[i] === "}") braceDepth--;
            i++;
          }
          rawValue = code.slice(exprStart, i);
          const innerStr = rawValue.match(/^\{\s*["']([^"']+)["']\s*\}$/);
          if (innerStr) stringLiteral = innerStr[1];
        }
      }

      attrs.push({
        isSpread: false,
        name: attrName,
        rawValue,
        stringLiteral,
        line: attrPos.line,
        col: attrPos.col,
      });
    }

    if (closed) {
      elements.push({ tag, index: tagStart, attrs });
    }
  }
  return elements;
}

// ---------------------------------------------------------------------------
// 4. Auto-Fix Helper + Interactive / CLI Resolution
// ---------------------------------------------------------------------------

function applySafeAutoFix(root, item) {
  if (!item.fixable || !item.suggestedFix) return false;
  const abs = path.resolve(root, item.file);
  if (!fs.existsSync(abs)) return false;
  const content = fs.readFileSync(abs, "utf8");
  if (!content.includes(item.rogueValue)) return false;
  const updated = content.replace(item.rogueValue, item.suggestedFix);
  fs.writeFileSync(abs, updated, "utf8");
  return true;
}

async function runInteractiveResolve(root, lockDir, report) {
  const openItems = report.items.filter((it) => it.status === "open");
  if (openItems.length === 0) {
    console.log("No open drift items to resolve.");
    return report;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, res));
  const overridesData = loadOverrides(lockDir);
  const now = new Date().toISOString();

  console.log(`\nInteractive Drift Resolution (${openItems.length} open items):\n`);
  for (let idx = 0; idx < openItems.length; idx++) {
    const it = openItems[idx];
    console.log(`[${idx + 1}/${openItems.length}] ${it.component} (${it.file}:${it.line}:${it.col})`);
    console.log(`    Rule:   ${it.rule}`);
    console.log(`    Drift:  ${it.rogueValue}`);
    console.log(`    Detail: ${it.detail}`);
    const hint = it.fixable ? ` (auto-fix available -> ${it.suggestedFix})` : "";
    const ans = (await ask(`    Action: [F]ixed${hint} / [S]kipped / [O]verride / [Q]uit > `)).trim().toLowerCase();

    if (ans === "q") break;
    if (ans === "f" || ans === "fixed") {
      if (it.fixable) {
        const ok = applySafeAutoFix(root, it);
        console.log(ok ? `    -> Applied auto-fix.` : `    -> Could not auto-patch; marked fixed.`);
      }
      overridesData.overrides[it.id] = {
        status: "fixed",
        reason: "Marked fixed via interactive CLI",
        component: it.component,
        file: it.file,
        rule: it.rule,
        at: now,
      };
      it.status = "fixed";
    } else if (ans === "s" || ans === "skipped") {
      overridesData.overrides[it.id] = {
        status: "skipped",
        reason: "Skipped in interactive review",
        component: it.component,
        file: it.file,
        rule: it.rule,
        at: now,
      };
      it.status = "skipped";
    } else if (ans === "o" || ans === "override") {
      const reason = (await ask("    Override reason: ")).trim() || "Intentional override approved by reviewer";
      overridesData.overrides[it.id] = {
        status: "override",
        reason,
        component: it.component,
        file: it.file,
        rule: it.rule,
        at: now,
      };
      it.status = "override";
    }
  }
  rl.close();
  saveOverrides(lockDir, overridesData);
  return report;
}

// ---------------------------------------------------------------------------
// 5. Output Formatters: Terminal, Markdown (PR Checklist), HTML Triage Report
// ---------------------------------------------------------------------------

function formatTerminalReport(report) {
  const lines = [];
  const badge = report.complianceScore === 100 ? "PASS" : "DRIFT DETECTED";
  lines.push("");
  lines.push(`=== Foundation Drift Check [${badge}] ===`);
  lines.push(
    `Overall Score: ${report.complianceScore}% compliant (${report.driftScore}% drift) | ` +
      `Checks: ${report.totalChecks} | Files scanned: ${report.filesScanned}`,
  );
  lines.push(
    `Checklist: ${report.counts.open} open, ${report.counts.fixed} fixed, ` +
      `${report.counts.skipped} skipped, ${report.counts.override} override`,
  );

  if (report.items.length === 0) {
    lines.push("");
    lines.push("[x] 100% compliant — zero style, component, or prop drift detected.");
    return lines.join("\n");
  }

  lines.push("");
  lines.push("Drift Checklist:");
  for (const it of report.items) {
    const box =
      it.status === "fixed"
        ? "[x] FIXED"
        : it.status === "override"
          ? "[!] OVERRIDE"
          : it.status === "skipped"
            ? "[~] SKIPPED"
            : "[ ] OPEN";
    lines.push(
      `  ${box}  ${it.component} @ ${it.file}:${it.line}:${it.col}  (${it.category}/${it.rule})`,
    );
    lines.push(`          Rogue:  ${it.rogueValue}`);
    lines.push(`          Detail: ${it.detail}`);
    lines.push(`          ID:     ${it.id}`);
    lines.push(
      `          Resolve: node scripts/foundation-drift.mjs resolve --id ${it.id} --action fixed|skipped|override`,
    );
  }
  return lines.join("\n");
}

function formatMarkdownReport(report) {
  const icon = report.complianceScore === 100 ? "100% Compliant" : `${report.complianceScore}% Compliant (${report.driftScore}% Drift)`;
  const lines = [];
  lines.push(`<!-- foundation-drift-report -->`);
  lines.push(`## Foundation Drift Check — ${icon}`);
  lines.push("");
  lines.push(
    `| Metric | Value |`,
  );
  lines.push(`| :--- | :--- |`);
  lines.push(`| **Overall Compliance** | **${report.complianceScore}%** (${report.driftScore}% drift) |`);
  lines.push(`| **Evaluated Checks** | ${report.totalChecks} across ${report.filesScanned} files |`);
  lines.push(`| **Open Drift Items** | ${report.counts.open} |`);
  lines.push(`| **Fixed** | ${report.counts.fixed} |`);
  lines.push(`| **Skipped** | ${report.counts.skipped} |`);
  lines.push(`| **Overridden** | ${report.counts.override} |`);
  lines.push("");

  if (report.items.length === 0) {
    lines.push(`- [x] All checked styles, components, and props match the locked Foundation definitions.`);
    return lines.join("\n");
  }

  lines.push(`### Checklist of Items to Resolve`);
  lines.push("");
  for (const it of report.items) {
    const checked = it.status === "fixed" || it.status === "override" ? "x" : " ";
    const statusTag =
      it.status === "fixed"
        ? "`[FIXED]`"
        : it.status === "override"
          ? "`[OVERRIDE]`"
          : it.status === "skipped"
            ? "`[SKIPPED]`"
            : "`[OPEN]`";
    lines.push(
      `- [${checked}] ${statusTag} **${it.component}** (\`${it.file}:${it.line}:${it.col}\`) — **${it.rule}**: \`${it.rogueValue}\` — ${it.detail}`,
    );
    lines.push(
      `  - Actions: \`node scripts/foundation-drift.mjs resolve --id ${it.id} --action fixed\` | \`skipped\` | \`override --reason "..."\``,
    );
  }
  lines.push("");
  lines.push(
    `> **Lock Update Rule:** Lock files (\`style-definitions.lock.json\` & \`component-definition-props.json\`) only update via the manual **Update Foundation Lock Files** workflow (\`workflow_dispatch\`) or \`node scripts/foundation-drift.mjs update\`.`,
  );
  return lines.join("\n");
}

function formatHtmlReport(report) {
  const payloadJson = JSON.stringify(report).replace(/<\/script>/gi, "<\\/script>");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Foundation Drift Report</title>
  <style>
    :root {
      --bg: #f8f7f4; --card: #ffffff; --fg: #1b2421; --muted: #5f6b66;
      --border: #dfe3e0; --ok: #1b6b47; --warn: #9a5b13; --err: #b42318;
      --override: #3b49df;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); padding: 24px; }
    .wrap { max-width: 1080px; margin: 0 auto; display: grid; gap: 16px; }
    .header { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; }
    .score { font-size: 28px; font-weight: 700; }
    .score.ok { color: var(--ok); }
    .score.bad { color: var(--err); }
    .meta { color: var(--muted); font-size: 13px; margin-top: 4px; }
    .list { display: grid; gap: 10px; }
    .item { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; display: grid; gap: 8px; }
    .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .title { font-weight: 600; font-size: 14px; }
    .loc { font-family: ui-monospace, monospace; font-size: 12px; color: var(--muted); }
    .rogue { font-family: ui-monospace, monospace; font-size: 12px; background: #f2f4f3; padding: 6px 8px; border-radius: 6px; overflow-x: auto; }
    .detail { font-size: 13px; color: var(--muted); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    button { cursor: pointer; border: 1px solid var(--border); background: #fff; color: var(--fg); padding: 6px 12px; border-radius: 6px; font-size: 12px; font-weight: 600; }
    button[data-active="true"].btn-fixed { background: var(--ok); border-color: var(--ok); color: #fff; }
    button[data-active="true"].btn-skipped { background: var(--warn); border-color: var(--warn); color: #fff; }
    button[data-active="true"].btn-override { background: var(--override); border-color: var(--override); color: #fff; }
    .pill { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; text-transform: uppercase; border: 1px solid var(--border); }
    .cmd-box { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    pre { margin: 8px 0 0; font-family: ui-monospace, monospace; font-size: 12px; background: #f2f4f3; padding: 10px; border-radius: 6px; overflow-x: auto; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div>
        <div id="score" class="score"></div>
        <div id="summary" class="meta"></div>
      </div>
      <div class="actions">
        <button id="copy-cmds" type="button">Copy CLI Resolve Commands</button>
      </div>
    </div>
    <div id="checklist" class="list"></div>
    <div class="cmd-box">
      <strong>CLI Resolution Commands (apply locally &amp; commit <code>.foundation/drift-overrides.json</code>):</strong>
      <pre id="cmds"></pre>
    </div>
  </div>
  <script>
    const report = ${payloadJson};
    const state = Object.fromEntries(report.items.map(it => [it.id, it.status]));

    function render() {
      const unresolved = report.items.filter(it => state[it.id] === 'open' || state[it.id] === 'skipped').length;
      let drift = Math.min(100, Math.round((unresolved / Math.max(report.totalChecks, report.items.length, 1)) * 100));
      if (unresolved > 0 && drift === 0) drift = 1;
      const compliance = Math.max(0, 100 - drift);

      const scoreEl = document.getElementById('score');
      scoreEl.textContent = compliance + '% Compliant (' + drift + '% Drift)';
      scoreEl.className = 'score ' + (compliance === 100 ? 'ok' : 'bad');

      document.getElementById('summary').textContent =
        'Checked ' + report.totalChecks + ' assertions across ' + report.filesScanned +
        ' files — ' + unresolved + ' unresolved item(s).';

      const listEl = document.getElementById('checklist');
      listEl.innerHTML = '';
      if (report.items.length === 0) {
        listEl.innerHTML = '<div class="item"><strong>100% compliant</strong> — zero style, component, or prop drift found.</div>';
      }

      const cmds = [];
      for (const it of report.items) {
        const st = state[it.id];
        if (st !== 'open') {
          cmds.push('node scripts/foundation-drift.mjs resolve --id ' + it.id + ' --action ' + st);
        }
        const div = document.createElement('div');
        div.className = 'item';
        div.innerHTML =
          '<div class="top">' +
            '<div><span class="title">' + escapeHtml(it.component) + '</span> <span class="loc">' + escapeHtml(it.file + ':' + it.line + ':' + it.col) + '</span></div>' +
            '<span class="pill">' + escapeHtml(st) + ' · ' + escapeHtml(it.rule) + '</span>' +
          '</div>' +
          '<div class="rogue">' + escapeHtml(it.rogueValue) + '</div>' +
          '<div class="detail">' + escapeHtml(it.detail) + '</div>';

        const act = document.createElement('div');
        act.className = 'actions';
        for (const action of ['fixed', 'skipped', 'override']) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-' + action;
          btn.dataset.active = String(st === action);
          btn.textContent = action.charAt(0).toUpperCase() + action.slice(1);
          btn.onclick = () => { state[it.id] = state[it.id] === action ? 'open' : action; render(); };
          act.appendChild(btn);
        }
        div.appendChild(act);
        listEl.appendChild(div);
      }
      document.getElementById('cmds').textContent = cmds.length ? cmds.join('\\n') : '# No item resolutions selected yet';
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    document.getElementById('copy-cmds').onclick = () => {
      const txt = document.getElementById('cmds').textContent;
      navigator.clipboard && navigator.clipboard.writeText(txt);
    };

    render();
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// 6. Diff Summary for Manual `update`
// ---------------------------------------------------------------------------

function diffLocks(prevStyle, nextStyle, prevComp, nextComp) {
  const prevTokens = new Set(Object.keys(prevStyle?.tokens || {}));
  const nextTokens = new Set(Object.keys(nextStyle.tokens || {}));
  const prevUtils = new Set(Object.keys(prevStyle?.utilities || {}));
  const nextUtils = new Set(Object.keys(nextStyle.utilities || {}));
  const prevComps = new Set(Object.keys(prevComp?.components || {}));
  const nextComps = new Set(Object.keys(nextComp.components || {}));

  const addedTokens = [...nextTokens].filter((t) => !prevTokens.has(t));
  const removedTokens = [...prevTokens].filter((t) => !nextTokens.has(t));
  const addedUtils = [...nextUtils].filter((u) => !prevUtils.has(u));
  const removedUtils = [...prevUtils].filter((u) => !nextUtils.has(u));
  const addedComps = [...nextComps].filter((c) => !prevComps.has(c));
  const removedComps = [...prevComps].filter((c) => !nextComps.has(c));
  const modifiedComps = [...nextComps].filter(
    (c) => prevComps.has(c) && prevComp.components[c].hash !== nextComp.components[c].hash,
  );

  return {
    addedTokens,
    removedTokens,
    addedUtils,
    removedUtils,
    addedComps,
    removedComps,
    modifiedComps,
  };
}

// ---------------------------------------------------------------------------
// 7. Main Entrypoint
// ---------------------------------------------------------------------------

async function main() {
  const { command, flags } = parseArgs(process.argv);
  const root = path.resolve(flags.root || process.cwd());
  const pathsInfo = detectWorkspacePaths(root, flags);
  const styleLockPath = path.join(pathsInfo.lockDir, STYLE_LOCK_NAME);
  const compLockPath = path.join(pathsInfo.lockDir, COMPONENT_LOCK_NAME);

  if (command === "help" || flags.help || flags.h) {
    console.log(`Foundation Drift CLI v${VERSION}

Usage:
  node scripts/foundation-drift.mjs init [--force] [--styles ...] [--primitives ...] [--components ...]
  node scripts/foundation-drift.mjs update [--reason "..."]
  node scripts/foundation-drift.mjs check [--staged | --diff <range> | --base <ref> | --files <a,b> | --all]
                                          [--format terminal|markdown|json] [--html <path>] [--interactive] [--allow-skipped]
  node scripts/foundation-drift.mjs resolve --id <itemId> --action fixed|skipped|override [--reason "..."]
  node scripts/foundation-drift.mjs resolve --clear <itemId>
`);
    process.exit(0);
  }

  if (command === "init") {
    if ((fs.existsSync(styleLockPath) || fs.existsSync(compLockPath)) && !flags.force) {
      console.error(
        `Lock files already exist in ${toPosix(root, pathsInfo.lockDir)}. ` +
          `Use 'update' (manual CI command) to update them, or pass --force to re-initialize.`,
      );
      process.exit(1);
    }

    const styleLock = extractCssDefinitions(root, pathsInfo.styleDirs);
    const compLock = extractComponentDefinitions(root, pathsInfo.primitiveDirs, pathsInfo.componentDirs);

    fs.mkdirSync(pathsInfo.lockDir, { recursive: true });
    fs.writeFileSync(styleLockPath, JSON.stringify(styleLock, null, 2) + "\n", "utf8");
    fs.writeFileSync(compLockPath, JSON.stringify(compLock, null, 2) + "\n", "utf8");

    console.log(`Initialized Foundation lock files in ${toPosix(root, pathsInfo.lockDir)}:`);
    console.log(
      `  1. ${STYLE_LOCK_NAME}: ${styleLock.summary.tokenCount} CSS tokens, ` +
        `${styleLock.summary.utilityCount} @utility rules, ` +
        `${styleLock.summary.themeUtilityCount} @theme utilities across ${styleLock.summary.cssFileCount} CSS files`,
    );
    console.log(
      `  2. ${COMPONENT_LOCK_NAME}: ${compLock.summary.componentCount} components, ` +
        `${compLock.summary.variantTypeCount} variant unions across ${compLock.summary.sourceFileCount} component files`,
    );
    process.exit(0);
  }

  if (command === "update") {
    const prevStyle = fs.existsSync(styleLockPath) ? JSON.parse(fs.readFileSync(styleLockPath, "utf8")) : null;
    const prevComp = fs.existsSync(compLockPath) ? JSON.parse(fs.readFileSync(compLockPath, "utf8")) : null;

    const nextStyle = extractCssDefinitions(root, pathsInfo.styleDirs);
    const nextComp = extractComponentDefinitions(root, pathsInfo.primitiveDirs, pathsInfo.componentDirs);
    if (flags.reason) {
      nextStyle.updateReason = String(flags.reason);
      nextComp.updateReason = String(flags.reason);
    }

    const diff = diffLocks(prevStyle, nextStyle, prevComp, nextComp);
    fs.mkdirSync(pathsInfo.lockDir, { recursive: true });
    fs.writeFileSync(styleLockPath, JSON.stringify(nextStyle, null, 2) + "\n", "utf8");
    fs.writeFileSync(compLockPath, JSON.stringify(nextComp, null, 2) + "\n", "utf8");

    console.log(`Manually updated Foundation lock files in ${toPosix(root, pathsInfo.lockDir)}:`);
    console.log(`  Tokens:     +${diff.addedTokens.length} / -${diff.removedTokens.length} (total ${nextStyle.summary.tokenCount})`);
    console.log(`  Utilities:  +${diff.addedUtils.length} / -${diff.removedUtils.length} (total ${nextStyle.summary.utilityCount})`);
    console.log(
      `  Components: +${diff.addedComps.length} / -${diff.removedComps.length} / ~${diff.modifiedComps.length} modified (total ${nextComp.summary.componentCount})`,
    );
    process.exit(0);
  }

  if (command === "resolve") {
    const overridesData = loadOverrides(pathsInfo.lockDir);
    if (flags.clear) {
      delete overridesData.overrides[String(flags.clear)];
      saveOverrides(pathsInfo.lockDir, overridesData);
      console.log(`Cleared resolution for item ${flags.clear}.`);
      process.exit(0);
    }

    const id = flags.id;
    const action = flags.action;
    if (!id || !["fixed", "skipped", "override"].includes(String(action))) {
      console.error("Usage: resolve --id <itemId> --action fixed|skipped|override [--reason \"...\"]");
      process.exit(1);
    }

    const lastReportPath = path.join(pathsInfo.lockDir, REPORT_JSON_NAME);
    let itemMeta = null;
    if (fs.existsSync(lastReportPath)) {
      const lastReport = JSON.parse(fs.readFileSync(lastReportPath, "utf8"));
      itemMeta = (lastReport.items || []).find((it) => it.id === id) || null;
    }

    if (action === "fixed" && itemMeta?.fixable) {
      applySafeAutoFix(root, itemMeta);
    }

    overridesData.overrides[String(id)] = {
      status: String(action),
      reason: flags.reason ? String(flags.reason) : `Marked ${action} via CLI`,
      component: itemMeta?.component || null,
      file: itemMeta?.file || null,
      rule: itemMeta?.rule || null,
      at: new Date().toISOString(),
    };
    saveOverrides(pathsInfo.lockDir, overridesData);
    console.log(`Recorded '${action}' for drift item ${id}.`);
    process.exit(0);
  }

  if (command === "check") {
    if (!fs.existsSync(styleLockPath) || !fs.existsSync(compLockPath)) {
      console.error(
        `Missing lock files in ${toPosix(root, pathsInfo.lockDir)}. Run 'node scripts/foundation-drift.mjs init' first.`,
      );
      process.exit(1);
    }

    const styleLock = JSON.parse(fs.readFileSync(styleLockPath, "utf8"));
    const compLock = JSON.parse(fs.readFileSync(compLockPath, "utf8"));

    let targetFiles = null;
    if (flags.files) {
      targetFiles = String(flags.files)
        .split(",")
        .map((s) => path.resolve(root, s.trim()))
        .filter((p) => fs.existsSync(p));
    } else if (!flags.all && (flags.staged || flags.diff || flags.base)) {
      targetFiles = getChangedFilesFromGit(root, flags);
    }

    const scan = () => flags.staged
      ? scanStagedSnapshot(root, flags, targetFiles)
      : scanCodeForDrift({ root, pathsInfo, styleLock, compLock, targetFiles });
    let report = scan();

    if (flags.interactive) {
      await runInteractiveResolve(root, pathsInfo.lockDir, report);
      if (flags.staged) console.log("Stage any fixes or override changes before committing.");
      // A staged check must not pass on changes that are still unstaged.
      report = scan();
    }

    fs.mkdirSync(pathsInfo.lockDir, { recursive: true });
    fs.writeFileSync(path.join(pathsInfo.lockDir, REPORT_JSON_NAME), JSON.stringify(report, null, 2) + "\n", "utf8");

    if (flags.html) {
      const htmlPath = path.resolve(root, String(flags.html));
      fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
      fs.writeFileSync(htmlPath, formatHtmlReport(report), "utf8");
    }

    const format = String(flags.format || "terminal").toLowerCase();
    if (format === "json") {
      console.log(JSON.stringify(report, null, 2));
    } else if (format === "markdown" || format === "md") {
      console.log(formatMarkdownReport(report));
    } else {
      console.log(formatTerminalReport(report));
    }

    const blockingCount = flags["allow-skipped"]
      ? report.counts.open
      : report.counts.open + report.counts.skipped;
    process.exit(blockingCount > 0 ? 1 : 0);
  }

  console.error(`Unknown command '${command}'. Run with --help for usage.`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
