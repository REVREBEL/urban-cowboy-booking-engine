// Direct D1 API transport for operations not available in cf (bulk import/export).
import { createHash } from "node:crypto";
import { createWriteStream, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as wait } from "node:timers/promises";
import { D1_TARGET, D1_STAGING_TARGET } from "./d1-target.mjs";

export function createD1Client(target, token, { fetchImpl = fetch, sleep = wait } = {}) {
  if (!token || ![D1_TARGET, D1_STAGING_TARGET].some(approved =>
    approved.accountId === target.accountId && approved.databaseId === target.databaseId)) {
    throw new Error("D1 request requires an approved database and account token");
  }
  const base = "https://api.cloudflare.com/client/v4/accounts/" + target.accountId + "/d1/database/" + target.databaseId;
  async function request(operation, body) {
    const response = await fetchImpl(base + "/" + operation, {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(120_000),
    });
    const data = await response.json();
    if (!response.ok || data.success !== true || !data.result) {
      throw new Error("D1 " + operation + " failed (HTTP " + response.status + ")");
    }
    return data.result;
  }
  async function poll(result, next) {
    for (let attempt = 0; attempt < 900; attempt++) {
      if (result.status === "complete") {
        if (result.success === false) throw new Error("D1 operation completed unsuccessfully");
        return result;
      }
      if (result.status !== "active" || typeof result.at_bookmark !== "string" || !result.at_bookmark) {
        throw new Error("D1 operation did not complete successfully");
      }
      await sleep(1000);
      result = await next(result.at_bookmark);
    }
    throw new Error("D1 operation polling timed out; verify remote status before retrying");
  }
  function signedUrl(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid signed D1 transfer URL");
    return url;
  }
  return {
    async query(sql, params) {
      const result = await request("query", params === undefined ? { sql } : { sql, params });
      if (!Array.isArray(result) || result.length === 0 ||
          result.some(set => set.success !== true || !Array.isArray(set.results))) {
        throw new Error("D1 query returned an unsuccessful or invalid result");
      }
      return result.flatMap(set => set.results);
    },
    async exportSql(destination) {
      const result = await poll(await request("export", { output_format: "polling" }),
        current_bookmark => request("export", { output_format: "polling", current_bookmark }));
      const response = await fetchImpl(signedUrl(result.result?.signed_url), {
        redirect: "error", signal: AbortSignal.timeout(300_000),
      });
      if (!response.ok || !response.body) throw new Error("D1 export download failed");
      const part = destination + ".partial";
      try {
        await pipeline(Readable.fromWeb(response.body), createWriteStream(part, { mode: 0o600, flags: "wx" }));
        if (statSync(part).size < 1000) throw new Error("D1 export is unexpectedly small");
        renameSync(part, destination);
      } finally {
        rmSync(part, { force: true });
      }
    },
    async executeSql(sql) {
      if (typeof sql !== "string" || !sql.trim()) throw new Error("D1 SQL input is empty");
      const result = await request("query", { sql });
      if (!Array.isArray(result) || result.length === 0 ||
          result.some(set => set.success !== true)) {
        throw new Error("D1 SQL execution returned an unsuccessful or invalid result");
      }
      return result;
    },
    async importSql(file) {
      const sql = readFileSync(file);
      const etag = createHash("md5").update(sql).digest("hex");
      const init = await request("import", { action: "init", etag });
      if (!init.filename || !init.upload_url) throw new Error("D1 import did not supply upload information");
      const upload = await fetchImpl(signedUrl(init.upload_url), {
        method: "PUT", body: sql, redirect: "error", signal: AbortSignal.timeout(300_000),
      });
      if (!upload.ok || upload.headers.get("etag")?.replaceAll('"', "") !== etag) {
        throw new Error("D1 import upload or checksum verification failed");
      }
      const ingest = await request("import", { action: "ingest", etag, filename: init.filename });
      await poll(ingest, current_bookmark => request("import", { action: "poll", current_bookmark }));
    },
  };
}
