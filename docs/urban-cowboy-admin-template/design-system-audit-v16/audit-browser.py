import sys, json, pathlib, os
from playwright.sync_api import sync_playwright

if len(sys.argv) < 2:
    print("Usage: python3 audit-browser.py <blueprint.html> [--strict]", file=sys.stderr)
    sys.exit(2)

strict = "--strict" in sys.argv[1:]
html_arg = next(a for a in sys.argv[1:] if not a.startswith("--"))
file_path = pathlib.Path(html_arg).resolve()
root = pathlib.Path(__file__).resolve().parent

rules_path = root / "design-system.rules.json"
contract = {
    "viewport": {"width": 1440, "height": 1000},
    "minControlGapPx": 4,
    "expectedLabelGapPx": 8,
    "minFieldStackGapPx": 16,
    "expectedFieldStackGapPx": 24,
    "maxActionBarRowDeltaPx": 6,
    "minActionBarButtonGapPx": 8,
}
if rules_path.exists():
    cfg = json.loads(rules_path.read_text(encoding="utf-8"))
    contract.update(cfg.get("browserContract", {}))

VISIBLE_SIGNATURE_JS = r"""() => {
  const isVis = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const candidates = [
    document.querySelector('.main'),
    document.querySelector('main[role="main"]'),
    document.querySelector('main:not(.home-body)'),
    document.querySelector('#contentView'),
    document.querySelector('.home-body'),
    document.body
  ].filter(Boolean);
  const active = candidates.find(isVis) || document.body;
  const activeKey = `${active.tagName.toLowerCase()}#${active.id || ''}.${String(active.className || '').trim().replace(/\s+/g, '.')}`;
  const visHeadings = [...active.querySelectorAll('h1, h2, h3')]
    .filter(isVis)
    .map(e => (e.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 5)
    .join('|');
  const currentNav = [...document.querySelectorAll('.side [data-nav].current, .side [data-nav][aria-current="page"]')]
    .filter(isVis)
    .map(e => e.dataset.nav)
    .join(',');
  return `${activeKey}::nav=[${currentNav}]::${visHeadings}`;
}"""

ENSURE_WORKSPACE_JS = r"""(preferredNav) => {
  const isVis = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  // Close any open modal or drawer that could intercept navigation or state
  for (const closeSel of ['#closeModal', '#closeDrawer']) {
    const c = document.querySelector(closeSel);
    if (c && isVis(c)) c.click();
  }
  const mainEl = document.querySelector('.main');
  const homeEl = document.querySelector('.home-body');
  if (mainEl && isVis(mainEl) && !(homeEl && isVis(homeEl))) {
    return { recovered: false, inWorkspace: true };
  }
  // Re-enter admin shell from Home Hub using matching [data-home-nav] or first non-booking launcher
  const exactTrigger = preferredNav
    ? [...document.querySelectorAll('[data-home-nav]:not([data-home-booking])')].find(
        el => el.getAttribute('data-home-nav') === preferredNav
      )
    : null;
  const fallbackTrigger =
    document.querySelector('[data-home-nav]:not([data-home-booking])') ||
    [...document.querySelectorAll('.home-body button, .home-body a, [data-home-nav]')].find(
      el => isVis(el) && !el.hasAttribute('data-home-booking') && el.id !== 'homeSignout'
    );
  const trigger = exactTrigger || fallbackTrigger;
  if (trigger) {
    trigger.click();
    return {
      recovered: true,
      clickedHomeNav: trigger.getAttribute('data-home-nav') || (trigger.textContent || '').trim().slice(0, 40),
      inWorkspace: Boolean(mainEl && isVis(mainEl))
    };
  }
  return { recovered: false, inWorkspace: Boolean(mainEl && isVis(mainEl)) };
}"""

CLICK_SIDEBAR_NAV_JS = r"""(navName) => {
  const isVis = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1;
  };
  // Strictly target sidebar [data-nav] buttons so breadcrumb [data-nav] links inside .main are never clicked!
  let candidates = [...document.querySelectorAll('.side [data-nav]')].filter(e => e.dataset.nav === navName);
  if (!candidates.length) {
    candidates = [...document.querySelectorAll('nav [data-nav]')].filter(
      e => e.dataset.nav === navName && !e.closest('.main, .admin-breadcrumb')
    );
  }
  if (!candidates.length) return { found: false };

  let target = candidates.find(isVis) || candidates[0];
  let p = target.parentElement;
  while (p && p !== document.body) {
    if (p.tagName === 'DETAILS' && !p.open) p.open = true;
    if (p.hidden && !p.classList.contains('home-body')) p.hidden = false;
    p = p.parentElement;
  }
  const alreadyCurrent = target.classList.contains('current') || target.getAttribute('aria-current') === 'page';
  target.click();
  return {
    found: true,
    wasAlreadyCurrent: alreadyCurrent,
    isNowCurrent: target.classList.contains('current') || target.getAttribute('aria-current') === 'page',
    disabled: Boolean(target.disabled || target.getAttribute('aria-disabled') === 'true'),
    tag: target.tagName.toLowerCase(),
    className: target.className || null
  };
}"""

MARK_CONFIGURABLE_CARDS_SWITCH_JS = r"""() => {
  const isVis = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };

  // Clear any stale temporary markers
  document.querySelectorAll('[data-audit-crc-target]').forEach(el => el.removeAttribute('data-audit-crc-target'));
  document.querySelectorAll('[data-audit-crc-row]').forEach(el => el.removeAttribute('data-audit-crc-row'));

  const main = document.querySelector('.main') || document.body;
  const switchSel = '[data-component="shadcn-switch"], [role="switch"], button[aria-checked], input[type="checkbox"]';

  // Find every visible element in .main that mentions "Configurable Rate Cards" AND contains at least one switch/checkbox,
  // then sort by FEWEST switches/checkboxes first and SMALLEST text length second so we ALWAYS isolate the exact leaf row
  // (never an outer .admin-card or wrapper div containing sibling settings like Icons or Member Rates!).
  const candidates = [];
  for (const el of main.querySelectorAll('*')) {
    if (!isVis(el)) continue;
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!/configurable\s+rate\s+cards?/i.test(txt)) continue;
    const controls = [...el.querySelectorAll(switchSel)];
    if (!controls.length) continue;
    // Count distinct logical switches in this container (a shadcn-switch wrapping an input[type=checkbox] counts as 1)
    const logicalSwitches = controls.filter(c => !(c.tagName === 'INPUT' && c.closest('[data-component="shadcn-switch"], [role="switch"]')));
    const count = Math.max(1, logicalSwitches.length);
    candidates.push({ el, count, len: txt.length, txt: txt.slice(0, 140) });
  }

  if (!candidates.length) {
    return { found: false };
  }

  candidates.sort((a, b) => (a.count - b.count) || (a.len - b.len));
  const best = candidates[0];
  const row = best.el;
  row.setAttribute('data-audit-crc-row', '1');

  const sw = row.querySelector('[data-component="shadcn-switch"], [role="switch"], button[aria-checked]');
  const cb = row.querySelector('input[type="checkbox"]');
  const lbl = row.querySelector('label');

  // Prefer visible interactive switch widget or label over hidden 1x1 pointer-events:none checkbox input
  let clickTarget = null;
  if (sw && isVis(sw)) clickTarget = sw;
  else if (lbl && isVis(lbl)) clickTarget = lbl;
  else if (cb) clickTarget = cb;
  else if (sw) clickTarget = sw;

  if (!clickTarget) return { found: false };
  clickTarget.setAttribute('data-audit-crc-target', '1');

  const readOnState = () => {
    if (sw) {
      const aria = sw.getAttribute('aria-checked');
      if (aria === 'true') return true;
      if (sw.dataset.state === 'checked' || sw.classList.contains('checked') || sw.classList.contains('is-on')) return true;
      if (aria === 'false') return false;
    }
    if (cb) return Boolean(cb.checked);
    return /\bOn\b/.test(row.textContent || '') && !/\bOff\b/.test(row.textContent || '');
  };

  return {
    found: true,
    logicalSwitchCountInRow: best.count,
    rowText: best.txt,
    rowTag: row.tagName.toLowerCase(),
    rowClass: row.className || null,
    targetTag: clickTarget.tagName.toLowerCase(),
    targetRole: clickTarget.getAttribute('role'),
    targetComponent: clickTarget.getAttribute('data-component'),
    targetId: clickTarget.id || (cb && cb.id) || null,
    targetName: (cb && cb.name) || null,
    alreadyOn: readOnState()
  };
}"""

READ_CRC_ROW_STATE_JS = r"""() => {
  const isVis = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const main = document.querySelector('.main') || document.body;
  const row = document.querySelector('[data-audit-crc-row="1"]');
  let isOn = null;
  if (row) {
    const sw = row.querySelector('[data-component="shadcn-switch"], [role="switch"], button[aria-checked]');
    const cb = row.querySelector('input[type="checkbox"]');
    if (sw && sw.getAttribute('aria-checked') !== null) {
      isOn = sw.getAttribute('aria-checked') === 'true';
    } else if (cb) {
      isOn = Boolean(cb.checked);
    }
  }
  const actionBtns = [...main.querySelectorAll('button')]
    .filter(isVis)
    .map(b => ({
      text: (b.textContent || '').replace(/\s+/g, ' ').trim(),
      disabled: Boolean(b.disabled || b.getAttribute('aria-disabled') === 'true')
    }))
    .filter(b => /^(save|publish|apply|cancel|confirm)/i.test(b.text));

  let fnResult = null;
  try {
    if (typeof configurableCardsEnabled === 'function') fnResult = Boolean(configurableCardsEnabled());
  } catch (e) {}

  return { isOn, actionBtns, configurableCardsEnabled: fnResult };
}"""

CLEANUP_CRC_MARKERS_JS = r"""() => {
  document.querySelectorAll('[data-audit-crc-target]').forEach(el => el.removeAttribute('data-audit-crc-target'));
  document.querySelectorAll('[data-audit-crc-row]').forEach(el => el.removeAttribute('data-audit-crc-row'));
}"""

INSPECT_JS = r"""(ctx) => {
  const { navPath, expectedLabel, contract, fileName } = ctx;
  const findings = [];

  const isVisible = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };

  const containerCandidates = [
    document.querySelector('.main'),
    document.querySelector('main[role="main"]'),
    document.querySelector('main:not(.home-body)'),
    document.querySelector('#app'),
    document.querySelector('[data-view].active, [data-view]:not([hidden])'),
    document.querySelector('.home-body'),
    document.body
  ].filter(Boolean);

  const main = containerCandidates.find(isVisible) || document.body;
  const homeBodyEl = document.querySelector('.home-body');
  const mainWorkspaceEl = document.querySelector('.main');
  const isHomeScreen =
    main.matches('.home-body') ||
    Boolean(homeBodyEl && isVisible(homeBodyEl) && (!mainWorkspaceEl || !isVisible(mainWorkspaceEl)));

  const mainSelector = main === document.body
    ? 'body'
    : (main.id ? '#' + main.id : (main.className ? '.' + String(main.className).trim().split(/\s+/)[0] : main.tagName.toLowerCase()));

  const describeEl = (el) => {
    if (!el) return '';
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + el.id : '';
    const cls = [...el.classList].slice(0, 3).map(c => '.' + c).join('');
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 42);
    return `${tag}${id}${cls}${txt ? ' ("' + txt + '")' : ''}`;
  };

  const visibleHeadings = [...main.querySelectorAll('h1, h2, h3')]
    .filter(isVisible)
    .map(e => (e.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 8);

  const normalizedExpected = (expectedLabel || '').toLowerCase().trim();
  const headingMatched = !normalizedExpected || visibleHeadings.some(h => {
    const lh = h.toLowerCase();
    return lh.includes(normalizedExpected) || normalizedExpected.includes(lh);
  });

  // 1. DS-013: Placeholder route fallback check
  const hasPlaceholder = [...main.querySelectorAll('p, div')].some(
    e => isVisible(e) && e.textContent.trim() === 'Layout not yet developed.'
  );
  if (hasPlaceholder) {
    findings.push({
      rule: 'DS-013',
      status: 'review',
      file: fileName,
      route: navPath,
      context: `Route: ${navPath}`,
      actual: 'Layout not yet developed.',
      expected: 'Developed route layout or intentional placeholder acknowledgment'
    });
  }

  // 2. DS-001: Rendered Breadcrumb validation
  const crumbCandidates = [
    ...main.querySelectorAll('nav[aria-label*="readcrumb" i], .breadcrumb, .breadcrumbs, .eyebrow')
  ].filter(isVisible);

  const mainRect = main.getBoundingClientRect();
  for (const el of main.querySelectorAll('p, div, span')) {
    if (!isVisible(el) || crumbCandidates.includes(el)) continue;
    if (el.children.length > 4) continue;
    if (
      el.closest('.top-controls, .collection-toolbar, .admin-card, form, table, .status, [role="status"]') ||
      el.querySelector('input, select, textarea')
    ) {
      continue;
    }
    const r = el.getBoundingClientRect();
    if (r.top - mainRect.top > 140) continue;
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (/no saved changes|published\s*\/|draft\s*\//i.test(txt)) continue;
    const parts = txt.split(/\s*\/\s*/).filter(Boolean);
    if (
      parts.length >= 2 &&
      parts.every(p => p.length <= 48) &&
      txt.length < 120 &&
      !txt.includes('http') &&
      !/^\d{2}\s*\//.test(txt)
    ) {
      if (!crumbCandidates.some(c => c.contains(el) || el.contains(c))) {
        crumbCandidates.push(el);
      }
    }
  }

  let inspectedBreadcrumbs = 0;
  for (const bc of crumbCandidates) {
    const txt = (bc.textContent || '').replace(/\s+/g, ' ').trim();
    const segments = txt.split(/\s*(?:\/|›|»)\s*/).filter(Boolean);
    if (segments.length < 2) continue;
    inspectedBreadcrumbs++;
    const navWrap = bc.closest('nav[aria-label*="readcrumb" i]') || (bc.tagName === 'NAV' ? bc : null);
    const interactiveParents = [...bc.querySelectorAll('a[href], button:not([disabled]), [data-nav], [role="link"]')].filter(isVisible);
    const expectedParents = segments.length - 1;
    if (!navWrap || interactiveParents.length < expectedParents) {
      findings.push({
        rule: 'DS-001',
        status: 'violation',
        file: fileName,
        route: navPath,
        context: `Route: ${navPath} · Element: ${describeEl(bc)}`,
        actual: `"${txt}" (${interactiveParents.length} clickable parent link(s) for ${segments.length} segments; nav wrapper: ${Boolean(navWrap)})`,
        expected: 'Shared <nav aria-label="Breadcrumb"> with clickable parent links/buttons and non-clickable current page'
      });
    }
  }

  // 3. DS-003: Rendered Form Spacing & Collisions
  const seenPairs = new Set();
  const fieldContainers = [...main.querySelectorAll('.admin-card, form, .admin-fields, .user-field-row, .card, section, .collection-table, .collection-grid')].filter(isVisible);
  let inspectedFields = 0;
  let inspectedControls = 0;

  const flaggedStackPairs = new WeakMap();
  const markStackPair = (f1, f2) => {
    if (!flaggedStackPairs.has(f1)) flaggedStackPairs.set(f1, new Set());
    flaggedStackPairs.get(f1).add(f2);
  };
  const hasStackPair = (f1, f2) => Boolean(f1 && f2 && (flaggedStackPairs.get(f1)?.has(f2) || flaggedStackPairs.get(f2)?.has(f1)));

  for (const card of fieldContainers) {
    const fieldBlocks = [...card.querySelectorAll(':scope > .admin-field, :scope > div > .admin-field')].filter(isVisible);
    inspectedFields += fieldBlocks.length;
    for (let i = 0; i < fieldBlocks.length - 1; i++) {
      const a = fieldBlocks[i];
      const b = fieldBlocks[i + 1];
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const horizOverlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      if (horizOverlap <= 20 || rb.top < ra.bottom - 2) continue;
      const gap = Math.round((rb.top - ra.bottom) * 10) / 10;
      if (gap < contract.minFieldStackGapPx) {
        markStackPair(a, b);
        const key = `stack:${Math.round(ra.top)}:${Math.round(rb.top)}:${Math.round(ra.left)}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        findings.push({
          rule: 'DS-003',
          status: 'violation',
          file: fileName,
          route: navPath,
          context: `Route: ${navPath} · Stacked fields: ${describeEl(a)} -> ${describeEl(b)}`,
          actual: `${gap}px vertical gap between stacked field blocks`,
          expected: `>= ${contract.minFieldStackGapPx}px (canonical --ap-form-row-gap: ${contract.expectedFieldStackGapPx}px)`
        });
      }
    }

    if (card.matches('.collection-table, .collection-grid')) continue;

    const atoms = [
      ...card.querySelectorAll(
        'input, select, textarea, button, label:not(.admin-field):not(.user-field), .admin-field-label, .user-field-label'
      )
    ].filter(el => isVisible(el) && !el.closest('.stepper, [data-component="number-stepper"], [data-component="shadcn-switch"], table, thead, tbody'));
    inspectedControls += atoms.length;

    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        const a = atoms[i];
        const b = atoms[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const horizOverlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        if (horizOverlap <= 12) continue;

        const first = ra.top <= rb.top ? { el: a, r: ra } : { el: b, r: rb };
        const second = ra.top <= rb.top ? { el: b, r: rb } : { el: a, r: ra };
        const vGap = Math.round((second.r.top - first.r.bottom) * 10) / 10;
        if (vGap > 40) continue;

        const fieldA = first.el.closest('.admin-field, .user-field');
        const fieldB = second.el.closest('.admin-field, .user-field');

        const isLabelToOwnControl =
          first.el.matches('label, .admin-field-label, .user-field-label') && fieldA && fieldA === fieldB;
        if (isLabelToOwnControl) continue;

        if (fieldA && fieldB && fieldA !== fieldB && hasStackPair(fieldA, fieldB)) continue;

        if (vGap < contract.minControlGapPx) {
          const key = `touch:${Math.round(first.r.top)}:${Math.round(second.r.top)}:${Math.round(first.r.left)}`;
          if (seenPairs.has(key)) continue;
          seenPairs.add(key);
          findings.push({
            rule: 'DS-003',
            status: 'violation',
            file: fileName,
            route: navPath,
            context: `Route: ${navPath} · Collision: ${describeEl(first.el)} -> ${describeEl(second.el)}`,
            actual: `${vGap}px vertical clearance between unrelated controls`,
            expected: `Non-colliding control spacing (>= ${contract.minControlGapPx}px; group spacing ${contract.expectedFieldStackGapPx}px)`
          });
        }
      }
    }
  }

  // 4. DS-015: Action Bar Compliance
  const actionLabels = new Set(['save draft', 'publish changes', 'publish', 'cancel', 'delete', 'preview', 'discard edits', 'save changes']);
  const actionButtons = [...main.querySelectorAll('button')].filter(b => {
    if (!isVisible(b)) return false;
    const t = (b.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return actionLabels.has(t);
  });

  const barMap = new Map();
  for (const btn of actionButtons) {
    const parent = btn.closest('[data-action-bar], .action-bar, .admin-actions, .editor-actions, .form-actions') || btn.parentElement;
    if (!parent) continue;
    if (!barMap.has(parent)) barMap.set(parent, []);
    barMap.get(parent).push(btn);
  }

  let inspectedActionBars = 0;
  for (const [bar, btns] of barMap.entries()) {
    if (btns.length < 2) continue;
    const labels = btns.map(b => (b.textContent || '').replace(/\s+/g, ' ').trim());
    if (!labels.some(l => /save|publish|discard|cancel/i.test(l))) continue;
    inspectedActionBars++;

    const rects = btns.map(b => ({ label: (b.textContent || '').replace(/\s+/g, ' ').trim(), r: b.getBoundingClientRect() }));
    const minTop = Math.min(...rects.map(x => x.r.top));
    const maxTop = Math.max(...rects.map(x => x.r.top));
    const rowDelta = Math.round((maxTop - minTop) * 10) / 10;

    if (rowDelta > contract.maxActionBarRowDeltaPx) {
      findings.push({
        rule: 'DS-015',
        status: 'violation',
        file: fileName,
        route: navPath,
        context: `Route: ${navPath} · Action bar: ${describeEl(bar)}`,
        label: labels.join(' | '),
        actual: `Buttons stacked/wrapped across multiple rows (vertical top delta: ${rowDelta}px) on 1440px desktop`,
        expected: `Single-row horizontal action bar alignment (top delta <= ${contract.maxActionBarRowDeltaPx}px)`
      });
    } else {
      const sorted = [...rects].sort((a, b) => a.r.left - b.r.left);
      for (let i = 0; i < sorted.length - 1; i++) {
        const hGap = Math.round((sorted[i + 1].r.left - sorted[i].r.right) * 10) / 10;
        if (hGap < contract.minActionBarButtonGapPx) {
          findings.push({
            rule: 'DS-015',
            status: 'violation',
            file: fileName,
            route: navPath,
            context: `Route: ${navPath} · Action bar gap: "${sorted[i].label}" -> "${sorted[i + 1].label}"`,
            label: labels.join(' | '),
            actual: `${hGap}px horizontal gap between action bar buttons`,
            expected: `>= ${contract.minActionBarButtonGapPx}px horizontal gap in shared action bar`
          });
          break;
        }
      }
    }

    const hasSharedBarContract = bar.matches('[data-component="action-bar"], [data-action-bar], .action-bar, .admin-action-bar');
    if (!hasSharedBarContract) {
      findings.push({
        rule: 'DS-015',
        status: 'review',
        file: fileName,
        route: navPath,
        context: `Route: ${navPath} · Container: ${describeEl(bar)}`,
        label: labels.join(' | '),
        actual: `Ad-hoc action container <${bar.tagName.toLowerCase()} class="${bar.className || ''}">`,
        expected: 'Shared action-bar wrapper (.action-bar / [data-action-bar])'
      });
    }
  }

  const allVisibleControls = [...main.querySelectorAll('input, select, textarea, button')].filter(isVisible).length;
  const effectiveControls = Math.max(inspectedControls, allVisibleControls);

  const visible = isVisible(main) && !isHomeScreen;
  const coverage = {
    containerSelector: mainSelector,
    isHomeScreen,
    inspectedContainers: fieldContainers.length,
    inspectedFields,
    inspectedControls: effectiveControls,
    inspectedBreadcrumbs,
    inspectedActionBars,
    totalInspectedTargets: fieldContainers.length + effectiveControls + inspectedBreadcrumbs + inspectedActionBars
  };

  const traversalStatus = !visible
    ? 'traversal-failed'
    : (visibleHeadings.length === 0 || (coverage.totalInspectedTargets === 0 && !hasPlaceholder))
      ? 'incomplete'
      : 'verified';

  return {
    placeholder: hasPlaceholder,
    visible,
    containerSelector: mainSelector,
    headings: visibleHeadings,
    headingMatched,
    traversalStatus,
    coverage,
    findings
  };
}"""

RECORD_OPEN_SELECTORS = [
    "[data-e-open]",
    "[data-c-open]",
    "[data-r-select]",
    "[data-b-select]",
    "[data-p-select]",
    "[data-word-group]",
    "[data-copy-group]",
    "[data-ig-edit]",
    "[data-icon-edit]",
    "[data-audit-row]",
    ".collection-card:not([data-design-link])",
    ".collection-table tbody button",
]

routes = []
all_findings = []
errors = []

with sync_playwright() as p:
    launch_opts = {"args": ["--no-sandbox"]}
    if os.environ.get("CHROMIUM_PATH"):
        launch_opts["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = p.chromium.launch(**launch_opts)
    vp = contract.get("viewport", {"width": 1440, "height": 1000})
    page = browser.new_page(viewport=vp)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(file_path.as_uri(), wait_until="domcontentloaded")
    page.wait_for_timeout(450)

    # Step 1: Clear mock login gate (#mockSignIn)
    login_gate_passed = True
    login_gate_error = None
    sign_in = page.locator("#mockSignIn, button:has-text('Sign in'), [data-testid='mock-signin']").first
    try:
        if sign_in.is_visible():
            sign_in.click(timeout=3000)
            page.wait_for_timeout(250)
        if sign_in.is_visible():
            page.evaluate("""() => {
                const btn = document.querySelector('#mockSignIn') || [...document.querySelectorAll('button')].find(b => /sign in/i.test(b.textContent || ''));
                if (btn) {
                    const form = btn.closest('form');
                    if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                    btn.click();
                }
            }""")
            page.wait_for_timeout(250)
    except Exception as e:
        login_gate_passed = False
        login_gate_error = f"Mock login gate error: {e}"
        errors.append(login_gate_error)

    # Step 2: Enter the Admin Shell from the Home Hub (.home-body)
    workspace_entered = False
    home_gate_info = None
    try:
        home_gate_info = page.evaluate(ENSURE_WORKSPACE_JS, "Locations")
        page.wait_for_timeout(250)
        workspace_entered = page.evaluate(r"""() => {
            const m = document.querySelector('.main');
            if (!m || m.hidden) return false;
            const s = getComputedStyle(m);
            const r = m.getBoundingClientRect();
            return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1;
        }""")
    except Exception as e:
        home_gate_info = {"error": str(e)}

    # Step 2.5: Explicitly enable & save Configurable Rate Cards in Engine Options using real Playwright clicks
    # so feature-flagged sidebar routes (Rate Cards, Themes) are unlocked and auditable in every session.
    engine_setup_info = {
        "visitedEngineOptions": False,
        "tabsChecked": [],
        "toggledControls": [],
        "saved": False,
        "savedButtonsClicked": [],
        "configurableCardsEnabledNow": None,
    }
    if workspace_entered:
        try:
            nav_eo = page.evaluate(CLICK_SIDEBAR_NAV_JS, "Engine Options")
            page.wait_for_timeout(180)
            engine_setup_info["visitedEngineOptions"] = Boolean(nav_eo.get("found"))

            tab_count = page.locator(".main [data-engine-tab]").count()
            tab_indices = list(range(tab_count)) if tab_count > 0 else [None]

            for t_idx in tab_indices:
                tab_label = "default"
                if t_idx is not None:
                    tab_loc = page.locator(".main [data-engine-tab]").nth(t_idx)
                    if tab_loc.is_visible():
                        tab_label = (tab_loc.inner_text() or f"tab-{t_idx}").strip()
                        tab_loc.click(timeout=2000)
                        page.wait_for_timeout(140)

                mark_info = page.evaluate(MARK_CONFIGURABLE_CARDS_SWITCH_JS)
                engine_setup_info["tabsChecked"].append({"tab": tab_label, **mark_info})
                if not mark_info.get("found"):
                    page.evaluate(CLEANUP_CRC_MARKERS_JS)
                    continue

                if not mark_info.get("alreadyOn"):
                    # 1) Primary attempt: real Playwright pointer click on the visible switch widget / label
                    target_loc = page.locator('[data-audit-crc-target="1"]').first
                    try:
                        target_loc.scroll_into_view_if_needed(timeout=1500)
                        target_loc.click(timeout=2000)
                    except Exception:
                        target_loc.click(timeout=2000, force=True)
                    page.wait_for_timeout(150)

                    state_after = page.evaluate(READ_CRC_ROW_STATE_JS)

                    # 2) Fallback attempt if custom switch wrapper needed direct checkbox / label / event activation
                    if state_after.get("isOn") is not True:
                        page.evaluate(r'''() => {
                            const row = document.querySelector('[data-audit-crc-row="1"]');
                            if (!row) return;
                            const sw = row.querySelector('[data-component="shadcn-switch"], [role="switch"], button[aria-checked]');
                            const cb = row.querySelector('input[type="checkbox"]');
                            if (sw) sw.click();
                            if (cb && !cb.checked) {
                                cb.click();
                                if (!cb.checked) cb.checked = true;
                                cb.dispatchEvent(new Event('input', { bubbles: true }));
                                cb.dispatchEvent(new Event('change', { bubbles: true }));
                            }
                        }''')
                        page.wait_for_timeout(150)
                        state_after = page.evaluate(READ_CRC_ROW_STATE_JS)

                    desc = f"{tab_label}:{mark_info.get('targetComponent') or mark_info.get('targetTag')}#{mark_info.get('targetId') or mark_info.get('targetName') or 'configurable-rate-cards'}"
                    engine_setup_info["toggledControls"].append(desc)
                    engine_setup_info["postToggleState"] = state_after
                else:
                    engine_setup_info["toggledControls"].append(f"{tab_label}:already-on")

                page.evaluate(CLEANUP_CRC_MARKERS_JS)

                # Click Save draft (and any follow-up Publish / Apply / Confirm button) using real Playwright clicks
                for _pass in range(2):
                    clicked_in_pass = False
                    for btn_label in ["Save draft", "Publish changes", "Publish", "Save changes", "Save", "Apply", "Confirm"]:
                        # Check inside .main and any open confirmation modal/dialog
                        candidates_loc = page.locator(f".main button:has-text('{btn_label}'), dialog button:has-text('{btn_label}'), .modal button:has-text('{btn_label}')")
                        cnt = candidates_loc.count()
                        for b_i in range(cnt):
                            b_loc = candidates_loc.nth(b_i)
                            if b_loc.is_visible() and b_loc.is_enabled():
                                txt_exact = (b_loc.inner_text() or "").strip().lower()
                                if txt_exact == btn_label.lower():
                                    b_loc.scroll_into_view_if_needed(timeout=1500)
                                    b_loc.click(timeout=2000)
                                    page.wait_for_timeout(180)
                                    engine_setup_info["saved"] = True
                                    engine_setup_info["savedButtonsClicked"].append(f"{tab_label}:{btn_label}")
                                    clicked_in_pass = True
                                    break
                        if clicked_in_pass:
                            break
                    if not clicked_in_pass:
                        break

            final_check = page.evaluate(READ_CRC_ROW_STATE_JS)
            engine_setup_info["configurableCardsEnabledNow"] = final_check.get("configurableCardsEnabled")
            engine_setup_info["finalActionButtons"] = final_check.get("actionBtns")

            # Return cleanly to initial section before starting ordered route traversal
            page.evaluate(ENSURE_WORKSPACE_JS, "Locations")
            page.evaluate(CLICK_SIDEBAR_NAV_JS, "Locations")
            page.wait_for_timeout(140)
        except Exception as e:
            page.evaluate(CLEANUP_CRC_MARKERS_JS)
            engine_setup_info["error"] = str(e)

    # Collect sidebar routes strictly from `.side [data-nav]` (excluding breadcrumb `[data-nav]` buttons inside `.main`)
    nav_names = page.evaluate(r"""() => {
        const sideEls = [...document.querySelectorAll('.side [data-nav]')];
        const els = sideEls.length
            ? sideEls
            : [...document.querySelectorAll('nav [data-nav]')].filter(e => !e.closest('.main, .admin-breadcrumb'));
        return [...new Set(els.map(e => e.dataset.nav).filter(Boolean))];
    }""")

    nested_editors_inspected = 0
    nav_diagnostics = []

    for idx, name in enumerate(nav_names):
        try:
            # Ensure we are inside `.main` (and close any open drawer/modal from the prior route) before clicking
            pre_recovery = page.evaluate(ENSURE_WORKSPACE_JS, name)
            if pre_recovery.get("recovered"):
                page.wait_for_timeout(160)

            before_sig = page.evaluate(VISIBLE_SIGNATURE_JS)
            click_meta = page.evaluate(CLICK_SIDEBAR_NAV_JS, name)
            page.wait_for_timeout(160)

            # Guard against accidental Home Hub transitions: if `.home-body` became visible after clicking,
            # immediately re-enter the workspace and click the sidebar target again.
            post_recovery = page.evaluate(ENSURE_WORKSPACE_JS, name)
            if post_recovery.get("recovered"):
                page.wait_for_timeout(160)
                click_meta = page.evaluate(CLICK_SIDEBAR_NAV_JS, name)
                click_meta["recoveredFromHomeBounce"] = True
                page.wait_for_timeout(160)

            after_sig = page.evaluate(VISIBLE_SIGNATURE_JS)
            is_active_route = bool(
                click_meta.get("wasAlreadyCurrent")
                or click_meta.get("isNowCurrent")
                or f"nav=[{name}]" in after_sig
            )
            nav_changed = (
                (after_sig != before_sig or is_active_route)
                and ".home-body" not in after_sig
                and ".main" in after_sig
            )

            # Scoped fallback click strictly inside `.side` (never `.main` breadcrumbs!)
            if not nav_changed:
                try:
                    side_loc = page.locator(f'.side [data-nav="{name}"]').first
                    if side_loc.count() > 0:
                        side_loc.scroll_into_view_if_needed(timeout=1000)
                        side_loc.click(timeout=1500, force=True)
                        page.wait_for_timeout(180)
                        retry_rec = page.evaluate(ENSURE_WORKSPACE_JS, name)
                        if retry_rec.get("recovered"):
                            page.wait_for_timeout(150)
                            page.evaluate(CLICK_SIDEBAR_NAV_JS, name)
                            page.wait_for_timeout(150)
                        after_sig = page.evaluate(VISIBLE_SIGNATURE_JS)
                        nav_changed = (
                            (after_sig != before_sig or f"nav=[{name}]" in after_sig)
                            and ".home-body" not in after_sig
                            and ".main" in after_sig
                        )
                except Exception:
                    pass

            if idx < 4 or not nav_changed or click_meta.get("recoveredFromHomeBounce"):
                nav_diagnostics.append({
                    "route": name,
                    "navChanged": nav_changed,
                    "beforeSig": before_sig[:140],
                    "afterSig": after_sig[:140],
                    "clickMeta": click_meta,
                })

            top_data = page.evaluate(
                INSPECT_JS,
                {"navPath": name, "expectedLabel": name, "contract": contract, "fileName": file_path.name},
            )
            top_data["navChanged"] = nav_changed
            if not nav_changed or top_data.get("coverage", {}).get("isHomeScreen"):
                top_data["traversalStatus"] = "traversal-failed"
                top_data["error"] = f"Stuck on Home Hub or route did not activate ({after_sig[:100]})"

            routes.append({"route": name, "level": "section", **{k: v for k, v in top_data.items() if k != "findings"}})
            all_findings.extend(top_data["findings"])

            # Level 2 traversal: click the first visible record editor trigger inside `.main`
            # Exclude breadcrumb links (`.admin-breadcrumb button`, `[data-nav]`, `[data-home-nav]`) so sub-clicks
            # never navigate away from the section or back to the Home Hub!
            opened_sub = None
            if top_data.get("traversalStatus") == "verified":
                sub_click = page.evaluate(
                    r"""(selectors) => {
                        const main = document.querySelector('.main') || document.querySelector('main:not(.home-body)');
                        if (!main) return null;
                        const isVis = (el) => {
                            if (!el || el.hidden) return false;
                            const s = getComputedStyle(el);
                            const r = el.getBoundingClientRect();
                            return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1;
                        };
                        for (const sel of selectors) {
                            const els = [...main.querySelectorAll(sel)].filter(
                                el =>
                                    isVis(el) &&
                                    !el.hasAttribute('data-nav') &&
                                    !el.hasAttribute('data-home-nav') &&
                                    !el.closest('nav[aria-label*="readcrumb" i], .admin-breadcrumb, .breadcrumb')
                            );
                            if (els.length > 0) {
                                const el = els[0];
                                const hint = (el.innerText || el.textContent || sel).replace(/\s+/g, ' ').trim().slice(0, 40);
                                el.click();
                                return { selector: sel, hint };
                            }
                        }
                        return null;
                    }""",
                    RECORD_OPEN_SELECTORS,
                )
                if sub_click:
                    page.wait_for_timeout(160)
                    # Verify the sub-click didn't bounce to Home Hub before inspecting
                    sub_rec = page.evaluate(ENSURE_WORKSPACE_JS, name)
                    if not sub_rec.get("recovered"):
                        opened_sub = f"{name} -> {sub_click.get('hint') or sub_click.get('selector')}"

            if opened_sub:
                nested_editors_inspected += 1
                sub_data = page.evaluate(
                    INSPECT_JS,
                    {"navPath": opened_sub, "expectedLabel": "", "contract": contract, "fileName": file_path.name},
                )
                routes.append({"route": opened_sub, "level": "record-editor", **{k: v for k, v in sub_data.items() if k != "findings"}})
                existing_keys = {(f["rule"], f["context"], f["actual"]) for f in all_findings}
                for f in sub_data["findings"]:
                    if (f["rule"], f["context"], f["actual"]) not in existing_keys:
                        all_findings.append(f)
                        existing_keys.add((f["rule"], f["context"], f["actual"]))
        except Exception as e:
            routes.append({
                "route": name,
                "level": "section",
                "visible": False,
                "headings": [],
                "headingMatched": False,
                "traversalStatus": "traversal-failed",
                "coverage": {
                    "containerSelector": None,
                    "inspectedContainers": 0,
                    "inspectedFields": 0,
                    "inspectedControls": 0,
                    "inspectedBreadcrumbs": 0,
                    "inspectedActionBars": 0,
                    "totalInspectedTargets": 0,
                },
                "error": str(e),
            })

    browser.close()

visible_routes = sum(1 for r in routes if r.get("visible") is True)
verified_routes = sum(1 for r in routes if r.get("traversalStatus") == "verified")
failed_routes = sum(1 for r in routes if r.get("traversalStatus") in ("traversal-failed", "incomplete"))

totals = {
    "containers": sum(r.get("coverage", {}).get("inspectedContainers", 0) for r in routes),
    "fields": sum(r.get("coverage", {}).get("inspectedFields", 0) for r in routes),
    "controls": sum(r.get("coverage", {}).get("inspectedControls", 0) for r in routes),
    "breadcrumbs": sum(r.get("coverage", {}).get("inspectedBreadcrumbs", 0) for r in routes),
    "actionBars": sum(r.get("coverage", {}).get("inspectedActionBars", 0) for r in routes),
}

violations = [f for f in all_findings if f.get("status") == "violation"]
reviews = [f for f in all_findings if f.get("status") != "violation"]
inconclusive = len(routes) == 0 or visible_routes == 0 or failed_routes > 0 or not workspace_entered

report = {
    "summary": {
        "routesTraversed": len(routes),
        "visibleRoutes": visible_routes,
        "verifiedRoutes": verified_routes,
        "failedOrIncompleteRoutes": failed_routes,
        "nestedEditorsInspected": nested_editors_inspected,
        "totalBrowserFindings": len(all_findings),
        "violations": len(violations),
        "manualReviews": len(reviews),
        "pageErrors": len(errors),
        "loginGatePassed": login_gate_passed,
        "loginGateError": login_gate_error,
        "workspaceEnteredFromHome": workspace_entered,
        "homeGateInfo": home_gate_info,
        "engineOptionsSetup": engine_setup_info,
        "inconclusive": inconclusive,
        "coverageTotals": totals,
    },
    "viewport": contract.get("viewport"),
    "navDiagnostics": nav_diagnostics[:12],
    "routes": routes,
    "findings": all_findings,
    "pageErrors": errors,
}

out_path = root / "browser-report.json"
out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
print(
    f"Workspace entered: {workspace_entered} | Configurable cards setup: toggled={bool(engine_setup_info.get('toggledControls'))}, saved={engine_setup_info.get('saved')} | "
    f"Traversed {len(routes)} routes ({visible_routes} visible, {verified_routes} verified, "
    f"{failed_routes} failed/incomplete, {nested_editors_inspected} nested editors): "
    f"{len(violations)} violations · {len(reviews)} reviews · {len(errors)} JS errors · "
    f"inconclusive={inconclusive}"
)
if strict and (violations or errors or inconclusive):
    sys.exit(1)
