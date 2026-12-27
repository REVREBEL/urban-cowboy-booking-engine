#!/usr/bin/env node
// Mechanical route discovery for the booking Worker.
//
// worker/index.ts is the single routing table for the deployed Worker AND for
// the local Cloudflare Vite Worker (scripts/dev-worker.mjs -> vite.config.ts
// @cloudflare/vite-plugin). Everything else (admin-shell proxy, client API,
// build-time D1 REST client) is a consumer of these routes, not a second
// router. So the inventory is extracted from that file rather than hand-written,
// which is what lets CI detect an undocumented route the moment somebody adds
// an `if (url.pathname...)` branch.
//
// No dependencies: this deliberately uses only node builtins so the CI check
// can run before `pnpm install` if needed.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export const WORKER_SOURCE = "worker/index.ts";
export const PROXY_SOURCE = "admin-app/lib/api-proxy.ts";

const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

/** Extract the body of a regex literal such as /^\/api\/x\/?$/i. */
function regexLiteralBody(literal) {
  const match = /^\/([\s\S]*)\/([a-z]*)$/.exec(literal);
  return match ? match[1] : literal;
}

/** Param names inferred from `let x: string;` declarations inside the branch. */
function declaredParamNames(block) {
  const names = [];
  for (const match of block.matchAll(/\blet\s+([A-Za-z_$][\w$]*)\s*:\s*string\s*;/g)) {
    names.push(match[1]);
  }
  return names;
}

/** Fallback when a branch does not declare its captured ids as `let` bindings. */
const SEGMENT_PARAMS = {
  users: "userId",
  locations: "locationId",
  buildings: "buildingId",
  rooms: "roomId",
  themes: "themeId",
  colors: "code",
  policies: "policyId",
  rates: "rateId",
  "rate-cards": "rateCardId",
  outlets: "outletId",
  activities: "activityId",
  events: "eventId",
  "instagram-posts": "postId",
  media: "mediaId",
  icons: "iconId",
  "event-images": "imageId",
  "app-copy": "copyKey",
  "app-settings": "settingKey",
  snapshots: "collection",
  items: "itemId",
  campaigns: "campaignId",
  carts: "cartId",
  deliveries: "deliveryId",
  tokens: "tokenId",
  reviews: "reviewId",
  "physical-rooms": "unitId",
  components: "componentId",
  hotspots: "mappingId",
  assignments: "assignmentId",
  "amenities-features": "featureId",
  fonts: "fontId",
  mews: "mewsRoute",
  artwork: "file",
};

/** Split a regex body into top-level literal strings and parenthesised groups. */
function tokenize(body) {
  const tokens = [];
  let literal = "";
  let i = 0;
  while (i < body.length) {
    const char = body[i];
    if (char === "\\") {
      // Unescape the handful of escapes used by the Worker's route patterns.
      const next = body[i + 1] ?? "";
      if ("/.$-".includes(next)) { literal += next; i += 2; continue; }
      literal += char + next;
      i += 2;
      continue;
    }
    if (char === "(") {
      if (literal) { tokens.push({ kind: "literal", value: literal }); literal = ""; }
      let depth = 1;
      let inner = "";
      i += 1;
      while (i < body.length && depth > 0) {
        if (body[i] === "\\") { inner += body[i] + (body[i + 1] ?? ""); i += 2; continue; }
        if (body[i] === "(") depth += 1;
        if (body[i] === ")") { depth -= 1; if (depth === 0) { i += 1; break; } }
        inner += body[i];
        i += 1;
      }
      tokens.push({ kind: "group", value: inner });
      continue;
    }
    literal += char;
    i += 1;
  }
  if (literal) tokens.push({ kind: "literal", value: literal });
  return tokens;
}

/** Split group content on top-level `|`. */
function splitAlternatives(inner) {
  const options = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < inner.length; i += 1) {
    const char = inner[i];
    if (char === "\\") { current += char + (inner[i + 1] ?? ""); i += 1; continue; }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "|" && depth === 0) { options.push(current); current = ""; continue; }
    current += char;
  }
  options.push(current);
  return options;
}

/** A group is a parameter when it contains a character class or a wildcard. */
function isParamGroup(inner) {
  return /\[[^\]]*\]|\.\+/.test(inner);
}

/**
 * Expand one regex body into concrete path templates. Param names are assigned
 * by capture position: `let x: string;` declarations first, then the preceding
 * literal segment, then a positional fallback.
 */
function toTemplates(body) {
  let variants = [[]]; // each variant is a list of { literal } | { param }
  for (const token of tokenize(body)) {
    if (token.kind === "literal") {
      // A bare `.+` wildcard (not inside a group) is a trailing path param.
      const parts = token.value.split(/(\.\+)/).filter(Boolean);
      for (const part of parts) {
        for (const variant of variants) variant.push(part === ".+" ? { param: true } : { literal: part });
      }
      continue;
    }
    if (!token.value.startsWith("?:") && isParamGroup(token.value)) {
      for (const variant of variants) variant.push({ param: true });
      continue;
    }
    const raw = token.value.startsWith("?:") ? token.value.slice(2) : token.value;
    const options = splitAlternatives(raw);
    if (options.length > 1) {
      const expanded = [];
      for (const variant of variants) {
        for (const option of options) {
          for (const tail of toTemplates(option)) expanded.push([...variant, ...tail]);
        }
      }
      variants = expanded;
      continue;
    }
    if (isParamGroup(raw)) {
      for (const variant of variants) variant.push({ param: true });
      continue;
    }
    const nested = toTemplates(raw);
    const expanded = [];
    for (const variant of variants) for (const tail of nested) expanded.push([...variant, ...tail]);
    variants = expanded;
  }
  return variants;
}

/** Turn one Worker path regex into one or more OpenAPI-style path templates. */
export function normalizePattern(pattern, block = "", paramOverrides = []) {
  let body = pattern.replace(/^\^/, "");
  // Strip the trailing anchor forms used by the Worker's route patterns. Done as
  // literal suffixes so escaped slashes cannot confuse a regex delimiter.
  for (const suffix of ["(?:\\/|$)", "(?:/|$)", "\\/?$", "/?$", "$"]) {
    if (body.endsWith(suffix)) { body = body.slice(0, -suffix.length); break; }
  }
  const declared = declaredParamNames(block);
  const paths = [];
  for (const variant of toTemplates(body)) {
    let path = "";
    let index = 0;
    for (const part of variant) {
      if (part.literal !== undefined) { path += part.literal; continue; }
      const segment = path.split("/").filter(Boolean).pop() ?? "";
      const name = paramOverrides[index] ?? declared[index] ?? SEGMENT_PARAMS[segment] ?? `param${index + 1}`;
      path += `{${name}}`;
      index += 1;
    }
    paths.push(path.replace(/\/$/, "") || "/");
  }
  return [...new Set(paths)];
}

// ---------------------------------------------------------------------------
// Curated overlays for the few routes whose dispatch is NOT expressible as a
// routing-layer method guard. Each has an explicit source reference so the
// inventory stays auditable; verify-api-contract.mjs checks these still exist.
// ---------------------------------------------------------------------------

/** Nested router: worker/system-admin.ts owns its own path/method table. */
const NESTED_ROUTERS = [
  { path: "/api/admin/system-users", methods: ["GET", "POST"], source: "worker/system-admin.ts:21" },
  { path: "/api/admin/system-users/audit", methods: ["GET"], source: "worker/system-admin.ts:22" },
  { path: "/api/admin/system-users/{id}", methods: ["PATCH"], source: "worker/system-admin.ts:30" },
  { path: "/api/admin/system-users/{id}/access", methods: ["PUT"], source: "worker/system-admin.ts:30" },
  { path: "/api/admin/system-roles", methods: ["GET"], source: "worker/system-admin.ts:22" },
  { path: "/api/admin/system-permissions", methods: ["GET"], source: "worker/system-admin.ts:22" },
  { path: "/api/admin/system-tenants", methods: ["GET"], source: "worker/system-admin.ts:22" },
];

/** Handler-enforced method guards (no `request.method` check in index.ts). */
const METHOD_OVERRIDES = {
  "/api/admin/audit-logs": { methods: ["GET"], source: "worker/audit-sync.ts:844" },
  "/api/admin/data-sync/mews-references": { methods: ["POST"], source: "worker/audit-sync.ts:2004" },
};

/** Capture positions that `let x: string;` inference cannot name correctly. */
const PARAM_OVERRIDES = {
  "^\\/api\\/admin\\/policy-targets\\/([^/]+)\\/([^/]+)\\/assignments\\/?$": ["targetType", "targetId"],
  "^\\/(?:api\\/admin\\/rate-cards\\/artwork|assets\\/rate-cards)\\/\\.+$": ["file"],
};

/** Collect allowed methods from the method guards in a routing branch. */
function methodsFor(block) {
  const positive = new Set();
  const negative = new Set();
  for (const match of block.matchAll(/request\.method\s*(===|!==|==|!=)\s*"(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)"/g)) {
    (match[1].startsWith("!") ? negative : positive).add(match[2]);
  }
  for (const match of block.matchAll(/\[([^\]]*)\]\s*\.includes\(\s*request\.method\s*\)/g)) {
    for (const value of match[1].matchAll(/"(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)"/g)) positive.add(value[1]);
  }
  // `request.method.toUpperCase()` means the ROUTES table decides (Mews proxy).
  if (/request\.method\.toUpperCase\(\)/.test(block)) return ["TABLE"];
  // Guard semantics in worker/index.ts: `!==` guards are always reject-others
  // (`if (method !== "POST") return 404; return handler`), so the negated
  // methods are the ALLOWED ones, not the excluded ones. `===` guards dispatch
  // to distinct handlers in the same block. The allowed set is therefore the
  // union of both. Verified by tests/apiContract.test.mjs against real routes.
  const methods = new Set([...positive, ...negative]);
  return methods.size ? HTTP_METHODS.filter((m) => methods.has(m)) : ["ALL"];
}

/** Parse the /api/mews/* ROUTES table into concrete path/method entries. */
function parseMewsRoutes(source) {
  const start = source.indexOf("const ROUTES:");
  if (start < 0) return [];
  const end = source.indexOf("\n};", start);
  const table = source.slice(start, end < 0 ? start + 2000 : end);
  const routes = [];
  for (const match of table.matchAll(/^\s{2}("?[a-z0-9-]+"?):\s*\{([^}]*)\}/gm)) {
    const key = match[1].replace(/"/g, "");
    const methods = HTTP_METHODS.filter((m) => new RegExp(`\\b${m}\\s*:`).test(match[2]));
    routes.push({ path: `/api/mews/${key}`, methods });
  }
  return routes;
}

/** Parse the admin-shell proxy allowlist from its source file. */
export function parseProxyAllowlist(proxySource) {
  const prefixes = [];
  const exact = new Set();
  const prefixBlock = /const ALLOWED_PREFIXES = \[([\s\S]*?)\] as const;/.exec(proxySource)?.[1] ?? "";
  for (const match of prefixBlock.matchAll(/"(\/api\/[^"]*)"/g)) prefixes.push(match[1]);
  const exactBlock = /const ALLOWED_EXACT_PATHS = new Set\(\[([\s\S]*?)\]\)/.exec(proxySource)?.[1] ?? "";
  for (const match of exactBlock.matchAll(/"(\/api\/[^"]*)"/g)) exact.add(match[1]);
  return {
    prefixes,
    exact,
    hasIconPattern: proxySource.includes("\\/api\\/icons\\/[0-9a-f]"),
  };
}

export function isProxyAllowed(path, allowlist) {
  if (allowlist.exact.has(path)) return true;
  if (/^\/api\/icons\/(?:\{[^}]+\}|[0-9a-fA-F-]+)\.svg$/.test(path)) return allowlist.hasIconPattern;
  return allowlist.prefixes.some((prefix) => path === prefix.slice(0, -1) || path.startsWith(prefix));
}

/** Extract every routed path/method from the Worker source. */
export function extractRoutes(workerSource, proxySource) {
  const lines = workerSource.split("\n");
  const proxy = parseProxyAllowlist(proxySource);
  const guards = [];

  lines.forEach((line, i) => {
    const patterns = [];
    for (const match of line.matchAll(/url\.pathname\.match\(\s*(\/(?:\\.|[^\n])*?\/[a-z]*)\s*\)/g)) {
      patterns.push(regexLiteralBody(match[1]));
    }
    for (const match of line.matchAll(/(\/(?:\\.|[^\n])*?\/[a-z]*)\.test\(\s*url\.pathname\s*\)/g)) {
      patterns.push(regexLiteralBody(match[1]));
    }
    for (const match of line.matchAll(/url\.pathname\s*===\s*"(\/api\/[^"]+)"/g)) {
      patterns.push(match[1].replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
    }
    for (const pattern of patterns) guards.push({ line: i + 1, pattern });
  });

  const entries = [];
  guards.forEach((guard, index) => {
    const end = (guards[index + 1]?.line ?? lines.length + 1) - 1;
    const block = lines.slice(guard.line - 1, Math.max(guard.line, end)).join("\n");
    const paths = normalizePattern(guard.pattern, block, PARAM_OVERRIDES[guard.pattern] ?? []);
    let methods = methodsFor(block);
    if (methods[0] === "TABLE") return; // replaced by the ROUTES table below
    // system-admin.ts is a nested router; its concrete paths are listed above.
    if (paths.every((path) => path.startsWith("/api/admin/system-"))) return;
    const handlerDispatched = methods[0] === "ALL";
    if (handlerDispatched) methods = HTTP_METHODS;
    for (const path of paths) {
      const override = METHOD_OVERRIDES[path];
      entries.push({
        path,
        methods: override ? override.methods : [...methods],
        pattern: guard.pattern,
        source: override ? override.source : `${WORKER_SOURCE}:${guard.line}`,
        methodGuard: override || handlerDispatched ? "handler" : "router",
        adminProxy: isProxyAllowed(path, proxy),
      });
    }
  });

  for (const route of NESTED_ROUTERS) {
    entries.push({ ...route, pattern: null, methodGuard: "nested-router", adminProxy: true });
  }

  // The /api/mews/{route} dispatcher is expanded from the ROUTES table so the
  // inventory has concrete, callable paths instead of one opaque wildcard.
  for (const route of parseMewsRoutes(workerSource)) {
    entries.push({
      path: route.path,
      methods: route.methods.length ? route.methods : ["ALL"],
      pattern: `^\\/api\\/mews\\/${route.path.split("/").pop()}\\/?$`,
      source: `${WORKER_SOURCE}:228`,
      methodGuard: "routes-table",
      adminProxy: isProxyAllowed(route.path, proxy),
    });
  }

  // Two guards can target the same path (e.g. artwork upload POST and static
  // artwork GET/HEAD). Merge them into one path item with the union of methods.
  const merged = new Map();
  for (const entry of entries) {
    const existing = merged.get(entry.path);
    if (!existing) { merged.set(entry.path, { ...entry, sources: [entry.source] }); continue; }
    existing.methods = HTTP_METHODS.filter((m) => existing.methods.includes(m) || entry.methods.includes(m));
    existing.sources = [...new Set([...existing.sources, entry.source])];
    if (existing.methodGuard !== entry.methodGuard) existing.methodGuard = "mixed";
    existing.adminProxy = existing.adminProxy || entry.adminProxy;
    if (existing.pattern !== entry.pattern) existing.pattern = null;
  }
  const final = [...merged.values()].sort((a, b) => a.path.localeCompare(b.path));
  return { entries: final, proxy };
}

export function readSources() {
  return {
    workerSource: readFileSync(resolve(root, WORKER_SOURCE), "utf8"),
    proxySource: readFileSync(resolve(root, PROXY_SOURCE), "utf8"),
  };
}

export { HTTP_METHODS };
