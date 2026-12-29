#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const target = args.find((a) => !a.startsWith("--"));

if (!target) {
  console.error("Usage: node scope-ap.mjs <file-or-dir> [--dry-run]");
  process.exit(1);
}

// Classes that should NOT get the `ap:` prefix
const SKIP_EXACT = new Set(["ap", "group", "peer"]);
const SKIP_PREFIXES = ["ap:", "ap-", "group/", "peer/"];

function shouldSkip(cls) {
  if (!cls || SKIP_EXACT.has(cls)) return true;
  return SKIP_PREFIXES.some((p) => cls.startsWith(p));
}

function transformHtml(html) {
  // 1. Prefix classes in class="..." attributes
  let out = html.replace(/\bclass="([^"]*)"/g, (match, classList) => {
    const updated = classList
      .trim()
      .split(/\s+/)
      .map((cls) => (shouldSkip(cls) ? cls : `ap:${cls}`))
      .join(" ");
    return `class="${updated}"`;
  });

  // 2. Ensure <body> has the `ap` scoping class (not `ap:`)
  out = out.replace(/<body([^>]*)>/i, (match, attrs) => {
    if (/\bclass="/i.test(attrs)) {
      return match.replace(/\bclass="([^"]*)"/i, (_, cls) => {
        const list = cls.split(/\s+/).filter(Boolean);
        if (!list.includes("ap")) list.unshift("ap");
        return `class="${list.join(" ")}"`;
      });
    }
    return `<body class="ap"${attrs}>`;
  });

  return out;
}

function getHtmlFiles(entry) {
  const stat = fs.statSync(entry);
  if (stat.isFile()) return [entry];

  const files = [];
  for (const item of fs.readdirSync(entry, { withFileTypes: true })) {
    const full = path.join(entry, item.name);
    if (item.isDirectory()) {
      files.push(...getHtmlFiles(full));
    } else if (item.isFile() && item.name.endsWith(".html")) {
      files.push(full);
    }
  }
  return files;
}

for (const file of getHtmlFiles(target)) {
  const original = fs.readFileSync(file, "utf8");
  const updated = transformHtml(original);

  if (original === updated) continue;

  if (dryRun) {
    console.log(`[dry-run] Would update: ${file}`);
  } else {
    fs.writeFileSync(file, updated, "utf8");
    console.log(`Updated: ${file}`);
  }
}