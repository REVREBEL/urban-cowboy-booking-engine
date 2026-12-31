import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

// TypeScript is the single source of truth for all application aliases.
const { compilerOptions: { paths } } = JSON.parse(
  readFileSync(new URL("./tsconfig.json", import.meta.url), "utf8"),
) as { compilerOptions: { paths: Record<string, string[]> } };
const aliases = Object.entries(paths).sort(([a], [b]) => Number(a.endsWith("/*")) - Number(b.endsWith("/*"))).map(([name, [target]]) => {
  const wildcard = name.endsWith("/*");
  const replacement = fileURLToPath(new URL(target.replace(/\/\*$/, ""), import.meta.url));
  return { find: wildcard ? name.slice(0, -2) : new RegExp("^" + name.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&") + "$"), replacement };
});

// The booking UI is a static Vite app. The separate Worker owns the API.
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: { alias: aliases },
  build: { outDir: "dist", cssMinify: "esbuild", sourcemap: false },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target:
          process.env.VITE_API_PROXY_TARGET?.trim() ||
          `http://127.0.0.1:${process.env.UC_CF_DEV_PORT?.trim() || "8787"}`,
        changeOrigin: true,
      },
    },
  },
});
