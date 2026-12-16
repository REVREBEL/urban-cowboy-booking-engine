import { createHash } from "node:crypto";
import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const projectRoot = join(fileURLToPath(new URL("../..", import.meta.url)));
const projectId = createHash("sha256").update(projectRoot).digest("hex").slice(0, 16);
const LOCK = process.env.UC_CF_DEPLOY_LOCK_PATH || join(tmpdir(), `urban-cowboy-cloudflare-deploy-${projectId}.lock`);
const OWNER = join(LOCK, "owner.json");
const LEASE_MS = 45 * 60 * 1000;

export function acquireDeployOutputLock() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(LOCK);
      writeFileSync(OWNER, JSON.stringify({ pid: process.pid, host: hostname(), startedAt: Date.now() }), { flag: "wx", mode: 0o600 });
      return () => rmSync(LOCK, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      let owner;
      try { owner = JSON.parse(readFileSync(OWNER, "utf8")); } catch { owner = null; }
      const age = Date.now() - (Number(owner?.startedAt) || 0);
      let stale = age > LEASE_MS;
      if (owner?.host === hostname() && Number.isInteger(owner.pid)) {
        try { process.kill(owner.pid, 0); stale = false; }
        catch (signalError) { stale = signalError.code === "ESRCH"; }
      }
      if (!stale) throw new Error(`Cloudflare deployment is already running (owner ${owner?.host || "unknown"}:${owner?.pid || "unknown"})`);
      rmSync(LOCK, { recursive: true, force: true });
    }
  }
  throw new Error("Could not recover the Cloudflare deployment lock");
}
