/**
 * COW-191 (M4) — render-blocking published theme stylesheet placement.
 *
 * Vite injects the compiled bundle's <link rel="stylesheet"> tags at the end of
 * <head> during its HTML transform. A static <link href="/api/theme.css"> in the
 * source HTML would therefore land *before* the bundled CSS and lose every
 * equal-specificity :root/.dark declaration to the hardcoded defaults.
 *
 * This helper is used by vite.config.ts as a post-order transformIndexHtml hook
 * so the effective published stylesheet is always the last stylesheet in <head>
 * — after the bundle, before the first paint — in both dev and production builds.
 */

export const PUBLISHED_THEME_HREF = "/api/theme.css";
export const PUBLISHED_THEME_LINK =
  '    <link rel="stylesheet" href="/api/theme.css" data-published-theme="true" />';

/** Guest app HTML entry points that consume the published tenant stylesheet. */
export const THEMED_HTML_ENTRIES = new Set(["/index.html", "/dashboard.html"]);

const EXISTING_LINK = /[ \t]*<link\b[^>]*data-published-theme="true"[^>]*>\s*/gi;

/** Ensure exactly one blocking published-theme link, positioned last in <head>. */
export function placePublishedThemeStylesheet(html) {
  const withoutExisting = html.replace(EXISTING_LINK, "");
  const closeHead = withoutExisting.toLowerCase().lastIndexOf("</head>");
  if (closeHead < 0) {
    throw new Error("Cannot place the published theme stylesheet: HTML has no </head>");
  }
  return `${withoutExisting.slice(0, closeHead)}${PUBLISHED_THEME_LINK}\n  ${withoutExisting.slice(closeHead)}`;
}

/** Vite plugin factory shared by the booking app's HTML entry points.
 * Test fixtures and other HTML pages never receive the link (no Worker required). */
export function publishedThemeStylesheetPlugin() {
  return {
    name: "published-theme-stylesheet",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const path = (ctx?.path || "").split("?")[0];
        if (!THEMED_HTML_ENTRIES.has(path)) return html;
        return placePublishedThemeStylesheet(html);
      },
    },
    configureServer(server) {
      // Worker-managed dev (pnpm run dev / dev:worker) serves /api/theme.css
      // itself. Only standalone Vite dev servers (component fixtures and unit
      // browser tests) need the baseline fallback to avoid a blocking 404.
      if (process.env.UC_CF_PROJECT === "booking") return;
      return () => {
        server.middlewares.use((req, res, next) => {
          if ((req.url || "").split("?")[0] !== PUBLISHED_THEME_HREF) return next();
          res.setHeader("Content-Type", "text/css; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("x-theme-source", "default");
          res.end(
            "/* Vite dev fallback: baseline theme_default tokens are in src/styles/index.css */\n",
          );
        });
      };
    },
  };
}
