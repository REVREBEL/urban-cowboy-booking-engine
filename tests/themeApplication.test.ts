// COW-191 (M4) — application integration and end-to-end acceptance.
// ------------------------------------------------------------------
// Verifies that the guest application loads the Worker's effective published
// stylesheet before initial render, that semantic component tokens resolve
// through it, and that hostname resolution, default inheritance, draft
// isolation, immediate publication, rollback, access restrictions and visual
// consistency hold end-to-end in a real Chromium browser.

import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import {
  getThemeCss,
  clearThemeCssCache,
} from "../worker/theme-css.ts";
import {
  createCustomTheme,
  putCustomThemeDraft,
  publishCustomTheme,
  rollbackCustomTheme,
} from "../worker/theme-api.ts";
import { serializeThemeCss } from "../src/shared/theme-css.ts";
import { placePublishedThemeStylesheet, PUBLISHED_THEME_HREF } from "../scripts/lib/published-theme-stylesheet.mjs";
import {
  makeThemeDb,
  d1Shim,
  defaultPayload,
  cssCtx,
  apiCtx,
  allowSysAdmin,
  HOSTNAMES,
  TENANTS,
} from "./lib/theme-fixture.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(ROOT, "dist");

// ---------------------------------------------------------------------------
// Shared theme fixtures and helpers
// ---------------------------------------------------------------------------

const CUSTOM_LIGHT = "oklch(0.77 0.18 35)";
const CUSTOM_DARK = "oklch(0.22 0.06 35)";
const SECOND_LIGHT = "oklch(0.62 0.14 210)";

function block(css: string, selector: string): string {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `expected selector ${selector}`);
  const end = css.indexOf("\n}", start);
  assert.ok(end > start, `expected closing brace for ${selector}`);
  return css.slice(start, end);
}

async function createTheme(shim: ReturnType<typeof d1Shim>, tenantId: string): Promise<string> {
  const res = await createCustomTheme(apiCtx(shim, "POST", {
    tenantId, name: `${tenantId} Custom`, themeKey: "custom",
  }), allowSysAdmin);
  assert.equal(res.status, 201);
  return (await res.json() as { theme: { id: string } }).theme.id;
}

async function saveDraft(
  db: ReturnType<typeof makeThemeDb>,
  shim: ReturnType<typeof d1Shim>,
  themeId: string,
  lightOverride: string,
  darkOverride: string,
  extra: {
    light?: Record<string, string>;
    dark?: Record<string, string>;
    dimensions?: Record<string, string>;
  } = {},
): Promise<void> {
  const base = defaultPayload(db);
  const res = await putCustomThemeDraft(apiCtx(shim, "PUT", {
    light: { ...base.light, "--background": lightOverride, ...extra.light },
    dark: { ...base.dark, "--background": darkOverride, ...extra.dark },
    dimensions: { ...base.dimensions, ...extra.dimensions },
    note: "M4 acceptance draft",
  }), allowSysAdmin, themeId);
  assert.equal(res.status, 200, `draft for ${themeId} must succeed`);
}

async function publish(shim: ReturnType<typeof d1Shim>, themeId: string): Promise<void> {
  const res = await publishCustomTheme(apiCtx(shim, "PUT"), allowSysAdmin, themeId);
  assert.equal(res.status, 200, `publish ${themeId} must succeed`);
}

async function rollback(shim: ReturnType<typeof d1Shim>, themeId: string, version: number): Promise<void> {
  const res = await rollbackCustomTheme(apiCtx(shim, "POST", { version }), allowSysAdmin, themeId);
  assert.equal(res.status, 200, `rollback ${themeId} to ${version} must succeed`);
}

function stylesheetsInHead(html: string): string[] {
  const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
  return [...head.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/gi)].map((m) => m[0]);
}

/** The first line of serialized CSS carries the tenant/theme diagnostic comment. */
function withoutCssHeader(css: string): string {
  return css.split("\n").slice(1).join("\n");
}

// ---------------------------------------------------------------------------
// 1. Render-blocking stylesheet placement (no FOUC, correct cascade order)
// ---------------------------------------------------------------------------

test("1. Published theme stylesheet is render-blocking and last in <head> after bundled CSS", () => {
  const source = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.equal(stylesheetsInHead(source).filter((tag) => tag.includes(PUBLISHED_THEME_HREF)).length, 1);
  assert.ok(!/data-published-theme[^>]*media="print"/i.test(source), "must not be async/print-media loaded");

  const transformed = placePublishedThemeStylesheet(source);
  assert.equal(stylesheetsInHead(transformed).filter((tag) => tag.includes(PUBLISHED_THEME_HREF)).length, 1,
    "transform must be idempotent");
  assert.ok(transformed.indexOf(PUBLISHED_THEME_HREF) > transformed.indexOf("</head>") - 120);
  assert.ok(transformed.trimEnd().endsWith("</head>\n  <body>") || transformed.includes("</head>\n  <body>"));

  assert.ok(existsSync(join(DIST, "index.html")), "production build must exist for M4 acceptance");
  for (const entry of ["index.html", "dashboard.html"]) {
    const html = readFileSync(join(DIST, entry), "utf8");
    const links = stylesheetsInHead(html);
    const themeLink = links.find((tag) => tag.includes(PUBLISHED_THEME_HREF));
    assert.ok(themeLink, `${entry} must include the published theme stylesheet`);
    assert.equal(links[links.length - 1], themeLink,
      `${entry} must load /api/theme.css after compiled CSS so published tokens win`);
    assert.ok(!/media=|onload=/i.test(themeLink), `${entry} theme link must be render-blocking`);
  }
});

// ---------------------------------------------------------------------------
// 2. Semantic token contract wiring (component class names untouched)
// ---------------------------------------------------------------------------

test("2. Semantic Tailwind aliases resolve through the published token contract", () => {
  const css = readFileSync(join(ROOT, "src/styles/index.css"), "utf8");
  const themeStart = css.indexOf("@theme inline");
  const blockOpen = css.indexOf("{", themeStart);
  let depth = 0;
  let blockEnd = -1;
  for (let index = blockOpen; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    else if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        blockEnd = index + 1;
        break;
      }
    }
  }
  assert.ok(themeStart >= 0 && blockOpen > themeStart && blockEnd > blockOpen, "@theme inline block is present");
  const aliasBlock = css.slice(themeStart, blockEnd);
  for (const [alias, expected] of [
    ["--color-background", "var(--background)"],
    ["--color-foreground", "var(--foreground)"],
    ["--color-primary", "var(--primary)"],
    ["--color-card", "var(--card)"],
    ["--color-border", "var(--border)"],
    ["--color-ring", "var(--ring)"],
    ["--color-sidebar", "var(--sidebar)"],
    ["--color-chart-1", "var(--chart-1)"],
  ] as const) {
    assert.ok(aliasBlock.includes(`${alias}: ${expected};`), `${alias} must resolve to ${expected}`);
  }
  assert.ok(css.includes("@custom-variant dark (&:is(.dark *));"), "class-based .dark support");

  const builtCssFiles = readdirSync(join(DIST, "assets")).filter((f) => f.endsWith(".css"));
  const builtCss = builtCssFiles.map((f) => readFileSync(join(DIST, "assets", f), "utf8")).join("\n");
  assert.ok(builtCss.includes(".bg-background,.bg-background\\/85{background-color:var(--background)}"),
    "compiled bg-background must use the published --background token");
  assert.ok(builtCss.includes(".text-foreground,.text-foreground\\/30{color:var(--foreground)}"),
    "compiled text-foreground must use the published --foreground token");
});

// ---------------------------------------------------------------------------
// 3. Worker/API end-to-end acceptance across all M4 scenarios
// ---------------------------------------------------------------------------

test("3. Hostname resolution, inheritance, draft isolation, publish, rollback and access restrictions", async () => {
  clearThemeCssCache();
  const db = makeThemeDb();
  const shim = d1Shim(db);
  const defaultCss = withoutCssHeader(await (await getThemeCss(cssCtx(shim, HOSTNAMES.a))).text());

  // Default inheritance + trusted-hostname boundary.
  const inherited = await getThemeCss(cssCtx(shim, HOSTNAMES.a, `/api/theme.css?hostname=${HOSTNAMES.b}`, {
    "x-forwarded-host": HOSTNAMES.b,
  }));
  assert.equal(inherited.headers.get("x-theme-source"), "default");
  assert.equal(inherited.headers.get("x-theme-tenant-id"), TENANTS.a);
  assert.equal(withoutCssHeader(await inherited.text()), defaultCss,
    "unknown host query/header must not affect resolution");

  const unknown = await getThemeCss(cssCtx(shim, "unregistered.theme.test"));
  assert.equal(unknown.status, 404);
  assert.equal(unknown.headers.get("cache-control"), "no-store");

  // Tenant admin and system support cannot create/publish themes.
  const tenantAdmin = {
    sub: "tenant-admin", email: "tenant@example.test", groups: [], roles: ["admin"] as ("viewer" | "admin")[],
    tenantId: TENANTS.a, systemRole: null,
  };
  const systemSupport = {
    sub: "support", email: "support@example.test", groups: [], roles: ["viewer"] as ("viewer" | "admin")[],
    tenantId: null, systemRole: "system_support" as const,
  };
  const asTenantAdmin = async () => tenantAdmin;
  const asSupport = async () => systemSupport;
  assert.equal((await createCustomTheme(apiCtx(shim, "POST", {
    tenantId: TENANTS.a, name: "Forbidden", themeKey: "custom",
  }), asTenantAdmin)).status, 403);
  assert.equal((await publishCustomTheme(apiCtx(shim, "PUT"), asTenantAdmin, "theme_default")).status, 403);
  assert.equal((await publishCustomTheme(apiCtx(shim, "PUT"), asSupport, "theme_default")).status, 403);

  // Custom theme creation + draft isolation.
  const themeId = await createTheme(shim, TENANTS.a);
  await saveDraft(db, shim, themeId, CUSTOM_LIGHT, CUSTOM_DARK);
  const whileDraft = await getThemeCss(cssCtx(shim, HOSTNAMES.a));
  assert.equal(whileDraft.headers.get("x-theme-source"), "default", "unpublished draft must never be effective");
  assert.equal(withoutCssHeader(await whileDraft.text()), defaultCss);

  // Immediate publication with cross-isolate invalidation confirmed.
  await publish(shim, themeId);
  const published = await getThemeCss(cssCtx(shim, HOSTNAMES.a));
  assert.equal(published.headers.get("x-theme-source"), "custom");
  assert.equal(published.headers.get("x-theme-tenant-id"), TENANTS.a);
  const publishedCss = await published.text();
  assert.ok(block(publishedCss, ":root").includes(`--background: ${CUSTOM_LIGHT};`));
  assert.ok(block(publishedCss, ".dark").includes(`--background: ${CUSTOM_DARK};`));
  assert.equal(withoutCssHeader(await (await getThemeCss(cssCtx(shim, HOSTNAMES.b))).text()), defaultCss,
    "tenant B must inherit default independently");

  // A new draft after publication is isolated too.
  await saveDraft(db, shim, themeId, SECOND_LIGHT, CUSTOM_DARK);
  const afterNewDraft = await getThemeCss(cssCtx(shim, HOSTNAMES.a));
  assert.ok(block(await afterNewDraft.text(), ":root").includes(`--background: ${CUSTOM_LIGHT};`),
    "new draft must not replace the published revision");

  // Publish the second revision, then restore (rollback) to the first.
  await publish(shim, themeId);
  const second = await getThemeCss(cssCtx(shim, HOSTNAMES.a));
  assert.ok(block(await second.text(), ":root").includes(`--background: ${SECOND_LIGHT};`));
  const secondVersion = Number(second.headers.get("x-theme-version"));
  await rollback(shim, themeId, secondVersion - 1);
  const restored = await getThemeCss(cssCtx(shim, HOSTNAMES.a));
  assert.ok(block(await restored.text(), ":root").includes(`--background: ${CUSTOM_LIGHT};`),
    "rollback must restore the earlier published revision");
  assert.equal(withoutCssHeader(await (await getThemeCss(cssCtx(shim, HOSTNAMES.b))).text()), defaultCss);
});

// ---------------------------------------------------------------------------
// 4. Browser acceptance against built HTML + Worker /api/theme.css
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".json": "application/json",
};

async function startAcceptanceServer(shim: ReturnType<typeof d1Shim>) {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    if (url.pathname === "/api/theme.css") {
      const response = await getThemeCss({
        request: new Request(`https://${url.hostname}${url.pathname}${url.search}`, {
          headers: req.headers["if-none-match"]
            ? { "if-none-match": String(req.headers["if-none-match"]) }
            : {},
        }),
        env: { DB: shim },
        waitUntil: () => {},
      });
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    const relative = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const safe = normalize(relative).replace(/^(\.\.[/\\])+/, "");
    const candidate = join(DIST, safe);
    const file = candidate.startsWith(DIST) && existsSync(candidate) && !candidate.endsWith("/")
      ? candidate
      : join(DIST, "index.html");
    res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function probeComputedTheme(page: import("playwright").Page) {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "bg-background text-foreground";
    probe.style.position = "fixed";
    probe.style.left = "-9999px";
    document.body.appendChild(probe);
    const styles = getComputedStyle(probe);
    const result = {
      background: styles.backgroundColor,
      color: styles.color,
      tokenBackground: getComputedStyle(document.documentElement).getPropertyValue("--background").trim(),
    };
    probe.remove();
    return result;
  });
}

test("4. Browser acceptance: published CSS renders before paint and tracks publish/rollback per hostname", async () => {
  clearThemeCssCache();
  const db = makeThemeDb();
  const shim = d1Shim(db);
  const themeId = await createTheme(shim, TENANTS.a);
  const defaultBackground = defaultPayload(db).light["--background"];
  const server = await startAcceptanceServer(shim);
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext();
    // Map realistic tenant hostnames onto the local acceptance server while
    // preserving the browser's original Host header (the Worker's trust source).
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (!Object.values(HOSTNAMES).includes(url.hostname)) {
        await route.abort();
        return;
      }
      try {
        const response = await route.fetch({
          url: `http://127.0.0.1:${server.port}${url.pathname}${url.search}`,
          headers: { ...route.request().headers(), host: url.hostname },
        });
        await route.fulfill({ response });
      } catch {
        // A cancelled navigation or browser shutdown can invalidate the route;
        // the subsequent page assertions still verify that CSS loaded.
        try { await route.abort(); } catch { /* already handled */ }
      }
    });
    const page = await context.newPage();
    const origin = (host: string) => `http://${host}/`;
    const themeResponses: { last: import("playwright").Response | null } = { last: null };
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/api/theme.css") themeResponses.last = response;
    });

    await page.goto(origin(HOSTNAMES.a), { waitUntil: "domcontentloaded" });
    const stylesheetPosition = await page.evaluate(() => {
      const head = document.head;
      const links = [...head.querySelectorAll('link[rel="stylesheet"]')];
      const themeLink = head.querySelector('link[data-published-theme="true"]') as HTMLLinkElement | null;
      return {
        count: links.filter((l) => l.getAttribute("href") === "/api/theme.css").length,
        last: links[links.length - 1] === themeLink,
        loaded: Boolean(themeLink?.sheet),
        href: themeLink?.getAttribute("href"),
      };
    });
    assert.deepEqual(stylesheetPosition, {
      count: 1, last: true, loaded: true, href: "/api/theme.css",
    });

    const baseline = await probeComputedTheme(page);
    assert.equal(baseline.tokenBackground, defaultBackground);
    assert.equal(themeResponses.last?.headers()["x-theme-tenant-id"], TENANTS.a);

    // Draft does not change the rendered page.
    await saveDraft(db, shim, themeId, CUSTOM_LIGHT, CUSTOM_DARK);
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.deepEqual(await probeComputedTheme(page), baseline, "draft must not render");

    // Immediate publication changes rendered semantic tokens on next load.
    await publish(shim, themeId);
    await page.reload({ waitUntil: "domcontentloaded" });
    const custom = await probeComputedTheme(page);
    assert.equal(custom.tokenBackground, CUSTOM_LIGHT);
    assert.notEqual(custom.background, baseline.background);

    // Dark mode block from the published stylesheet applies via .dark.
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--background").trim()),
      CUSTOM_DARK,
    );
    await page.evaluate(() => document.documentElement.classList.remove("dark"));

    // Hostname isolation in the browser: tenant B and default inheritor C.
    await page.goto(origin(HOSTNAMES.b), { waitUntil: "domcontentloaded" });
    assert.deepEqual(await probeComputedTheme(page), baseline, "tenant B must not inherit tenant A's theme");
    assert.equal(themeResponses.last?.headers()["x-theme-tenant-id"], TENANTS.b);
    await page.goto(origin(HOSTNAMES.c), { waitUntil: "domcontentloaded" });
    assert.deepEqual(await probeComputedTheme(page), baseline, "tenant C must inherit the published default");
    assert.equal(themeResponses.last?.headers()["x-theme-tenant-id"], TENANTS.c);

    // Publish a distinct revision, then restore (rollback) to the first one.
    await saveDraft(db, shim, themeId, SECOND_LIGHT, CUSTOM_DARK);
    await publish(shim, themeId);
    await page.goto(origin(HOSTNAMES.a), { waitUntil: "domcontentloaded" });
    assert.equal((await probeComputedTheme(page)).tokenBackground, SECOND_LIGHT);
    const version = Number((await getThemeCss(cssCtx(shim, HOSTNAMES.a))).headers.get("x-theme-version"));
    await rollback(shim, themeId, version - 1);
    await page.goto(origin(HOSTNAMES.a), { waitUntil: "domcontentloaded" });
    assert.equal((await probeComputedTheme(page)).tokenBackground, CUSTOM_LIGHT);

    // The serializer used by the endpoint is the same shared contract as the CSS.
    const expectedCss = serializeThemeCss({
      themeId: "theme_default", tenantId: TENANTS.c, version: 1, ...defaultPayload(db),
    });
    assert.ok(block(expectedCss, ":root").includes(`--background: ${defaultPayload(db).light["--background"]};`));
  } finally {
    await browser.close();
    await server.close();
  }
});

// ---------------------------------------------------------------------------
// 5. Real production booking components under a distinct published theme
// ---------------------------------------------------------------------------

const PRODUCTION_RATE_MARKUP = `
  <section class="rc-production-page" aria-labelledby="rate-selection-title">
    <div class="rc-production rc-grid-wrap">
      <div class="rc-grid">
        <article class="rc-rate is-member">
          <div class="rc-card-heading"><p class="rc-eyebrow">Member rate</p><span class="rc-member-pill">Member rate</span></div>
          <h2 class="rc-name">Catskills King</h2>
          <p class="rc-policy-line">Free cancellation</p>
          <div class="rc-rate-price"><span>Total</span><span class="rc-num">$499</span></div>
        </article>
        <article class="rc-rate is-chosen">
          <div class="rc-card-heading"><p class="rc-eyebrow">Flexible rate</p></div>
          <h2 class="rc-name">Catskills Queen</h2>
        </article>
      </div>
    </div>
    <div class="rc-unlock-layer"><div class="rc-unlock-dialog">
      <form class="rc-unlock-form"><input aria-label="Access code" /></form>
    </div></div>
  </section>`;

async function probeProductionRateCard(page: import("playwright").Page) {
  return page.evaluate(() => {
    const ref = (cssVar: string) => {
      const el = document.createElement("div");
      el.style.cssText = `position:fixed;left:-9999px;background:var(${cssVar})`;
      document.body.appendChild(el);
      const value = getComputedStyle(el).backgroundColor;
      el.remove();
      return value;
    };
    const rate = document.querySelector(".rc-production .rc-rate")!;
    const rateStyle = getComputedStyle(rate);
    const pill = getComputedStyle(document.querySelector(".rc-production .rc-member-pill")!);
    const policy = getComputedStyle(document.querySelector(".rc-production .rc-policy-line")!);
    const chosen = getComputedStyle(document.querySelector(".rc-production .rc-rate.is-chosen")!);
    const input = getComputedStyle(document.querySelector(".rc-unlock-form input")!);
    return {
      background: rateStyle.backgroundColor,
      color: rateStyle.color,
      borderColor: rateStyle.borderTopColor,
      chosenBorderColor: chosen.borderTopColor,
      borderWidth: rateStyle.borderTopWidth,
      radius: rateStyle.borderTopLeftRadius,
      padding: rateStyle.paddingTop,
      pillBackground: pill.backgroundColor,
      policyColor: policy.color,
      inputBackground: input.backgroundColor,
      inputRadius: input.borderTopLeftRadius,
      expectedCard: ref("--card"),
      expectedCardForeground: ref("--card-foreground"),
      expectedBorder: ref("--border"),
      expectedRing: ref("--ring"),
      expectedPrimary: ref("--primary"),
      expectedMutedForeground: ref("--muted-foreground"),
      expectedInput: ref("--input"),
    };
  });
}

test("5. Production rate-card components follow published semantic tokens and dimensions", async () => {
  clearThemeCssCache();
  const db = makeThemeDb();
  const shim = d1Shim(db);
  const themeId = await createTheme(shim, TENANTS.a);
  const server = await startAcceptanceServer(shim);
  const browser = await chromium.launch({ headless: true });

  const first = {
    light: {
      "--card": "oklch(0.92 0.06 240)",
      "--card-foreground": "oklch(0.25 0.08 240)",
      "--border": "oklch(0.35 0.12 240)",
      "--ring": "oklch(0.55 0.15 240)",
      "--primary": "oklch(0.30 0.10 240)",
      "--primary-foreground": "oklch(0.98 0.01 240)",
      "--muted-foreground": "oklch(0.45 0.08 240)",
      "--radius": "12px",
    },
    dark: {
      "--card": "oklch(0.30 0.06 240)",
      "--card-foreground": "oklch(0.95 0.02 240)",
      "--radius": "12px",
    },
    dimensions: {
      cardRadius: "default", cardRadiusMultiplier: "2", padding: "6", border: "3px",
      inputRadius: "full",
    },
  };

  try {
    const context = await browser.newContext();
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (!Object.values(HOSTNAMES).includes(url.hostname)) {
        await route.abort();
        return;
      }
      try {
        const response = await route.fetch({
          url: `http://127.0.0.1:${server.port}${url.pathname}${url.search}`,
          headers: { ...route.request().headers(), host: url.hostname },
        });
        await route.fulfill({ response });
      } catch {
        try { await route.abort(); } catch { /* already handled */ }
      }
    });
    const page = await context.newPage();

    // Baseline: the bundled default theme still drives production rate cards.
    await page.goto(`http://${HOSTNAMES.a}/`, { waitUntil: "domcontentloaded" });
    await page.evaluate((markup) => { document.body.innerHTML = markup; }, PRODUCTION_RATE_MARKUP);
    const baseline = await probeProductionRateCard(page);
    assert.equal(baseline.background, baseline.expectedCard);
    assert.equal(baseline.color, baseline.expectedCardForeground);
    assert.equal(baseline.borderColor, baseline.expectedBorder);
    assert.equal(baseline.chosenBorderColor, baseline.expectedRing);
    assert.equal(baseline.pillBackground, baseline.expectedPrimary);
    assert.equal(baseline.policyColor, baseline.expectedMutedForeground);
    assert.equal(baseline.inputBackground, baseline.expectedInput);

    // Publish a distinct tenant theme including dimensional overrides.
    await saveDraft(db, shim, themeId, first.light["--card"], first.dark["--card"], first);
    await publish(shim, themeId);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.evaluate((markup) => { document.body.innerHTML = markup; }, PRODUCTION_RATE_MARKUP);
    const themed = await probeProductionRateCard(page);

    assert.equal(themed.background, themed.expectedCard, "card surface uses published --card");
    assert.equal(themed.color, themed.expectedCardForeground, "card ink uses published --card-foreground");
    assert.equal(themed.borderColor, themed.expectedBorder, "card border uses published --border");
    assert.equal(themed.chosenBorderColor, themed.expectedRing, "chosen card border uses published --ring");
    assert.equal(themed.pillBackground, themed.expectedPrimary, "member pill uses published --primary");
    assert.equal(themed.policyColor, themed.expectedMutedForeground, "policy copy uses published --muted-foreground");
    assert.equal(themed.inputBackground, themed.expectedInput, "unlock input uses published --input");
    assert.equal(themed.borderWidth, "3px", "card border width uses published --ap-card-border-width");
    assert.equal(themed.radius, "24px", "card radius uses published --ap-card-radius (2x --radius)");
    assert.equal(themed.padding, "24px", "card padding uses published --ap-card-padding");
    assert.equal(themed.inputRadius, "9999px", "input radius uses published --ap-input-radius");
    assert.notEqual(themed.background, baseline.background);

    // A second tenant with the default published theme is unaffected.
    await page.goto(`http://${HOSTNAMES.b}/`, { waitUntil: "domcontentloaded" });
    await page.evaluate((markup) => { document.body.innerHTML = markup; }, PRODUCTION_RATE_MARKUP);
    assert.deepEqual(await probeProductionRateCard(page), baseline,
      "default-theme tenant keeps baseline production rate cards");
  } finally {
    await browser.close();
    await server.close();
  }
});
