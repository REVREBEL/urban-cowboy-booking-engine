#!/usr/bin/env node
// Static export has no redirect config, so emit compatibility pages at the
// pre-reorganization component URLs. Each page uses a meta refresh plus a
// canonical link and a plain anchor/JS fallback, and honours the Pages base path.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveDocsBasePath } from "./base-path.mjs";
import { LEGACY_DOC_REDIRECTS, redirectHtml } from "./legacy-doc-redirects.mjs";

const out = process.argv[2] ?? "docs-app/out";
if (!existsSync(out)) {
  console.error(`legacy docs redirects failed: missing static output ${out}`);
  process.exit(1);
}

const basePath = resolveDocsBasePath();
for (const [from, to] of LEGACY_DOC_REDIRECTS) {
  const path = join(out, from, "index.html");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, redirectHtml(from, to, basePath));
}
console.log(`generated ${LEGACY_DOC_REDIRECTS.length} legacy docs redirect pages (base ${basePath || "/"})`);
