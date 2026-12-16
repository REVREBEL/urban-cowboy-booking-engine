import { spawnSync } from "node:child_process";
const result = spawnSync("pnpm", ["exec", "vite", "--mode", "development", "--port", "8787", "--host", "127.0.0.1", "--strictPort", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, UC_CF_PROJECT: "booking", VITE_SHOW_API_DEBUGGER: "true" },
});
process.exit(result.status ?? 1);
