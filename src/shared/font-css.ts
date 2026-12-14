const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
]);

function splitFontFamilies(value: string): string[] {
  const families: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (const character of value) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }
    if (character === "\\") {
      current += character;
      escaped = true;
      continue;
    }
    if (quote) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      current += character;
      continue;
    }
    if (character === ",") {
      families.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }

  if (current.trim()) families.push(current.trim());
  return families;
}

function cssFamilyToken(value: string): string {
  const trimmed = value.trim().replace(/[\r\n\f]/g, " ");
  if (!trimmed) return "";
  const quote = trimmed[0] === "'" || trimmed[0] === '"' ? trimmed[0] : null;
  const unquoted = quote && trimmed.endsWith(quote) ? trimmed.slice(1, -1) : trimmed;
  const safe = unquoted.replace(/\\/g, "\\\\").replace(/"/g, '\\"').trim();
  if (!safe) return "";
  if (!quote && (GENERIC_FAMILIES.has(safe.toLowerCase()) || /^[-_a-zA-Z][-_a-zA-Z0-9]*$/.test(safe))) {
    return safe;
  }
  return `"${safe}"`;
}

export function normalizeCssFontFamilyStack(value: string | null | undefined): string {
  if (!value) return "sans-serif";
  const tokens = splitFontFamilies(value).map(cssFamilyToken).filter(Boolean);
  return tokens.length ? tokens.join(", ") : "sans-serif";
}

export function primaryCssFontFamily(value: string | null | undefined): string {
  if (!value) return "sans-serif";
  return cssFamilyToken(splitFontFamilies(value)[0] ?? "") || "sans-serif";
}

export function cssFontFamilyWithFallback(primary: string, fallback: string): string {
  const tokens = [...splitFontFamilies(primary), ...splitFontFamilies(fallback)]
    .map(cssFamilyToken)
    .filter(Boolean);
  const unique = new Map(tokens.map((token) => [token.toLowerCase(), token]));
  return [...unique.values()].join(", ") || "sans-serif";
}
