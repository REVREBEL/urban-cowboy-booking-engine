import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

// Derive Vite aliases from the same configuration used by TypeScript.
const { compilerOptions: { paths } } = JSON.parse(
  readFileSync(new URL("./tsconfig.json", import.meta.url), "utf8"),
) as { compilerOptions: { paths: Record<string, string[]> } };
const aliases = Object.fromEntries(
  Object.entries(paths)
    .filter(([name]) => name.endsWith("/*"))
    .map(([name, [target]]) => [
      name.slice(0, -2),
      fileURLToPath(new URL(target.replace(/\/\*$/, ""), import.meta.url)),
    ]),
);


// The browser build is a static multi-page Vite app. Webflow Cloud wraps the
// project in its own SSR build, so HTML entry points must only be registered
// for the normal client/static build.
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [tailwindcss(), react(), ...(process.env.UC_CF_PROJECT === "booking" ? [cloudflare()] : [])],
  resolve: {
    alias: aliases,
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
