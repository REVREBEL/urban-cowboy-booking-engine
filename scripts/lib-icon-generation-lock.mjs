import { hostname } from "node:os";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function acquireIconGenerationLock(root) {
  const lock = join(root, ".icons-generation.lock");
  const ownerFile = join(lock, "owner.json");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(lock);
      writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, host: hostname(), startedAt: Date.now() }), { flag: "wx" });
      return () => rmSync(lock, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      let owner;
      try { owner = JSON.parse(readFileSync(ownerFile, "utf8")); } catch { owner = null; }
      const age = Date.now() - (Number(owner?.startedAt) || 0);
      let stale = age > 60 * 60 * 1000;
      if (owner?.host === hostname() && Number.isInteger(owner.pid)) {
        try { process.kill(owner.pid, 0); stale = false; } catch (signalError) { stale = signalError.code === "ESRCH"; }
      }
      if (!stale) throw new Error(`Icon generation is already running (lock: ${lock})`);
      rmSync(lock, { recursive: true, force: true });
    }
  }
  throw new Error(`Could not recover icon generation lock: ${lock}`);
}
