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

INSPECT_JS = r"""(ctx) => {
  const { navPath, contract, fileName } = ctx;
  const findings = [];
  const main = document.querySelector('.main') || document.body;

  const isVisible = (el) => {
    if (!el || el.hidden) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };

  const describeEl = (el) => {
    if (!el) return '';
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + el.id : '';
    const cls = [...el.classList].slice(0, 3).map(c => '.' + c).join('');
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 42);
    return `${tag}${id}${cls}${txt ? ' ("' + txt + '")' : ''}`;
  };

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
  // Detects multi-segment path headers ("A / B / C" or ".eyebrow" / nav[aria-label*="Breadcrumb"])
  // and verifies clickable parent links + non-clickable current leaf.
  const crumbCandidates = [
    ...main.querySelectorAll('nav[aria-label*="readcrumb" i], .breadcrumb, .breadcrumbs, .eyebrow')
  ].filter(isVisible);

  // Also catch plain-text multi-slash path lines near the top of .main (e.g. "Content management / Events / Sample evening event")
  const mainRect = main.getBoundingClientRect();
  for (const el of main.querySelectorAll('p, div, span')) {
    if (!isVisible(el) || crumbCandidates.includes(el)) continue;
    if (el.children.length > 4) continue;
    const r = el.getBoundingClientRect();
    if (r.top - mainRect.top > 180) continue;
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const parts = txt.split(/\s*\/\s*/).filter(Boolean);
    if (parts.length >= 2 && txt.length < 140 && !txt.includes('http') && !/^\d{2}\s*\//.test(txt)) {
      if (!crumbCandidates.some(c => c.contains(el) || el.contains(c))) {
        crumbCandidates.push(el);
      }
    }
  }

  for (const bc of crumbCandidates) {
    const txt = (bc.textContent || '').replace(/\s+/g, ' ').trim();
    const segments = txt.split(/\s*(?:\/|›|»)\s*/).filter(Boolean);
    if (segments.length < 2) continue;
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

  // 3. DS-003: Rendered Form Spacing — Sibling field-stack gaps & touching/overlapping control collisions
  const seenPairs = new Set();
  const fieldContainers = [...main.querySelectorAll('.admin-card, form, .admin-fields, .user-field-row')].filter(isVisible);

  for (const card of fieldContainers) {
    // (a) Check direct vertical stacks of .admin-field or conditional field wrappers inside cards/field-groups
    const fieldBlocks = [...card.querySelectorAll(':scope > .admin-field, :scope > div > .admin-field')].filter(isVisible);
    for (let i = 0; i < fieldBlocks.length - 1; i++) {
      const a = fieldBlocks[i];
      const b = fieldBlocks[i + 1];
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      // Only compare vertically stacked blocks whose horizontal ranges overlap
      const horizOverlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      if (horizOverlap <= 20 || rb.top < ra.bottom - 2) continue;
      const gap = Math.round((rb.top - ra.bottom) * 10) / 10;
      if (gap < contract.minFieldStackGapPx) {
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

    // (b) Check touching/colliding controls & labels inside cards (e.g. [Remove image] touching file input or Alt text label)
    const atoms = [
      ...card.querySelectorAll('input, select, textarea, button, label, .admin-field-label, .user-field-label')
    ].filter(el => isVisible(el) && !el.closest('.stepper, [data-component="number-stepper"], [data-component="shadcn-switch"]'));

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

        // Ignore elements on different parts of the page (> 40px apart)
        if (vGap > 40) continue;

        const isLabelToOwnControl =
          (first.el.matches('label, .admin-field-label, .user-field-label') &&
            first.el.closest('.admin-field, .user-field') &&
            first.el.closest('.admin-field, .user-field') === second.el.closest('.admin-field, .user-field'));

        if (isLabelToOwnControl) continue;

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

  // 4. DS-015: Action Bar Compliance (Publication / editor footer action groups)
  // Finds containers holding primary/publication action clusters (Save draft, Publish, Cancel, Delete, Preview)
  const actionLabels = new Set(['save draft', 'publish changes', 'publish', 'cancel', 'delete', 'preview', 'discard edits', 'save changes']);
  const actionButtons = [...main.querySelectorAll('button')].filter(b => {
    if (!isVisible(b)) return false;
    const t = (b.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return actionLabels.has(t);
  });

  const barMap = new Map();
  for (const btn of actionButtons) {
    // Group buttons by their nearest common action wrapper or parent container
    const parent = btn.closest('[data-action-bar], .action-bar, .admin-actions, .editor-actions, .form-actions') || btn.parentElement;
    if (!parent) continue;
    if (!barMap.has(parent)) barMap.set(parent, []);
    barMap.get(parent).push(btn);
  }

  for (const [bar, btns] of barMap.entries()) {
    if (btns.length < 2) continue;
    const labels = btns.map(b => (b.textContent || '').replace(/\s+/g, ' ').trim());
    // Must contain at least one commit/cancel/publish action to qualify as an editor action bar
    if (!labels.some(l => /save|publish|discard|cancel/i.test(l))) continue;

    const rects = btns.map(b => ({ label: (b.textContent || '').replace(/\s+/g, ' ').trim(), r: b.getBoundingClientRect() }));
    const minTop = Math.min(...rects.map(x => x.r.top));
    const maxTop = Math.max(...rects.map(x => x.r.top));
    const rowDelta = Math.round((maxTop - minTop) * 10) / 10;

    // Check if buttons wrapped or stacked vertically at 1440px desktop width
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
      // Check horizontal spacing between adjacent buttons on the same row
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

    // Also flag ad-hoc action containers that don't use an explicit shared action-bar class/attribute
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

  return {
    placeholder: hasPlaceholder,
    visible: isVisible(main),
    headings: [...main.querySelectorAll('h1, h2, h3')].filter(isVisible).map(e => e.textContent.trim()).slice(0, 5),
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
    ".collection-card",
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

    # Sign in automatically if a mock login screen gates the admin shell
    sign_in = page.locator("#mockSignIn")
    if sign_in.count() > 0 and sign_in.first.is_visible():
        sign_in.first.click()
        page.wait_for_timeout(200)

    nav_names = page.locator("[data-nav]").evaluate_all(
        "(els) => [...new Set(els.map(e => e.dataset.nav).filter(Boolean))]"
    )

    for name in nav_names:
        try:
            items = page.locator("[data-nav]").all()
            target = next(e for e in items if e.get_attribute("data-nav") == name)
            target.evaluate("(e) => e.click()")
            page.wait_for_timeout(120)

            top_data = page.evaluate(
                INSPECT_JS,
                {"navPath": name, "contract": contract, "fileName": file_path.name},
            )
            routes.append({"route": name, "level": "section", **{k: v for k, v in top_data.items() if k != "findings"}})
            all_findings.extend(top_data["findings"])

            # Level 2 traversal: open the first record editor / detail view inside this section if present
            opened_sub = None
            for sel in RECORD_OPEN_SELECTORS:
                loc = page.locator(f".main {sel}")
                if loc.count() > 0:
                    first_vis = next((el for el in loc.all() if el.is_visible()), None)
                    if first_vis:
                        label_hint = (first_vis.inner_text() or sel).strip().splitlines()[0][:40]
                        first_vis.evaluate("(e) => e.click()")
                        page.wait_for_timeout(140)
                        opened_sub = f"{name} -> {label_hint or 'Record editor'}"
                        break

            if opened_sub:
                sub_data = page.evaluate(
                    INSPECT_JS,
                    {"navPath": opened_sub, "contract": contract, "fileName": file_path.name},
                )
                routes.append({"route": opened_sub, "level": "record-editor", **{k: v for k, v in sub_data.items() if k != "findings"}})
                # Deduplicate identical findings already recorded on the parent section
                existing_keys = {(f["rule"], f["context"], f["actual"]) for f in all_findings}
                for f in sub_data["findings"]:
                    if (f["rule"], f["context"], f["actual"]) not in existing_keys:
                        all_findings.append(f)
                        existing_keys.add((f["rule"], f["context"], f["actual"]))
        except Exception as e:
            routes.append({"route": name, "error": str(e)})

    browser.close()

violations = [f for f in all_findings if f.get("status") == "violation"]
reviews = [f for f in all_findings if f.get("status") != "violation"]

report = {
    "summary": {
        "routesTraversed": len(routes),
        "totalBrowserFindings": len(all_findings),
        "violations": len(violations),
        "manualReviews": len(reviews),
        "pageErrors": len(errors),
    },
    "viewport": contract.get("viewport"),
    "routes": routes,
    "findings": all_findings,
    "pageErrors": errors,
}

out_path = root / "browser-report.json"
out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
print(
    f"Traversed {len(routes)} views ({len(nav_names)} top-level menus + record editors): "
    f"{len(violations)} rendered violations · {len(reviews)} review candidates · {len(errors)} JS errors"
)
if strict and (violations or errors):
    sys.exit(1)
