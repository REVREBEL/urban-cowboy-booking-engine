/**
 * COW-191 (M4) — in-memory D1 fixture for application-level theme acceptance.
 * Replays migrations < 0033, seeds tenants, then applies 0033 verbatim.
 */

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { parseTokenMap } from "../../src/shared/theme-api.ts";

export const HOSTNAMES = {
  a: "a.theme.test",
  b: "b.theme.test",
  c: "c.theme.test",
};

export const TENANTS = {
  a: "urban-cowboy",
  b: "tenant-b",
  c: "tenant-c",
};

export function makeThemeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrationDir = fileURLToPath(new URL("../../migration-history/0001-0048", import.meta.url));
  const allFiles = readdirSync(migrationDir).filter((f) => f.endsWith(".sql")).sort();
  const cutoff = allFiles.indexOf("0033_add_sys_theme.sql");
  assert.ok(cutoff > 0, "0033 migration must exist after earlier migrations");
  for (const file of allFiles.slice(0, cutoff)) {
    db.exec(readFileSync(`${migrationDir}/${file}`, "utf8"));
  }

  const insertTenant = db.prepare("INSERT INTO tenants (id, slug, name) VALUES (?, ?, ?)");
  for (const tenant of Object.values(TENANTS)) {
    insertTenant.run(tenant, tenant, tenant);
  }

  db.exec(readFileSync(`${migrationDir}/0033_add_sys_theme.sql`, "utf8"));

  const insertHostname = db.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id) VALUES (?, ?)");
  insertHostname.run(HOSTNAMES.a, TENANTS.a);
  insertHostname.run(HOSTNAMES.b, TENANTS.b);
  insertHostname.run(HOSTNAMES.c, TENANTS.c);
  return db;
}

export function d1Shim(db) {
  let prepareCount = 0;
  return {
    get prepareCount() { return prepareCount; },
    resetPrepareCount() { prepareCount = 0; },
    prepare(sql) {
      let params = [];
      const changes = () => db.prepare("SELECT changes() AS n").get().n;
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values) { params = values; return this; },
        async all() { prepareCount++; return { results: db.prepare(sql).all(...params) }; },
        async first() { prepareCount++; return db.prepare(sql).get(...params) ?? null; },
        async run() {
          prepareCount++;
          db.prepare(sql).run(...params);
          return { success: true, meta: { changes: changes() } };
        },
      };
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => {
          prepareCount++;
          db.prepare(statement.sql).run(...statement.params);
          return { success: true, meta: { changes: (db.prepare("SELECT changes() AS n").get()).n } };
        });
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

export function defaultPayload(db) {
  const row = db.prepare(
    "SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = 'theme_default' AND version = 1",
  ).get();
  return {
    light: parseTokenMap(row.light_tokens_json),
    dark: parseTokenMap(row.dark_tokens_json),
    dimensions: parseTokenMap(row.dimensions_json),
  };
}

export function cssCtx(shim, hostname, url = "/api/theme.css", headers = {}) {
  return {
    request: new Request(`https://${hostname}${url}`, { headers }),
    env: { DB: shim },
    waitUntil: () => {},
  };
}

export function apiCtx(shim, method, body, hostname = "admin.theme.test") {
  return {
    request: body === undefined
      ? new Request(`https://${hostname}/api/${method}`, { method })
      : new Request(`https://${hostname}/api/${method}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    env: { DB: shim },
    waitUntil: () => {},
  };
}

export const principalSysAdmin = {
  sub: "sys-admin",
  email: "sys@example.test",
  groups: [],
  roles: ["admin"],
  tenantId: null,
  systemRole: "system_admin",
};

export const allowSysAdmin = async () => principalSysAdmin;
