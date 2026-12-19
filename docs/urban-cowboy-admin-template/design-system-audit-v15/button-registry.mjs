export const variants = ['primary', 'secondary', 'destructive', 'outline', 'ghost', 'link'];

export const exact = {
  'data-c-add': 'outline',
  'data-lib-success': 'outline',
  'data-lib-error': 'outline',
  'data-b-new': 'primary',
  'data-b-rooms': 'outline',
  'data-b-remove': 'destructive',
  'data-e-open': 'outline',
  'data-r-go': 'outline',
  'data-r-policy-workspace': 'outline',
  'data-word-group': 'outline',
  'data-copy-inherit': 'outline',
  'data-theme-apply': 'primary',
  'data-theme-return': 'ghost',
  'data-ig-archive': 'destructive',
  'data-edit-pin': 'outline',
  'data-remove-pin': 'destructive',
  'data-r-premove': 'destructive',
  'data-r-add-region': 'outline',
  'data-r-region-remove': 'destructive',
  'data-b-image-remove': 'destructive',
  'data-r-remove-image': 'destructive',
  'data-avatar-remove': 'destructive',
  'data-cancel': 'outline'
};

export const actions = Object.freeze({
  'cancel': 'outline',
  'save draft': 'outline',
  'publish changes': 'primary',
  'preview': 'outline',
  'close': 'ghost',
  'discard edits': 'outline',
  'delete': 'destructive',
  'remove image': 'destructive',
  'edit': 'outline',
  'publish': 'primary',
  'book now': 'primary',
  'save changes': 'primary',
  'confirm': 'primary',
  'dismiss': 'ghost'
});

export const specializedAttributes = [
  'data-word-view',
  'data-c-view',
  'data-ig-view',
  'data-icon-view',
  'data-audit-view',
  'data-engine-tab',
  'data-copy-tab',
  'data-user-status',
  'data-r-pmove',
  'data-e-everyday',
  'data-match-table'
];

export const specializedClasses = [
  'stepper-btn',
  'admin-tab',
  'tab',
  'theme-select-option',
  'theme-select-trigger',
  'lib-tab',
  'collection-card',
  'catalog-item',
  'tile',
  'tile-mini',
  'admin-image',
  'available',
  'lock-badge',
  'context-link'
];

export const specializedIds = ['sidebarToggle'];

const hasAttr = (tag, name) => new RegExp('\\s' + name + '(?=\\s|=|>)').test(tag);

// Strip JS template interpolations (${...}) before splitting class tokens so patterns
// like class="lib-tab${i===0?' active':''}" cleanly expose static base classes ('lib-tab').
export function extractStaticClasses(rawClassValue) {
  if (!rawClassValue) return [];
  const stripped = rawClassValue.replace(/\$\{[^}]*\}/g, ' ');
  return stripped.split(/\s+/).filter(Boolean);
}

export function variant(tag) {
  if (/data-home-booking/.test(tag)) return 'outline';
  if (/id=["']mockSignIn["']/.test(tag)) return 'primary';
  if (/data-home-nav=|data-nav=/.test(tag)) return 'link';
  for (const m of tag.matchAll(/\bdata-[\w-]+/g)) {
    if (Object.hasOwn(exact, m[0])) return exact[m[0]];
  }
  return null;
}

export function buttonContext(source, offset, tag) {
  const tail = source.slice(offset + tag.length, offset + tag.length + 4000);
  const end = tail.indexOf('</button>');
  const body = end >= 0 && !/<button\b/.test(tail.slice(0, end)) ? tail.slice(0, end) : '';
  const hasTemplateExpr = body.includes('${');
  const label = hasTemplateExpr ? '' : body.replace(/<[^>]*>/g, '').trim();
  const accessible = tag.match(/aria-label=["']([^"']+)["']/)?.[1] || '';
  const before = source.slice(Math.max(0, offset - 30000), offset);
  const fn = [...before.matchAll(/\bfunction\s+([\w$]+)\s*\(/g)].at(-1)?.[1] || '';
  const record = [...before.matchAll(/data-record=["']([^"']+)["']/g)].at(-1)?.[1] || '';
  const heading = [...before.matchAll(/<h[1-4]\b[^>]*>([^<]{1,120})<\/h[1-4]>/g)].at(-1)?.[1] || '';
  return {
    label: label || accessible,
    hasTemplateExpr,
    markup: end >= 0 && body ? tag + body + '</button>' : tag,
    context: [
      fn ? 'Function: ' + fn : '',
      record ? 'Nearby record: ' + record : '',
      heading ? 'Nearby heading: ' + heading : ''
    ].filter(Boolean).join(' · ')
  };
}

// Shared scanner: audit does not depend on whether a correction exists.
export function scanButtons(source, registryOverrides = {}) {
  const specAttrs = registryOverrides.specializedButtonAttributes || specializedAttributes;
  const specClasses = registryOverrides.specializedButtonClasses || specializedClasses;
  const specIds = registryOverrides.specializedButtonIds || specializedIds;

  const result = [];
  const visibleSource = source.replace(/<!--[^]*?-->/g, m => m.replace(/[^\n]/g, " "));
  for (const m of visibleSource.matchAll(/<button\b(?:"[^"]*"|'[^']*'|[^'">])*?>/gi)) {
    const tag = m[0];
    const c = tag.match(/\sclass\s*=\s*(["'])(.*?)\1/s);
    const rawCls = c ? c[2] : '';
    const cls = c ? rawCls.split(/\s+/).filter(Boolean) : [];
    const staticCls = extractStaticClasses(rawCls);
    const ctx = buttonContext(source, m.index, tag);

    const valid = staticCls.includes('button') && staticCls.filter(x => variants.includes(x)).length === 1;

    const idMatch = tag.match(/\sid=["']([^"']+)["']/);
    const specialized =
      specAttrs.some(a => hasAttr(tag, a)) ||
      (idMatch && specIds.includes(idMatch[1])) ||
      staticCls.some(x => specClasses.includes(x));

    const label = ctx.label.replace(/\s+/g, ' ').trim().toLowerCase();
    let v = variant(tag) || (Object.hasOwn(actions, label) ? actions[label] : null);
    if (/\sid=["']homeSignout["']/.test(tag)) v = 'link';

    const hasDynamicClass = Boolean(c && /\$\{|\+/.test(rawCls));
    const safe =
      !c ||
      (!hasDynamicClass &&
        cls.every(x =>
          ['button', 'btn', 'small', 'medium', 'large', 'icon', 'home-link', 'nav-btn', 'nav-child', ...variants].includes(x)
        ));

    // Classify status: dynamic template buttons without an explicit data-* contract require manual review;
    // static native action buttons using legacy classes (.dark, .close) or no variant are definite violations.
    const status = !hasDynamicClass && !ctx.hasTemplateExpr ? 'violation' : 'review';

    result.push({ offset: m.index, tag, c, cls, staticCls, ctx, valid, specialized, v, safe, status });
  }
  return result;
}

export function buttonEdits(source, registryOverrides = {}) {
  const edits = [];
  for (const b of scanButtons(source, registryOverrides)) {
    if (b.valid || b.specialized || !b.v || !b.safe) continue;
    const cls = b.cls.filter(x => x && x !== 'btn' && x !== 'button' && !variants.includes(x));
    cls.unshift('button', b.v);
    const after = b.c
      ? b.tag.replace(b.c[0], ` class=${b.c[1]}${cls.join(' ')}${b.c[1]}`)
      : b.tag.replace(/^<button\b/i, `<button class="${cls.join(' ')}"`);
    if (after !== b.tag) edits.push({ offset: b.offset, before: b.tag, after, rule: 'DS-005' });
  }
  return edits;
}
