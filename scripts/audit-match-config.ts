#!/usr/bin/env node
/**
 * Audit the D1 room matching configuration.
 *
 *   node scripts/audit-match-config.ts --db <sqlite-file> [--apply-mappings] [--json]
 *
 * Without --apply-mappings the database is opened read-only. With it, missing
 * amenity mappings are filled from the canonical amenity registry first; this is
 * the post-import step for amenities that arrive after the schema migration.
 *
 * Exit codes: 0 complete, 1 configuration issues, 2 usage or database error.
 */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { MATCH_FEATURE_DEFINITIONS } from "../src/data/roomMatchFeatures.ts";
import {
  validateRoomMatchConfiguration,
  type RoomMatchConfiguration,
  type RoomMatchConfigurationIssue,
} from "../src/lib/roomMatchConfiguration.ts";

type Row = Record<string, any>;

function rows(db: DatabaseSync, sql: string, ...params: any[]): Row[] {
  return (db.prepare(sql).all(...params) as Row[]).map((row) => ({ ...row }));
}

function amenityIdByTenantAndName(db: DatabaseSync): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const row of rows(db, "SELECT tenant_id AS tenantId, id, name FROM amenities_features")) {
    if (!out.has(row.tenantId)) out.set(row.tenantId, new Map());
    out.get(row.tenantId)!.set(String(row.name).trim().toLowerCase(), row.id);
  }
  return out;
}

function expectedFeatureAmenities(db: DatabaseSync): NonNullable<RoomMatchConfiguration["expectedFeatureAmenities"]> {
  const amenities = amenityIdByTenantAndName(db);
  const out: { tenantId: string; featureKey: string; amenityId: string | null; source: string }[] = [];
  for (const definition of rows(db, "SELECT tenant_id AS tenantId, feature_key AS featureKey FROM match_feature_definitions")) {
    const canonical = MATCH_FEATURE_DEFINITIONS.find((entry) => entry.key === definition.featureKey);
    if (!canonical) continue;
    for (const name of canonical.amenityNames) {
      out.push({
        tenantId: definition.tenantId,
        featureKey: definition.featureKey,
        amenityId: amenities.get(definition.tenantId)?.get(name.trim().toLowerCase()) ?? null,
        source: name,
      });
    }
  }
  return out;
}

export function readMatchConfiguration(db: DatabaseSync): RoomMatchConfiguration {
  return {
    roomTypes: rows(db, "SELECT tenant_id AS tenantId, id AS roomTypeId FROM room_types"),
    profiles: rows(db, "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, profile_key AS profileKey, dog_policy AS dogPolicy, age_policy AS agePolicy FROM room_match_profiles"),
    partyScores: rows(db, "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, party_type AS partyType, score FROM room_match_party_scores"),
    interests: rows(db, "SELECT tenant_id AS tenantId, id AS interestId, scoring_basis AS scoringBasis FROM match_interests"),
    interestScores: rows(db, "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, interest_id AS interestId, score, priority, match_reason AS matchReason FROM room_match_interest_scores"),
    featureDefinitions: rows(db, "SELECT tenant_id AS tenantId, feature_key AS featureKey, evaluation_mode AS evaluationMode FROM match_feature_definitions"),
    features: rows(db, "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, feature_key AS featureKey, verified FROM room_match_features"),
    featureAmenities: rows(db, "SELECT tenant_id AS tenantId, feature_key AS featureKey, amenity_id AS amenityId FROM match_feature_amenities"),
    amenityIds: rows(db, "SELECT tenant_id AS tenantId, id AS amenityId FROM amenities_features"),
    expectedFeatureAmenities: expectedFeatureAmenities(db),
  };
}

/** Fill amenity mappings that could not exist when the schema migration ran. */
export function applyMissingMappings(db: DatabaseSync): number {
  const amenities = amenityIdByTenantAndName(db);
  const insert = db.prepare("INSERT OR IGNORE INTO match_feature_amenities(tenant_id, feature_key, amenity_id) VALUES(?,?,?)");
  let applied = 0;
  for (const definition of rows(db, "SELECT tenant_id AS tenantId, feature_key AS featureKey, evaluation_mode AS evaluationMode FROM match_feature_definitions WHERE evaluation_mode='amenity'")) {
    const canonical = MATCH_FEATURE_DEFINITIONS.find((entry) => entry.key === definition.featureKey);
    if (!canonical) continue;
    for (const name of canonical.amenityNames) {
      const amenityId = amenities.get(definition.tenantId)?.get(name.trim().toLowerCase());
      if (!amenityId) continue;
      applied += Number(insert.run(definition.tenantId, definition.featureKey, amenityId).changes ?? 0);
    }
  }
  return applied;
}

export function auditRoomMatchConfiguration(
  db: DatabaseSync,
  options: { applyMappings?: boolean } = {},
): { applied: number; issues: RoomMatchConfigurationIssue[] } {
  let applied = 0;
  if (options.applyMappings) {
    db.exec("BEGIN IMMEDIATE");
    try {
      applied = applyMissingMappings(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return { applied, issues: validateRoomMatchConfiguration(readMatchConfiguration(db)) };
}

function usage(): never {
  console.error("Usage: node scripts/audit-match-config.ts --db <sqlite-file> [--apply-mappings] [--json]");
  process.exit(2);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dbFlag = args.indexOf("--db");
  if (dbFlag === -1 || !args[dbFlag + 1]) usage();
  const applyMappings = args.includes("--apply-mappings");
  const asJson = args.includes("--json");

  const dbPath = args[dbFlag + 1];
  // Opening a missing path would otherwise create an empty database in write mode.
  if (!existsSync(dbPath)) {
    console.error(`Database not found: ${dbPath}`);
    process.exitCode = 2;
    return;
  }

  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath, { readOnly: !applyMappings });
  } catch (error) {
    console.error(`Cannot open ${dbPath}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
    return;
  }

  try {
    const { applied, issues } = auditRoomMatchConfiguration(db, { applyMappings });
    if (asJson) {
      console.log(JSON.stringify({ applied, issues }, null, 2));
    } else {
      if (applied) console.log(`Applied ${applied} missing amenity mapping(s).`);
      if (!issues.length) console.log("Room matching configuration is complete.");
      else for (const issue of issues) console.error(`${issue.code}: ${issue.message}`);
    }
    process.exitCode = issues.length ? 1 : 0;
  } catch (error) {
    // Database/read failures stay distinct from configuration findings (exit 1).
    console.error(`Room matching audit failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
