import { migrateButtons } from './button-migration.mjs';
import { buttonContext, extractStaticClasses, scanButtons } from './button-registry.mjs';
import { plan, apply } from './remediate.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(root, 'design-system.rules.json'), 'utf8'));
const rules = config.rules;
const registry = config.registry || {};
const approvedComponents = new Set(registry.components || []);
const guideBorderHints = registry.guideBorderHints || ['data-border-intent="guide"', '.photo', '.guide'];

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const strictAll = args.includes('--strict-all');
const fix = args.includes('--fix');
const dry = args.includes('--dry-run');
const allowed = ['--strict', '--strict-all', '--fix', '--dry-run', '--audit'];
const files = args.filter(x => !x.startsWith('--'));

if (!files.length || args.some(x => x.startsWith('--') && !allowed.includes(x))) {
  console.error('Usage: node audit-design-system.mjs FILE [--audit|--fix|--dry-run] [--strict|--strict-all]');
  process.exit(2);
}
if (fix && dry) throw Error('Choose --fix or --dry-run');

const changes = [];
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const migrated = migrateButtons(source);
  const edits = plan(migrated, file, config.remediation);
  if (migrated !== source) {
    changes.push({
      file,
      rule: 'DS-005',
      before: 'Legacy or incomplete button component contract',
      after: 'Canonical button CSS and home/login variants'
    });
  }
  changes.push(...edits);
  if (fix && !dry && (edits.length || migrated !== source)) {
    const updated = apply(migrated, edits);
    fs.copyFileSync(file, file + '.bak.' + Date.now(), fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(file + '.tmp', updated, { flag: 'wx' });
    fs.renameSync(file + '.tmp', file);
  }
}

fs.writeFileSync(
  path.join(root, 'design-system-changes.json'),
  JSON.stringify({ mode: dry ? 'dry-run' : fix ? 'fix' : 'audit', changes }, null, 2)
);
console.log(`${changes.length} ${dry ? 'proposed' : fix ? 'applied' : 'planned'} corrections`);

function nearbyCssSelector(line, matchIndex) {
  const prefix = line.slice(0, matchIndex);
  const openBrace = prefix.lastIndexOf('{');
  if (openBrace < 0) return '';
  const prevClose = prefix.lastIndexOf('}', openBrace);
  return prefix.slice(prevClose + 1, openBrace).trim();
}

const findings = [];
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const lines = source.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of rules) {
      if (rule.id === 'DS-005') continue;
      for (const m of line.matchAll(new RegExp(rule.pattern, 'g'))) {
        const openTag = m[0].split('</button>')[0].match(/^<button[^>]*>/)?.[0] || m[0];
        const ctx = rule.id === 'DS-011' ? buttonContext(source, offset + m.index, openTag) : {};
        const selectorHint = rule.id === 'DS-014' ? nearbyCssSelector(line, m.index) : '';
        findings.push({
          rule: rule.id,
          file: path.basename(file),
          line: i + 1,
          column: m.index + 1,
          actual: m[0].slice(0, 240),
          _tail: line.slice(m.index + m[0].length, m.index + m[0].length + 24),
          ...(selectorHint ? { context: `Selector: ${selectorHint}` } : {}),
          ...ctx,
          expected: rule.expected,
          status: rule.severity || 'review'
        });
      }
    }
    offset += line.length + 1;
  }
}

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  for (const b of scanButtons(source, registry)) {
    if (b.valid || b.specialized) continue;
    const prefix = source.slice(0, b.offset);
    findings.push({
      rule: 'DS-005',
      file: path.basename(file),
      line: prefix.split('\n').length,
      column: b.offset - prefix.lastIndexOf('\n'),
      actual: b.tag,
      ...b.ctx,
      expected:
        b.v && b.safe
          ? 'Explicit correction: button ' + b.v
          : b.v
            ? `Suggested variant: button ${b.v} (verify legacy class override)`
            : 'Missing or unverified shared variant; manual review',
      status: b.status || 'violation'
    });
  }
}

const exceptions = [];
for (let i = findings.length - 1; i >= 0; i--) {
  const f = findings[i];
  let reason;

  // DS-003: Exclude internal label icon-alignment micro-gaps (e.g. .admin-field-label { gap: 6px })
  // which were unintentionally caught by the .admin-field prefix regex.
  if (
    f.rule === 'DS-003' &&
    /\.(?:admin|user)-field-label\b/.test(f.actual) &&
    /\bgap\s*:\s*[468]px\b/.test(f.actual)
  ) {
    reason = 'Approved inline label/icon micro-gap; not a form row or field-stack gap';
  }

  // DS-007: Exclude internal sub-elements like .admin-card-header (caught by .admin-card prefix)
  // and native color-swatch inputs (input[type=color]) which require compact swatch padding.
  if (
    f.rule === 'DS-007' &&
    (/\.admin-card-[\w-]+/.test(f.actual) || /input\s*\[\s*type\s*=\s*["']?color["']?\s*\]/i.test(f.actual))
  ) {
    reason = 'Sub-element or specialized color-swatch control; not outer card or text-input padding';
  }

  // DS-008: Exclude dotted blueprint guide borders (tracked under DS-014 review)
  if (f.rule === 'DS-008' && /^\s*dotted\b/i.test(f._tail || '')) {
    reason = 'Dotted blueprint guide border; tracked separately under DS-014';
  }

  // DS-004: Exclude non-single-line or specialized dimension controls
  if (
    f.rule === 'DS-004' &&
    (/textarea/.test(f.actual) ||
      /input\[type=color\]/.test(f.actual) ||
      /select-menu/.test(f.actual) ||
      /::after/.test(f.actual) ||
      /opacity:0/.test(f.actual) ||
      /width:16px;height:16px/.test(f.actual))
  ) {
    reason = 'Specialized dimensions; not standard single-line control';
  }

  // DS-011: Exclude list Edit/View actions that already implement a valid outline or secondary button variant
  if (f.rule === 'DS-011') {
    const c = f.actual.match(/\sclass\s*=\s*(["'])(.*?)\1/s);
    const cls = extractStaticClasses(c ? c[2] : '');
    if (cls.includes('button') && (cls.includes('outline') || cls.includes('secondary'))) {
      reason = 'Already uses approved shared button variant (outline/secondary); verify list hover at runtime';
    }
  }

  // DS-012: Exclude data-component values verified against the Component Registry in design-system.rules.json
  if (f.rule === 'DS-012') {
    const comp = f.actual.match(/data-component=["']([^"']+)["']/)?.[1];
    if (comp && approvedComponents.has(comp)) {
      reason = `Verified in Component Registry (${comp})`;
    }
  }

  // DS-013: Route fallback string requires runtime browser traversal
  if (f.rule === 'DS-013') {
    reason = 'Fallback definition; route traversal required';
  }

  // DS-014: Exclude dotted borders explicitly scoped to blueprint guide selectors or attributes
  if (f.rule === 'DS-014') {
    const target = `${f.context || ''} ${f.actual}`;
    if (guideBorderHints.some(hint => target.includes(hint))) {
      reason = 'Explicit blueprint guide border intent';
    }
  }

  delete f._tail;
  if (reason) {
    exceptions.push({ ...f, status: 'excluded-from-static-review', reason });
    findings.splice(i, 1);
  }
}

let browserReport = null;
const browserReportPath = path.join(root, 'browser-report.json');
if (fs.existsSync(browserReportPath)) {
  try {
    browserReport = JSON.parse(fs.readFileSync(browserReportPath, 'utf8'));
  } catch {}
}
const browserSummary = browserReport?.summary || {};
const browserRoutes = browserReport?.routes || [];
const browserInconclusive = browserReport
  ? Boolean(browserSummary.inconclusive || (browserSummary.routesTraversed || 0) === 0 || (browserSummary.visibleRoutes || 0) === 0 || (browserSummary.failedOrIncompleteRoutes || 0) > 0)
  : true;

const browserFindings = (browserReport?.findings || []).map(bf => ({
  ...bf,
  location: bf.route ? `${bf.file || files.map(x => path.basename(x))[0]} (${bf.route})` : (bf.file || '')
}));
if (browserReport && browserInconclusive) {
  browserFindings.unshift({
    rule: 'TRAVERSAL',
    status: 'violation',
    file: files.map(x => path.basename(x))[0],
    location: 'browser-report.json',
    context: `Visible routes: ${browserSummary.visibleRoutes || 0}/${browserSummary.routesTraversed || 0} · Nested editors: ${browserSummary.nestedEditorsInspected || 0}`,
    actual: `Incomplete or unverified browser traversal (${browserSummary.failedOrIncompleteRoutes || 0} failed/incomplete route(s))`,
    expected: 'Every traversed route must be visible with verified headings and inspected DOM targets before reporting compliance'
  });
}
const browserViolations = browserFindings.filter(f => f.status === 'violation');

const violations = findings.filter(f => f.status === 'violation');
const reviews = findings.filter(f => f.status !== 'violation');

const report = {
  summary: {
    totalActiveFindings: findings.length,
    violations: violations.length,
    manualReviews: reviews.length,
    staticExclusions: exceptions.length,
    plannedCorrections: changes.length,
    renderedRoutesTraversed: browserSummary.routesTraversed || 0,
    renderedVisibleRoutes: browserSummary.visibleRoutes || 0,
    renderedVerifiedRoutes: browserSummary.verifiedRoutes || 0,
    renderedFailedOrIncompleteRoutes: browserSummary.failedOrIncompleteRoutes || 0,
    renderedNestedEditorsInspected: browserSummary.nestedEditorsInspected || 0,
    renderedInconclusive: browserInconclusive,
    renderedViolations: browserViolations.length,
    renderedFindingsTotal: browserFindings.length,
    renderedCoverageTotals: browserSummary.coverageTotals || {}
  },
  mode: 'static audit (violations + manual review)',
  files: files.map(x => path.basename(x)),
  rules: rules.length,
  violations,
  reviews,
  findings,
  exceptions,
  browserSummary,
  browserRoutes,
  browserFindings,
  limitations: [
    'Violations indicate missing tokens, legacy token aliases, unregistered components, or unclassified native buttons.',
    'Review candidates require human or browser verification for CSS cascade, blueprint guide borders, and route coverage.',
    'No runtime, route traversal or computed-style validation in static mode.'
  ]
};

fs.writeFileSync(path.join(root, 'design-system-report.json'), JSON.stringify(report, null, 2));

const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const headers = ['Status', 'Rule', 'Location', 'Source context (nearby)', 'Button label', 'Actual markup', 'Expected / reason'];

const badge = status => {
  if (status === 'violation') return '<span class="badge badge-violation">Violation</span>';
  if (status === 'excluded-from-static-review') return '<span class="badge badge-excluded">Excluded</span>';
  return '<span class="badge badge-review">Review</span>';
};

const table = (items, id) =>
  `<table id="${id}"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr><tr>${headers
    .map(h => `<th><input type="search" aria-label="Filter ${esc(h)}" placeholder="Filter…"></th>`)
    .join('')}</tr></thead><tbody>${items
    .map(
      f =>
        `<tr data-status="${esc(f.status)}"><td>${badge(f.status)}</td>${[
          f.rule,
          f.location || `${f.file}:${f.line}:${f.column}`,
          f.context || '',
          f.label || '',
          f.markup || f.actual,
          f.reason || f.expected
        ]
          .map(v => `<td>${esc(v)}</td>`)
          .join('')}</tr>`
    )
    .join('')}</tbody></table>`;

fs.writeFileSync(
  path.join(root, 'design-system-report.html'),
  `<!doctype html><meta charset="utf-8"><title>Design system audit V16</title>
<style>
  body{font:14px/1.45 system-ui,-apple-system,sans-serif;margin:24px;color:#171717}
  h1{margin:0 0 8px}
  h2{margin:32px 0 10px;font-size:18px}
  .summary{display:flex;gap:12px;flex-wrap:wrap;margin:14px 0}
  .pill{padding:6px 12px;border-radius:999px;font-weight:600;font-size:13px;border:1px solid #ddd;background:#fafafa}
  .pill-violation{background:#fef2f2;border-color:#fecaca;color:#991b1b}
  .pill-review{background:#fffbeb;border-color:#fde68a;color:#92400e}
  .pill-excluded{background:#f0fdf4;border-color:#bbf7d0;color:#166534}
  table{border-collapse:collapse;width:100%;table-layout:fixed;margin-bottom:24px}
  td,th{padding:9px 10px;border-bottom:1px solid #e5e5e5;text-align:left;overflow-wrap:anywhere;vertical-align:top}
  th{background:#f5f5f5;font-weight:600}
  th:first-child,td:first-child{width:96px}
  th:nth-child(2),td:nth-child(2){width:76px}
  input{width:100%;box-sizing:border-box;padding:5px 7px;border:1px solid #ccc;border-radius:6px;font:inherit}
  .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600}
  .badge-violation{background:#fee2e2;color:#991b1b}
  .badge-review{background:#fef3c7;color:#92400e}
  .badge-excluded{background:#dcfce7;color:#166534}
  button#clear{padding:6px 12px;border-radius:6px;border:1px solid #ccc;background:#fff;cursor:pointer;font:inherit}
  button#clear:hover{background:#f5f5f5}
  tr[hidden]{display:none}
</style>
<h1>Design system audit V16</h1>
<div class="summary">
  <span class="pill pill-violation">${violations.length} Violations</span>
  <span class="pill pill-review">${reviews.length} Manual review candidates</span>
  <span class="pill pill-excluded">${exceptions.length} Approved exclusions</span>
  <span class="pill pill-violation">${browserViolations.length} Rendered layout violations</span>
  <span class="pill">${browserSummary.visibleRoutes || 0}/${browserSummary.routesTraversed || 0} Visible routes</span>
  <span class="pill">${browserSummary.nestedEditorsInspected || 0} Nested editors</span>
  <span class="pill ${browserInconclusive ? 'pill-violation' : 'pill-excluded'}">${browserInconclusive ? 'Traversal inconclusive' : 'Traversal verified'}</span>
  <span class="pill">${rules.length} Rules</span>
</div>
<p>${report.limitations.map(esc).join(' ')} Source context is a nearby static hint, not a verified navigation path.</p>
<button id="clear">Clear filters</button>
<p id="count" aria-live="polite"></p>
<h2>Rendered layout &amp; browser findings (${browserFindings.length})</h2>
${browserFindings.length ? table(browserFindings, 'tbl-browser') : '<p>No rendered layout findings loaded (run <code>python3 audit-browser.py FILE</code> first to populate <code>browser-report.json</code>).</p>'}
<h2>Static violations (${violations.length})</h2>
${table(violations, 'tbl-violations')}
<h2>Manual review candidates (${reviews.length})</h2>
${table(reviews, 'tbl-reviews')}
<h2>Approved &amp; static exclusions (${exceptions.length})</h2>
${table(exceptions, 'tbl-exclusions')}
<script>
function filter(){
  const labels=document.getElementById('tbl-browser')?['Rendered','Static violations','Review','Exclusions']:['Static violations','Review','Exclusions'];
  const counts=[];
  document.querySelectorAll('table').forEach((t,idx)=>{
    const q=[...t.querySelectorAll('input')].map(i=>i.value.toLowerCase());
    const rows=[...t.tBodies[0].rows];
    rows.forEach(r=>{r.hidden=!q.every((v,i)=>r.cells[i].textContent.toLowerCase().includes(v));});
    counts.push(labels[idx]+': '+rows.filter(r=>!r.hidden).length+' of '+rows.length);
  });
  document.getElementById('count').textContent=counts.join(' · ');
}
document.addEventListener('input',filter);
document.getElementById('clear').onclick=()=>{document.querySelectorAll('input').forEach(i=>i.value='');filter();};
filter();
</script>`
);

console.log(
  `${violations.length} static violations · ${browserViolations.length} rendered violations · ${reviews.length} manual review candidates · ${exceptions.length} exclusions`
);
if ((strict && (violations.length || browserViolations.length || browserInconclusive)) || (strictAll && (findings.length || browserFindings.length || browserInconclusive))) process.exitCode = 1;
