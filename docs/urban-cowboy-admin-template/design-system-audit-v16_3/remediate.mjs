import { buttonEdits } from './button-registry.mjs';

const DEFAULT_RADIUS_ALIASES = {
  '--admin-field-radius': '--ap-input-radius',
  '--field-radius': '--ap-input-radius',
  '--button-radius': '--ap-button-radius',
  '--admin-card-radius': '--ap-card-radius'
};

// Recursively walks CSS rule blocks (including rules nested inside @media / @supports / @layer / @container)
// and yields { selector, body, bodyStart } with exact byte offsets into `css`.
export function extractCssRules(css, baseOffset = 0) {
  const rules = [];
  let i = 0;
  const n = css.length;
  while (i < n) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const header = css.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < n && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    if (depth !== 0) break;
    const inner = css.slice(open + 1, j - 1);
    const innerOffset = baseOffset + open + 1;
    if (header.startsWith('@')) {
      if (/^@(?:media|supports|layer|container)\b/i.test(header)) {
        rules.push(...extractCssRules(inner, innerOffset));
      }
    } else if (header) {
      rules.push({ selector: header, body: inner, bodyStart: innerOffset });
    }
    i = j;
  }
  return rules;
}

// Classifies a comma-separated CSS selector list into component targets for safe token substitution.
export function classifySelector(selector) {
  const parts = selector.split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return {};

  const isFieldLabel = s => /\.(?:admin|user)-field-label\b/.test(s);
  const isColorInput = s => /input\s*\[\s*type\s*=\s*["']?color["']?\s*\]/i.test(s);
  const isNonTextControl = s => /input\s*\[\s*type\s*=\s*["']?(?:checkbox|radio|color|range|file)["']?\s*\]/i.test(s);

  const isFieldContainer = s =>
    !isFieldLabel(s) &&
    /\.admin-field(?:\s*:\s*not\([^)]*\))*\s*$/.test(s);

  const isFieldsGroup = s =>
    !isFieldLabel(s) &&
    /(?:\.admin-fields|\.user-field-row)(?:\.[\w-]+|\s*:\s*not\([^)]*\))*\s*$/.test(s);

  const isCard = s =>
    !s.includes('.admin-card-header') &&
    /\.admin-card(?:\.[\w-]+|\s*:\s*not\([^)]*\))*\s*$/.test(s);

  const isButton = s => /(?:^|[\s>+~])(?:button)?\.button(?:\.[\w-]+|\s*:[\w-]+)*\s*$/.test(s);
  const isSharedButtonList =
    parts.some(s => /^\.button\b/.test(s)) &&
    parts.every(s => /^\.(?:button|nav-btn|tile-mini|available|catalog-item|lock-badge|tab|context-link|close)\b/.test(s));

  const isPrimaryButton = parts.every(s => /\.button\.primary\b/.test(s));

  const isFieldControl = s =>
    !isColorInput(s) &&
    /\.admin-field\b/.test(s) &&
    /(?:\binput\b|\bselect\b|\btextarea\b|:is\([^)]*(?:input|select|textarea)[^)]*\))(?:\s*:\s*not\([^)]*\))*\s*$/.test(s);

  const isSingleLineFieldControl = s =>
    isFieldControl(s) && !isNonTextControl(s) && !/\btextarea\b/.test(s);

  const isTextareaOnlyControl = s =>
    /\.admin-field\b/.test(s) && /\btextarea\b(?:\[[^\]]*\])?\s*$/.test(s);

  return {
    field: parts.every(isFieldContainer),
    fields: parts.every(isFieldsGroup),
    card: parts.every(isCard),
    button: parts.every(isButton) || isSharedButtonList,
    primaryButton: isPrimaryButton,
    fieldControl: parts.every(isFieldControl),
    singleLineInput: parts.every(isSingleLineFieldControl),
    textareaOnly: parts.every(isTextareaOnlyControl)
  };
}

export function plan(source, file, config = {}) {
  const radiusAliases = config.radiusAliases || DEFAULT_RADIUS_ALIASES;
  const radiusFallback = config.radiusFallback || '--ap-component-radius';
  const paddingCfg = config.padding || {};
  const borderCfg = config.borders || {};

  const edits = [];
  const seenOffsets = new Set();
  const add = (offset, before, after, rule) => {
    if (before === after || seenOffsets.has(offset)) return;
    seenOffsets.add(offset);
    const prefix = source.slice(0, offset);
    edits.push({
      file,
      rule,
      offset,
      line: prefix.split('\n').length,
      column: offset - prefix.lastIndexOf('\n'),
      before,
      after
    });
  };

  // Mask HTML comments while preserving newlines so offsets stay exact.
  // Inspect ALL <style>...</style> blocks (including CSS embedded inside <script> template strings,
  // skipping only individual rules/declarations that contain '${' JS interpolations).
  const mask = m => m.replace(/[^\n]/g, ' ');
  const noComments = source.replace(/<!--[\s\S]*?-->/g, mask);

  const styleBlocks = [...noComments.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)];
  const allCssText = styleBlocks.map(b => b[1]).join('\n');
  const has = token => Boolean(token && new RegExp('(?:^|[;{\s])' + token + '\s*:').test(allCssText));
  const pickToken = (...candidates) => candidates.find(t => t && has(t)) || null;

  for (const block of styleBlocks) {
    const base = block.index + block[0].indexOf('>') + 1;
    const css = block[1].replace(/\/\*[\s\S]*?\*\//g, mask);

    for (const r of extractCssRules(css, base)) {
      const { selector, body, bodyStart } = r;
      if (selector.includes('${')) continue;
      const target = classifySelector(selector);

      for (const d of body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)) {
        const prop = d[1].toLowerCase();
        const v = d[2];
        if (prop.startsWith('--') || v.includes('${')) continue;
        const pos = bodyStart + d.index + d[0].lastIndexOf(v);

        // DS-009: Replace ALL legacy radius token references anywhere in the declaration value
        // (including nested fallbacks like `var(--admin-field-radius, var(--field-radius, 10px))`
        // and corner properties like `border-top-left-radius`).
        if (/^border(?:-(?:top|bottom)-(?:left|right))?-radius$/.test(prop) || v.includes('var(--')) {
          for (const m of v.matchAll(/var\(\s*(--[\w-]+)\b/g)) {
            const legacy = m[1];
            const mapped = radiusAliases[legacy];
            if (!mapped) continue;
            const resolved = pickToken(mapped, radiusFallback) || mapped;
            const afterVar = v.slice(m.index + m[0].length);
            const hasInlineFallback = /^\s*,/.test(afterVar);
            const nameOffset = pos + m.index + m[0].indexOf(legacy);
            if (has(resolved) || hasInlineFallback) {
              add(nameOffset, legacy, resolved, 'DS-009');
            } else {
              // Unreferenced token without an inline fallback: inject 10px fallback so rendering cannot break
              add(nameOffset, legacy, `${resolved}, 10px`, 'DS-009');
            }
          }
        }

        // Match single pixel literal (e.g. "24px" or "24px !important")
        const literal = v.match(/^(\d+px)(?=\s*(?:!important)?\s*$)/);
        if (literal) {
          const px = literal[1];

          // DS-003: Hardcoded form gaps on .admin-field, .admin-fields, and .user-field-row
          if (target.field && ['gap', 'row-gap'].includes(prop)) {
            const tok = pickToken('--ap-form-label-gap') || '--ap-form-label-gap';
            const expr = has(tok) && px === '8px' ? `var(${tok})` : `var(${tok}, ${px})`;
            add(pos, px, expr, 'DS-003');
            continue;
          }
          if (target.fields && ['gap', 'row-gap', 'column-gap'].includes(prop)) {
            const rowTok = pickToken('--ap-form-row-gap') || '--ap-form-row-gap';
            const colTok = pickToken('--ap-form-column-gap') || '--ap-form-column-gap';
            if (prop === 'gap' && /display\s*:\s*grid\b/.test(body)) {
              const rExpr = has(rowTok) && px === '24px' ? `var(${rowTok})` : `var(${rowTok}, ${px})`;
              const cExpr = has(colTok) && px === '24px' ? `var(${colTok})` : `var(${colTok}, ${px})`;
              add(pos, px, `${rExpr} ${cExpr}`, 'DS-003');
            } else {
              const tok = prop === 'column-gap' ? colTok : rowTok;
              const expr = has(tok) && px === '24px' ? `var(${tok})` : `var(${tok}, ${px})`;
              add(pos, px, expr, 'DS-003');
            }
            continue;
          }

          // DS-007: Hardcoded form & card padding
          // Preserves intentional per-context fallback when canonical token either isn't defined yet
          // or defines a larger outer card default (e.g. 36px) while compact sub-cards use 12px-24px.
          if (prop === 'padding') {
            if (target.card) {
              const num = parseInt(px, 10);
              const tok =
                num <= 14
                  ? pickToken(paddingCfg.cardCompact || '--ap-card-padding-compact') || '--ap-card-padding-compact'
                  : num === 36
                    ? pickToken(paddingCfg.card || '--ap-card-padding') || '--ap-card-padding'
                    : pickToken('--ap-card-padding-md') || '--ap-card-padding';
              const expr = has(tok) && (num === 36 || tok !== '--ap-card-padding') ? `var(${tok})` : `var(${tok}, ${px})`;
              add(pos, px, expr, 'DS-007');
              continue;
            }
            if (target.textareaOnly) {
              const tok = pickToken(paddingCfg.textarea || '--ap-textarea-padding') || '--ap-textarea-padding';
              const expr = has(tok) ? `var(${tok})` : `var(${tok}, ${px})`;
              add(pos, px, expr, 'DS-007');
              continue;
            }
            if (target.fieldControl) {
              const tok = pickToken(paddingCfg.input || '--ap-input-padding') || '--ap-input-padding';
              const expr = has(tok) ? `var(${tok})` : `var(${tok}, ${px})`;
              add(pos, px, expr, 'DS-007');
              continue;
            }
          }

          // DS-004: Hardcoded single-line control height inside .admin-field
          if (target.singleLineInput && ['min-height', 'height'].includes(prop)) {
            const tok = pickToken('--ap-control-height') || '--ap-control-height';
            const expr = has(tok) ? `var(${tok})` : `var(${tok}, ${px})`;
            add(pos, px, expr, 'DS-004');
            continue;
          }
        }

        // DS-008: Literal component border widths on .button, .admin-field controls, and .admin-card
        // Supports solid & dashed borders (e.g., `1px solid ...`, `1px dashed #b5b5b5`, `2px solid ...` on .button.primary).
        // Intentionally skips `dotted` borders so DS-014 blueprint guide borders remain untouched for review.
        const borderMatch = v.match(/^(\d+px)(?=\s+(?:solid|dashed)\b|\s*(?:!important)?\s*$)/);
        if (borderMatch && ['border', 'border-width'].includes(prop)) {
          const px = borderMatch[1];
          let tok = null;
          if (target.primaryButton && px === '2px') {
            tok = pickToken(borderCfg.buttonPrimary || '--ap-button-primary-border-width') || '--ap-button-primary-border-width';
          } else if (target.button && !target.primaryButton && px === '1px') {
            tok = pickToken(borderCfg.button || '--ap-button-border-width', borderCfg.fallback || '--ap-border-width') || '--ap-button-border-width';
          } else if (target.fieldControl && px === '1px') {
            tok = pickToken(borderCfg.input || '--ap-input-border-width', borderCfg.fallback || '--ap-border-width') || '--ap-input-border-width';
          } else if (target.card && px === '1px') {
            tok = pickToken(borderCfg.card || '--ap-card-border-width', borderCfg.fallback || '--ap-border-width') || '--ap-card-border-width';
          }
          if (tok) {
            const expr = has(tok) ? `var(${tok})` : `var(${tok}, ${px})`;
            add(pos, px, expr, 'DS-008');
          }
        }
      }
    }
  }

  for (const e of buttonEdits(source)) add(e.offset, e.before, e.after, e.rule);
  return edits.sort((a, b) => a.offset - b.offset);
}

export function apply(source, edits) {
  let end = source.length;
  for (const e of [...edits].reverse()) {
    if (e.offset + e.before.length > end || source.slice(e.offset, e.offset + e.before.length) !== e.before) {
      throw Error(`Overlapping or stale edit at offset ${e.offset}: expected "${e.before}"`);
    }
    source = source.slice(0, e.offset) + e.after + source.slice(e.offset + e.before.length);
    end = e.offset;
  }
  return source;
}
