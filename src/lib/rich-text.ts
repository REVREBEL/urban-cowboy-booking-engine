/**
 * COW-160 — minimal allowlist sanitizer for curated Instagram captions.
 *
 * Editorial rich text only needs a handful of inline/block tags. Instead of
 * trusting arbitrary HTML (a stored XSS vector on the guest feed), we rebuild
 * the markup from an allowlist: every tag is re-emitted with only its permitted
 * attributes, text is escaped, and active content (script/style/iframe/svg,
 * event handlers, javascript: URLs) is dropped entirely. Applied on write and
 * again when the guest feed is assembled, so legacy rows cannot bypass it.
 */

const ALLOWED_TAGS = new Set([
  "p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "a", "span",
]);
const VOID_TAGS = new Set(["br"]);
const ALLOWED_ATTRIBUTES: Record<string, ReadonlySet<string>> = {
  a: new Set(["href", "target", "rel"]),
};
const DANGEROUS_BLOCK = /<(script|style|iframe|object|embed|svg|math|template|textarea|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const ENTITY = /^&(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});$/;

function escapeText(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char === "&") {
      const rest = value.slice(i);
      const entity = rest.match(/^&(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});/);
      if (entity) {
        out += entity[0];
        i += entity[0].length - 1;
      } else {
        out += "&amp;";
      }
    } else if (char === "<") {
      out += "&lt;";
    } else if (char === ">") {
      out += "&gt;";
    } else {
      out += char;
    }
  }
  return out;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function safeHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? trimmed : null;
  } catch {
    return null;
  }
}

/** Sanitize an editorial caption fragment. Returns `null` for empty input. */
export function sanitizeRichText(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  let source = input.replace(/<!--[\s\S]*?-->/g, "");
  // A second pass handles nested/malformed dangerous blocks conservatively.
  source = source.replace(DANGEROUS_BLOCK, "");
  source = source.replace(DANGEROUS_BLOCK, "");

  let output = "";
  let cursor = 0;
  while (cursor < source.length) {
    const open = source.indexOf("<", cursor);
    if (open === -1) {
      output += escapeText(source.slice(cursor));
      break;
    }
    if (open > cursor) output += escapeText(source.slice(cursor, open));

    const close = source.indexOf(">", open);
    if (close === -1) {
      output += "&lt;" + escapeText(source.slice(open + 1));
      break;
    }
    const rawTag = source.slice(open + 1, close);
    cursor = close + 1;

    const match = rawTag.match(/^\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)\b([\s\S]*?)\s*\/?$/);
    if (!match) {
      // Not a tag we understand — drop it but keep any following text.
      continue;
    }
    const [, closing, rawName, rawAttrs] = match;
    const name = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) continue;
    if (closing) {
      if (!VOID_TAGS.has(name)) output += `</${name}>`;
      continue;
    }
    if (VOID_TAGS.has(name)) {
      output += `<${name} />`;
      continue;
    }

    const allowed = ALLOWED_ATTRIBUTES[name] ?? new Set<string>();
    const attributes: string[] = [];
    const attrPattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrPattern.exec(rawAttrs)) !== null) {
      const attrName = attrMatch[1].toLowerCase();
      if (!allowed.has(attrName)) continue;
      const attrValue = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      if (attrName === "href") {
        const href = safeHref(attrValue);
        if (!href) continue;
        attributes.push(`href="${escapeAttribute(href)}"`, 'rel="noopener noreferrer"');
        continue;
      }
      if (attrName === "rel") continue; // always set to a safe value with href
      if (attrName === "target") {
        if (attrValue === "_blank") attributes.push('target="_blank"');
        continue;
      }
      attributes.push(`${attrName}="${escapeAttribute(attrValue)}"`);
    }
    output += `<${name}${attributes.length ? " " + attributes.join(" ") : ""}>`;
  }

  return output.trim() || null;
}

/** Plain-text projection used for search and guest fallbacks. */
export function richTextToPlainText(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  const sanitized = sanitizeRichText(input) ?? "";
  return sanitized
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim() || null;
}

/** Kept for callers that want an explicit no-op guard; `ENTITY` documents the
 * entity grammar shared with `escapeText`. */
export function isHtmlEntity(value: string): boolean {
  return ENTITY.test(value);
}
