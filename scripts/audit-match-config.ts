#!/usr/bin/env node
/**
 * Audit the D1 room matching configuration.
 *
 *   node scripts/audit-match-config.ts --db <sqlite-file> [--apply-mappings] [--json]
 *   node scripts/audit-match-config.ts --remote [--database-id <uuid>] [--apply-mappings] [--json]
 *
 * --db opens a local SQLite snapshot read-only unless --apply-mappings is set.
 * --remote queries the deployed D1 database through the Cloudflare API using
 * CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID; --apply-mappings writes the
 * missing amenity mappings to that database. That is the post-import step for
 * amenities that arrive after the schema migration.
 *
 * Exit codes: 0 complete, 1 configuration issues, 2 usage/database/schema error.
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
import { D1_TARGET } from "./lib/d1-target.mjs";

type Row = Record<string, any>;
type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;

const CONFIG_SQL = {
  roomTypes: "SELECT tenant_id AS tenantId, id AS roomTypeId FROM room_types",
  profiles: "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, profile_key AS profileKey, dog_policy AS dogPolicy, age_policy AS agePolicy FROM room_match_profiles",
  partyScores: "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, party_type AS partyType, score FROM room_match_party_scores",
  interests: "SELECT tenant_id AS tenantId, id AS interestId, scoring_basis AS scoringBasis FROM match_interests",
  interestScores: "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, interest_id AS interestId, score, priority, match_reason AS matchReason FROM room_match_interest_scores",
  featureDefinitions: "SELECT tenant_id AS tenantId, feature_key AS featureKey, evaluation_mode AS evaluationMode FROM match_feature_definitions",
  features: "SELECT tenant_id AS tenantId, room_type_id AS roomTypeId, feature_key AS featureKey, verified FROM room_match_features",
  featureAmenities: "SELECT tenant_id AS tenantId, feature_key AS featureKey, amenity_id AS amenityId FROM match_feature_amenities",
} as const;

const REQUIRED_TABLES = [
  "match_interests",
  "room_match_profiles",
  "room_match_party_scores",
  "room_match_interest_scores",
  "room_match_features",
  "match_feature_definitions",
  "match_feature_amenities",
] as const;

function rowsOf(db: DatabaseSync, sql: string, ...params: any[]): Row[] {
  return (db.prepare(sql).all(...params) as Row[]).map((row) => ({ ...row }));
}

function localQuery(db: DatabaseSync): Query {
  return async (sql, params = []) => rowsOf(db, sql, ...params);
}

function amenityNameIndex(amenities: Row[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const row of amenities) {
    if (!out.has(row.tenantId)) out.set(row.tenantId, new Map());
    out.get(row.tenantId)!.set(String(row.name).trim().toLowerCase(), row.id);
  }
  return out;
}

function buildConfiguration(data: {
  roomTypes: Row[];
  profiles: Row[];
  partyScores: Row[];
  interests: Row[];
  interestScores: Row[];
  featureDefinitions: Row[];
  features: Row[];
  featureAmenities: Row[];
  amenities: Row[];
}): RoomMatchConfiguration {
  const names = amenityNameIndex(data.amenities);
  return {
    roomTypes: data.roomTypes,
    profiles: data.profiles,
    partyScores: data.partyScores,
    interests: data.interests,
    interestScores: data.interestScores,
    featureDefinitions: data.featureDefinitions,
    features: data.features,
    featureAmenities: data.featureAmenities,
    amenityIds: data.amenities.map((row) => ({ tenantId: row.tenantId, amenityId: row.id })),
    expectedFeatureAmenities: data.featureDefinitions.flatMap((definition) => {
      const canonical = MATCH_FEATURE_DEFINITIONS.find((entry) => entry.key === definition.featureKey);
      if (!canonical) return [];
      return canonical.amenityNames.map((name) => ({
        tenantId: definition.tenantId,
        featureKey: definition.featureKey,
        amenityId: names.get(definition.tenantId)?.get(name.trim().toLowerCase()) ?? null,
        source: name,
      }));
    }),
  };
}

export async function readMatchConfiguration(query: Query): Promise<RoomMatchConfiguration> {
  const present = new Set(
    (await query("SELECT name FROM sqlite_schema WHERE type='table' AND name IN (" + REQUIRED_TABLES.map((table) => `'${table}'`).join(",") + ")"))
      .map((row) => row.name),
  );
  for (const table of REQUIRED_TABLES) {
    if (!present.has(table)) throw new Error(`Matching table ${table} is not deployed; apply the pending migration first.`);
  }

  const entries = await Promise.all(
    Object.entries(CONFIG_SQL).map(async ([key, sql]) => [key, await query(sql)] as const),
  );
  const amenities = await query("SELECT tenant_id AS tenantId, id, name FROM amenities_features");
  return buildConfiguration({ ...(Object.fromEntries(entries) as Record<keyof typeof CONFIG_SQL, Row[]>), amenities });
}

/** Amenity mappings that the canonical vocabulary expects but the database lacks. */
export function missingAmenityMappings(config: RoomMatchConfiguration): { tenantId: string; featureKey: string; amenityId: string }[] {
  const mapped = new Set(config.featureAmenities.map((row) => `${row.tenantId}\u0000${row.featureKey}\u0000${row.amenityId}`));
  return (config.expectedFeatureAmenities ?? []).flatMap((expected) =>
    expected.amenityId && !mapped.has(`${expected.tenantId}\u0000${expected.featureKey}\u0000${expected.amenityId}`)
      ? [{ tenantId: expected.tenantId, featureKey: expected.featureKey, amenityId: expected.amenityId }]
      : [],
  );
}

export async function applyMissingMappings(query: Query, config: RoomMatchConfiguration): Promise<number> {
  let applied = 0;
  for (const mapping of missingAmenityMappings(config)) {
    await query(
      "INSERT OR IGNORE INTO match_feature_amenities(tenant_id, feature_key, amenity_id) VALUES(?,?,?)",
      [mapping.tenantId, mapping.featureKey, mapping.amenityId],
    );
    applied += 1;
  }
  return applied;
}

export async function auditMatchConfiguration(
  query: Query,
  options: { applyMappings?: boolean } = {},
): Promise<{ applied: number; issues: RoomMatchConfigurationIssue[] }> {
  const before = await readMatchConfiguration(query);
  const applied = options.applyMappings ? await applyMissingMappings(query, before) : 0;
  const after = applied ? await readMatchConfiguration(query) : before;
  return { applied, issues: validateRoomMatchConfiguration(after) };
}

/** Audit a local SQLite snapshot; repairs are transactional when requested. */
export async function auditRoomMatchConfiguration(
  db: DatabaseSync,
  options: { applyMappings?: boolean } = {},
): Promise<{ applied: number; issues: RoomMatchConfigurationIssue[] }> {
  const query = localQuery(db);
  if (!options.applyMappings) return auditMatchConfiguration(query);

  db.exec("BEGIN IMMEDIATE");
  try {
    const result = await auditMatchConfiguration(query, options);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function d1Query(env: { accountId: string; databaseId: string; token: string }): Query {
  return async (sql, params = []) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${env.accountId}/d1/database/${env.databaseId}/query`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${env.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ sql, params }),
      },
    );
    const payload = (await response.json()) as {
      success: boolean;
      errors?: { message: string }[];
      result?: { results: Row[] }[];
    };
    if (!response.ok || !payload.success) {
      throw new Error(`D1 query failed (${response.status}): ${payload.errors?.map((error) => error.message).join("; ") ?? "unknown error"}`);
    }
    return (payload.result?.[0]?.results ?? []).map((row) => ({ ...row }));
  };
}

function flag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function usage(): never {
  console.error("Usage: node scripts/audit-match-config.ts (--db <sqlite-file> | --remote [--database-id <uuid>]) [--apply-mappings] [--json]");
  process.exit(2);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dbPath = flag(args, "--db");
  const remote = args.includes("--remote");
  const applyMappings = args.includes("--apply-mappings");
  const asJson = args.includes("--json");
  if (Boolean(dbPath) === remote) usage();

  let result: { applied: number; issues: RoomMatchConfigurationIssue[] };
  if (remote) {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    const databaseId = flag(args, "--database-id") ?? D1_TARGET.databaseId;
    if (!accountId || !token) {
      console.error("--remote requires CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.");
      process.exitCode = 2;
      return;
    }
    try {
      result = await auditMatchConfiguration(d1Query({ accountId, databaseId, token }), { applyMappings });
    } catch (error) {
      console.error(`Room matching audit failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
      return;
    }
  } else {
    // Opening a missing path would otherwise create an empty database in write mode.
    if (!existsSync(dbPath!)) {
      console.error(`Database not found: ${dbPath}`);
      process.exitCode = 2;
      return;
    }
    let db: DatabaseSync;
    try {
      db = new DatabaseSync(dbPath!, { readOnly: !applyMappings });
    } catch (error) {
      console.error(`Cannot open ${dbPath}: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
      return;
    }
    try {
      result = await auditRoomMatchConfiguration(db, { applyMappings });
    } catch (error) {
      console.error(`Room matching audit failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
      return;
    } finally {
      db.close();
    }
  }

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (result.applied) console.log(`Applied ${result.applied} missing amenity mapping(s).`);
    if (!result.issues.length) console.log("Room matching configuration is complete.");
    else for (const issue of result.issues) console.error(`${issue.code}: ${issue.message}`);
  }
  process.exitCode = result.issues.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
