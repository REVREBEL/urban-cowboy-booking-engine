#!/usr/bin/env node
// Provision tenant-owned copies of the REVREBEL reference defaults.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertApprovedTarget, D1_TARGET } from "./lib/d1-target.mjs";
import { createD1Client } from "./lib/d1-rest.mjs";
const [id, name] = process.argv.slice(2);
if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id === "revrebel" || !name?.trim()) {
  throw new Error("Usage: node scripts/provision-tenant.mjs <tenant-slug> <tenant-name>");
}
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const tenant = quote(id);
const sql = [`INSERT INTO tenants(id,slug,name) VALUES(${tenant},${tenant},${quote(name.trim())}) ON CONFLICT(id) DO NOTHING;`];
for (const table of ["ref_event_status","ref_status","ref_recurrence_type","ref_socials"]) {
  sql.push(`INSERT INTO ${table}(tenant_id,code,name,sort_order,is_system_owned) SELECT ${tenant},code,name,sort_order,0 FROM ${table} WHERE tenant_id='revrebel' ON CONFLICT(tenant_id,code) DO NOTHING;`);
}
// Tenant-owned Local Insights reference catalogs include descriptions.
for (const table of ["ref_activity_distribution","ref_activity_categories","ref_activity_guest_types","ref_activity_best_fit","ref_activity_outreach_triggers"]) {
  sql.push(`INSERT INTO ${table}(tenant_id,code,name,description,sort_order,is_system_owned) SELECT ${tenant},code,name,description,sort_order,0 FROM ${table} WHERE tenant_id='revrebel' ON CONFLICT(tenant_id,code) DO NOTHING;`);
}
for(const [table,columns] of [
  ["amenity_feature_categories", "id,name,description,sort_order,active"],
  ["amenity_feature_types", "id,name,help_description,examples,sort_order,active"],
]) {
  sql.push(`INSERT INTO ${table}(tenant_id,${columns}) SELECT ${tenant},${columns} FROM ${table} WHERE tenant_id='revrebel' ON CONFLICT DO NOTHING;`);
}
// Copy reusable design catalogs in dependency order; never copy client content.
for (const [table, columns] of [
  ["ref_colors", "code,name,hex_value,active,sort_order"],
  ["ref_fonts", "code,name,css_family,source_uri,file_path,fallback_font_code,active"],
  ["ref_font_pairs", "code,name,primary_font_code,secondary_font_code"],
  ["ref_themes", "code,name,button_color_code,text_color_code,font_pair_code,accent_color_code,card_fill_color_code,button_style_code,border_style_code"],
]) {
  sql.push(`INSERT INTO ${table}(tenant_id,is_system_owned,${columns}) SELECT ${tenant},0,${columns} FROM ${table} WHERE tenant_id='revrebel' ON CONFLICT(tenant_id,code) DO NOTHING;`);
}
// Only the nine known non-secret tenant defaults are copied; no credentials or property bindings.
sql.push(`INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global)
SELECT lower(hex(randomblob(16))),${tenant},setting_key,group_name,portal_name,description,value_type,default_value,value,enabled,is_global
FROM app_settings WHERE tenant_id='revrebel' AND setting_key IN (
'images.storage_provider','images.provider','images.quality','images.widths','images.cloudinary_cloud_name',
'booking.configurable_rate_cards','booking.member_rates','booking.rate_geo_targeting','booking.visual_rate_product_card')
AND target_table IS NULL AND target_id IS NULL AND amenities_features_id IS NULL AND icon_id IS NULL
ON CONFLICT(tenant_id,setting_key) DO NOTHING;`);
if(process.argv.includes("--sql")) {
  console.log(sql.join("\n"));
  process.exit(0);
}
const { token } = assertApprovedTarget(new URL("../.env", import.meta.url));
const client = createD1Client(D1_TARGET, token);
if (!(await client.query("SELECT id FROM tenants WHERE id='revrebel'")).length) throw new Error("REVREBEL template tenant not found");
const existing = await client.query("SELECT id,slug FROM tenants WHERE id=? OR slug=?", [id,id]);
if (existing.some(row => row.id !== id || row.slug !== id)) throw new Error("Conflicting tenant identity");
const dir = mkdtempSync(join(tmpdir(),"tenant-provision-"));
try {
  const file = join(dir,"provision.sql");
  writeFileSync(file,sql.join("\n"),{mode:0o600});
  await client.importSql(file);
  console.log("Tenant provisioned:",id);
} finally { rmSync(dir,{recursive:true,force:true}); }
