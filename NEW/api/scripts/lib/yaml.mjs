#!/usr/bin/env node
// Small, dependency-free YAML 1.2 emitter/parser for the restricted subset the
// OpenAPI generator produces: mappings, sequences, and JSON-quoted or plain
// scalars. Keeping this local means `verify-api-contract.mjs` can parse and
// round-trip the canonical spec without adding a package or rewriting the
// pnpm lockfile.

const PLAIN = /^[A-Za-z0-9_][A-Za-z0-9_./:@-]*$/;

/** Strings that would be ambiguous as YAML plain scalars. */
const RESERVED = new Set(["true", "false", "null", "yes", "no", "on", "off", "~"]);

function scalar(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value !== "string") return JSON.stringify(String(value));
  if (value === "") return '""';
  if (PLAIN.test(value) && !RESERVED.has(value.toLowerCase()) && !/^-?\d/.test(value)) return value;
  return JSON.stringify(value);
}

function key(value) {
  const text = String(value);
  return PLAIN.test(text) && !RESERVED.has(text.toLowerCase()) ? text : JSON.stringify(text);
}

function emit(value, indent) {
  const pad = " ".repeat(indent);
  if (Array.isArray(value)) {
    if (!value.length) return [`${pad}[]`];
    return value.flatMap((item) => {
      if (item && typeof item === "object") {
        const lines = emit(item, indent + 2);
        // Pull the first line up onto the "- " marker.
        lines[0] = `${pad}- ${lines[0].slice(indent + 2)}`;
        return lines;
      }
      return [`${pad}- ${scalar(item)}`];
    });
  }
  if (value && typeof value === "object") {
    const pairs = Object.entries(value);
    if (!pairs.length) return [`${pad}{}`];
    return pairs.flatMap(([name, item]) => {
      if (item && typeof item === "object" && Object.keys(item).length) {
        return [`${pad}${key(name)}:`, ...emit(item, indent + 2)];
      }
      const inline = Array.isArray(item) ? "[]" : item && typeof item === "object" ? "{}" : scalar(item);
      return [`${pad}${key(name)}: ${inline}`];
    });
  }
  return [`${pad}${scalar(value)}`];
}

export function stringify(value) {
  return emit(value, 0).join("\n") + "\n";
}

function parseScalar(text) {
  if (text === "null" || text === "~") return null;
  if (text === "true") return true;
  if (text === "false") return false;
  if (text.startsWith('"')) return JSON.parse(text);
  if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) return Number(text);
  return text;
}

/**
 * Parse the emitted block-YAML subset back into a JS value. Throws on
 * indentation/shape errors so a corrupted spec fails verification.
 */
export function parse(text) {
  const lines = text.split("\n").map((raw, n) => ({ raw, n: n + 1 }))
    .filter(({ raw }) => raw.trim() !== "" && !raw.trimStart().startsWith("#"))
    .map(({ raw, n }) => ({
      indent: raw.length - raw.trimStart().length,
      content: raw.trim(),
      n,
    }));
  let pos = 0;

  // Separator colon, skipping over a JSON-quoted key such as "$ref".
  function colonIndex(text) {
    if (text.startsWith('"')) {
      let i = 1;
      while (i < text.length) {
        if (text[i] === "\\") { i += 2; continue; }
        if (text[i] === '"') break;
        i += 1;
      }
      return text[i] === '"' && text[i + 1] === ":" ? i + 1 : -1;
    }
    return text.indexOf(":");
  }

  function entry(line) {
    const colon = colonIndex(line.content);
    if (colon < 1) throw new Error(`line ${line.n}: expected "key: value"`);
    return {
      name: parseScalar(line.content.slice(0, colon).trim()),
      rest: line.content.slice(colon + 1).trim(),
      n: line.n,
    };
  }

  function value(rest, childIndent, lineNumber) {
    if (rest === "[]") return [];
    if (rest === "{}") return {};
    if (rest !== "") return parseScalar(rest);
    if (pos < lines.length && lines[pos].indent > childIndent - 2) return parseBlock(lines[pos].indent);
    return {};
  }

  function mappingEntries(indent, target) {
    while (pos < lines.length && lines[pos].indent === indent && !lines[pos].content.startsWith("- ")) {
      const line = lines[pos++];
      const { name, rest, n } = entry(line);
      if (lines[pos] && lines[pos].indent <= indent && rest === "") {
        target[name] = {};
        continue;
      }
      target[name] = value(rest, indent + 2, n);
    }
    return target;
  }

  function parseBlock(indent) {
    if (lines[pos]?.content.startsWith("- ")) {
      const arr = [];
      while (pos < lines.length && lines[pos].indent === indent && lines[pos].content.startsWith("- ")) {
        const line = lines[pos++];
        const body = line.content.slice(2).trim();
        const colon = colonIndex(body);
        const isKey = colon > 0 && (body.length === colon + 1 || body[colon + 1] === " ") && body !== "[]" && body !== "{}";
        if (!isKey) { arr.push(body === "[]" ? [] : body === "{}" ? {} : parseScalar(body)); continue; }
        const obj = {};
        const first = entry({ content: body, n: line.n });
        obj[first.name] = value(first.rest, indent + 2, line.n);
        if (pos < lines.length && lines[pos].indent === indent + 2) mappingEntries(indent + 2, obj);
        arr.push(obj);
      }
      return arr;
    }
    return mappingEntries(indent, {});
  }

  if (!lines.length) return {};
  const result = parseBlock(lines[0].indent);
  if (pos !== lines.length) throw new Error(`line ${lines[pos].n}: could not parse remaining content`);
  return result;
}
