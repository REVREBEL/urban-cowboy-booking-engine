import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { fileURLToPath } from "url";
import { publishedThemeStylesheetPlugin } from "./scripts/lib/published-theme-stylesheet.mjs";

// The browser build is a static multi-page Vite app. Webflow Cloud wraps the
// project in its own SSR build, so HTML entry points must only be registered
// for the normal client/static build.
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [
    tailwindcss(),
    react(),
    publishedThemeStylesheetPlugin(),
    ...(process.env.UC_CF_PROJECT === "booking" ? [cloudflare()] : []),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@components": fileURLToPath(new URL("./src/components", import.meta.url)),
    },
  },
  build: {
    // Tailwind v4 custom at-rules can reach Vite 8 Lightning CSS minification.
    // Keep Tailwind compilation in @tailwindcss/vite and use esbuild for final CSS minification.
    cssMinify: "esbuild",
    outDir: "dist",
    sourcemap: false,
    ...(!isSsrBuild && process.env.UC_CF_PROJECT !== "booking" && {
      rollupOptions: {
        input: {
          main: "index.html",
          dashboard: "dashboard.html",
        },
      },
    }),
  },
  ...(process.env.UC_CF_PROJECT === "booking" && {
    environments: { client: { build: { rollupOptions: { input: { main: "index.html", dashboard: "dashboard.html" } } } } },
  }),
  server: {
    port: 5173,
    strictPort: false,
    proxy: process.env.UC_CF_PROJECT === "booking" ? undefined : {
      "/api": {
        target: `http://127.0.0.1:${process.env.UC_CF_DEV_PORT?.trim() || "8787"}`,
        changeOrigin: true,
      },
    },
  },
}));
