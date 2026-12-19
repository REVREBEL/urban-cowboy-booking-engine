/**
 * Pure JavaScript SVG validator for CLI import and review scripts.
 * Matches the safe static SVG dialect used by the booking engine icon registry.
 */
export function validateSvg(svg) {
  if (typeof svg !== "string" || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(svg)) return null;
  let source = svg.replace(/^\uFEFF/, "").trim();

  // XML declaration is permitted only at the document start.
  source = source.replace(/^<\?xml\s+version\s*=\s*["']1\.[0-9]["'](?:\s+encoding\s*=\s*["'][A-Za-z][A-Za-z0-9._-]*["'])?(?:\s+standalone\s*=\s*["'](?:yes|no)["'])?\s*\?>\s*/i, "");

  // Permit an external PUBLIC or SYSTEM SVG DTD declaration, but never an internal subset ([...]).
  source = source.replace(/^<!DOCTYPE\s+svg\s+(?:PUBLIC\s+["'][^"']+["']\s+["'][^"']+["']|SYSTEM\s+["'][^"']+["'])\s*>\s*/i, "");
  source = source.trim();
  if (!source.startsWith("<svg") || !source.endsWith("</svg>")) return null;
  if (/<!|<\?|&(?:#|[a-z])/i.test(source)) return null;

  const allowedTags = new Set(["svg", "g", "path", "circle", "rect", "ellipse", "line", "polyline", "polygon", "title", "desc", "defs", "clippath", "mask", "lineargradient", "radialgradient", "stop"]);
  const allowedAttrs = new Set(["xmlns", "viewBox", "width", "height", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "fill-rule", "clip-rule", "fill-opacity", "stroke-opacity", "opacity", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points", "transform", "id", "clip-path", "mask", "gradientUnits", "gradientTransform", "offset", "stop-color", "stop-opacity", "preserveAspectRatio", "role", "aria-hidden", "focusable", "version"]);
  const tags = [...source.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)([^<>]*?)\s*\/?>/g)];
  if (!tags.length || tags[0][1].toLowerCase() !== "svg") return null;
  if ((source.match(/</g) ?? []).length !== tags.length) return null;

  const stack = [];
  for (const match of tags) {
    const full = match[0];
    const tag = match[1].toLowerCase();
    if (!allowedTags.has(tag)) return null;
    const closing = full.startsWith("</");
    const selfClosing = full.endsWith("/>");
    if (closing) {
      if (match[2].trim() || stack.pop() !== tag) return null;
      continue;
    }
    let attributes = match[2].trim();
    while (attributes) {
      const attr = attributes.match(/^([A-Za-z][A-Za-z0-9-]*)\s*=\s*("[^"]*"|'[^']*')\s*/);
      if (!attr || !allowedAttrs.has(attr[1])) return null;
      const value = attr[2].slice(1, -1);
      if (attr[1] === "xmlns") {
        if (value !== "http://www.w3.org/2000/svg") return null;
      } else if (/url\s*\(|javascript:|data:|https?:|[<>&]/i.test(value)) return null;
      attributes = attributes.slice(attr[0].length);
    }
    if (!selfClosing) stack.push(tag);
  }
  if (stack.length) return null;
  const root = tags[0][0];
  const vb = root.match(/\bviewBox\s*=\s*["']([^"']+)["']/);
  const coordinates = vb?.[1].trim().split(/[\s,]+/).map(Number);
  if (!coordinates || coordinates.length !== 4 || !coordinates.every(Number.isFinite) || coordinates[2] <= 0 || coordinates[3] <= 0) return null;

  const optimizedRoot = root.replace(/\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, "");
  const sanitized = (optimizedRoot + source.slice(root.length))
    .replace(/\s+d\s*=\s*(["'])([^"']*)\1/g, (_match, quote, path) => {
      const compact = path.trim().replace(/\s+/g, " ").replace(/\s*,\s*/g, ",");
      return ` d=${quote}${compact}${quote}`;
    })
    .replace(/>\s+</g, "><").trim();
  return { viewBox: vb[1], sanitized, normalized: sanitized };
}
