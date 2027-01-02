#!/usr/bin/env node
// Verifies authoritative D1 migration checksums and replays them into an in-memory
// SQLite database to confirm every table/view required by migrated Slice 01 routes exists.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const migrationsDir = resolve(repoRoot, "OLD/migrations");
const manifest = JSON.parse(readFileSync(resolve(migrationsDir, "manifest.json"), "utf8"));

const REQUIRED_OBJECTS = [
  "tenant_hostnames",
  "effective_custom_themes",
  "icons",
  "icon_locations",
  "app_settings",
  "locations",
  "location_publications",
  "content_items",
  "content_revisions",
  "media_placements",
  "media_assets",
  "media_assets_metadata",
  "media_versions",
  "content_sections",
  "content_section_items",
  "sys_app_copy",
  "sys_app_copy_groups",
  "app_copy",
  "app_copy_locations",
  "buildings",
  "room_type_group_buildings",
  "room_types",
  "room_type_publications",
  "room_type_reviews",
  "review_sources",
  "policy_assignments",
  "policies",
  "published_snapshots",
  "snapshot_pointers",
  "photo_hotspot_mappings",
  "media_version_fingerprints",
  "rates",
  "rate_cards",
  "rate_card_assignments",
  "ref_themes",
  "effective_app_copy",
  "effective_app_copy_locations",
  "extras",
  "location_extras",
  "editorial_entity_links",
  "media_placement_flags",
  "upgrades",
  "ref_geo_rules",
  "ref_geo_rule_regions",
  "app_settings_locations",
];

const db = new DatabaseSync(":memory:");
try {
  for (const migration of manifest.migrations) {
    const sqlBytes = readFileSync(resolve(migrationsDir, migration.file));
    const digest = createHash("sha256").update(sqlBytes).digest("hex");
    if (digest !== migration.sha256) {
      throw new Error(
        `Checksum mismatch for ${migration.file}: expected ${migration.sha256}, got ${digest}`,
      );
    }
    db.exec(sqlBytes.toString("utf8"));
  }

  for (const name of REQUIRED_OBJECTS) {
    const found = db
      .prepare("SELECT type FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?")
      .get(name);
    if (!found) {
      throw new Error(`Missing required D1 schema object after replay: ${name}`);
    }
  }
  console.log(
    `  ok  D1 migrations checksum-verified (${manifest.migrations.length} files) and ${REQUIRED_OBJECTS.length} Slice 01-05 schema objects present`,
  );
} finally {
  db.close();
}
