import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { buildImageUrl, DEFAULT_IMAGE_CONFIG } from "../src/lib/imageConfig.ts";
import { createWorkerSession, TOKENS, BASE_URL } from "./lib/apiRouteAudit.mjs";

test("image settings migration preserves existing overrides and provisions neutral defaults", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const file of readdirSync(new URL("../migration-history/0001-0048", import.meta.url)).filter(name => name.endsWith(".sql")).sort()) {
      if (file === "0036_seed_tenant_image_settings.sql") {
        db.exec("INSERT INTO tenants(id,slug,name) VALUES ('urban-cowboy','urban-cowboy','Urban Cowboy')");
      }
      db.exec(readFileSync(new URL(`../migration-history/0001-0048/${file}`, import.meta.url), "utf8"));
    }
    db.exec("INSERT INTO tenants(id,slug,name) VALUES ('new-tenant','new-tenant','New Tenant')");
    const settings = (tenant: string) => Object.fromEntries(db.prepare(
      "SELECT setting_key, value FROM app_settings WHERE tenant_id=? AND setting_key LIKE 'images.%'"
    ).all(tenant).map(row => [row.setting_key, JSON.parse(String(row.value))]));
    assert.equal(settings("urban-cowboy")["images.provider"], "squarespace");
    assert.equal(settings("urban-cowboy")["images.storage_provider"], "squarespace");
    assert.deepEqual(settings("new-tenant"), {
      "images.provider": "none", "images.storage_provider": "none",
      "images.quality": 80, "images.widths": [300, 500, 750, 1000, 1500],
      "images.cloudinary_cloud_name": "",
    });
    assert.equal(DEFAULT_IMAGE_CONFIG.provider, "none");
    assert.equal(DEFAULT_IMAGE_CONFIG.storageProvider, "none");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("real Worker reads back edited image settings for guest and authenticated admin without cross-tenant leakage", async () => {
  const session = await createWorkerSession();
  const request = (path: string, init?: RequestInit) => session.fetch(new Request(BASE_URL + path, init));
  const guestPath = "/api/engine-options/flags?include=image-config";
  const adminPath = guestPath + "&scope=admin";
  const auth = { "cf-access-jwt-assertion": TOKENS.admin!, "content-type": "application/json" };
  try {
    const id = session.db.prepare("SELECT id FROM app_settings WHERE tenant_id='urban-cowboy' AND setting_key='images.provider'").get()!.id;
    const saved = await request(`/api/admin/app-settings/${id}`, {
      method: "PATCH", headers: auth, body: JSON.stringify({
        settingKey: "images.provider", groupName: "images", portalName: "Image delivery provider",
        description: null, valueType: "string", defaultValue: "none", value: "squarespace",
        enabled: true, isGlobal: true, targetTable: null, targetId: null, locationIds: [],
      }),
    });
    assert.equal(saved.status, 200, await saved.text());
    assert.equal(session.db.prepare("SELECT value FROM app_settings WHERE id=?").get(id)!.value, '"squarespace"');

    const guest = await request(guestPath);
    assert.equal(guest.status, 200);
    const config = (await guest.json()).imageConfig;
    assert.equal(config.provider, "squarespace");
    assert.equal(config.storageProvider, "squarespace");
    assert.equal(buildImageUrl("https://images.squarespace-cdn.com/content/photo.jpg", 500, config).transformed, true);
    assert.equal(buildImageUrl("https://images.squarespace-cdn.com/content/icon.svg", 500, config).transformed, false);

    const admin = await request(adminPath, { headers: auth });
    assert.equal(admin.status, 200);
    assert.deepEqual((await admin.json()).imageConfig, config);
    assert.equal((await request(adminPath)).status, 401);
    assert.equal((await request(adminPath + "&tenant=other-tenant", { headers: auth })).status, 403);
    assert.deepEqual((await (await request(guestPath + "&tenant=other-tenant")).json()).imageConfig, config);
    assert.equal(session.db.prepare("SELECT value FROM app_settings WHERE tenant_id='other-tenant' AND setting_key='images.provider'").get()!.value, '"none"');

    session.db.prepare("UPDATE app_settings SET enabled=0 WHERE id=?").run(id);
    assert.equal((await (await request(guestPath)).json()).imageConfig.provider, "none");
  } finally { session.close(); }
});
