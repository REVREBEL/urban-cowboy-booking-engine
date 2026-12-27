// COW-154: room matching configuration, reference lookups and seed completeness.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { auditRoomMatchConfiguration } from "../scripts/audit-match-config.ts";
import { MATCH_FEATURE_DEFINITIONS } from "../src/data/roomMatchFeatures.ts";
import { ROOM_MERCHANDISING } from "../src/lib/roomMerchandising.ts";
import {
  PARTY_TYPES,
  validateRoomMatchConfiguration,
  type RoomMatchConfiguration,
} from "../src/lib/roomMatchConfiguration.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const manifest = JSON.parse(read("migration-history/0001-0048/manifest.json")) as {
  migrations: { id: number; file: string }[];
};

const TENANT = "urban-cowboy";
const LOCATION = "6abc9142d98b325b2821ca23";

type Row = Record<string, any>;

function rows(db: DatabaseSync, sql: string, ...params: any[]): Row[] {
  return (db.prepare(sql).all(...params) as Row[]).map((row) => ({ ...row }));
}

function apply(db: DatabaseSync, from: number, to: number) {
  for (const migration of manifest.migrations.filter((entry) => entry.id >= from && entry.id <= to)) {
    try {
      db.exec(read(`migration-history/0001-0048/${migration.file}`));
    } catch (error) {
      throw new Error(`${migration.file} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

type ProfileSeed = { roomTypeId: string; profileKey: string; mewsRoomTypeId: string };

/** The 0007 profile seeds are the Rooms that own matching configuration. */
function profileSeeds(): ProfileSeed[] {
  const sql = read("migration-history/0001-0048/0007_accommodation_domain.sql");
  const pattern = /INSERT INTO room_match_profiles\(tenant_id,room_type_id,profile_key,[^;]*?SELECT 'urban-cowboy','([0-9a-f]+)','([^']+)'[^;]*?mews_room_category_id='([0-9a-f-]+)'/g;
  return [...sql.matchAll(pattern)].map((match) => ({
    roomTypeId: match[1],
    profileKey: match[2],
    mewsRoomTypeId: match[3],
  }));
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

type Fixture = { db: DatabaseSync; amenityIdByName: Map<string, string> };

/**
 * Apply the real migration chain against the Rooms and canonical amenities the
 * matching seeds depend on, so the seed SQL itself is what gets validated.
 */
function buildDatabase(): Fixture {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  apply(db, 1, 6);
  db.prepare("INSERT INTO tenants(id,slug,name) VALUES(?,?,?)").run(TENANT, TENANT, "Urban Cowboy");
  db.prepare("INSERT INTO locations(id,tenant_id,slug,name) VALUES(?,?,?,?)").run(LOCATION, TENANT, "catskills", "Catskills");

  const insertRoom = db.prepare(
    "INSERT INTO room_types(id,tenant_id,location_id,mews_room_category_id,name) VALUES(?,?,?,?,?)",
  );
  for (const seed of profileSeeds()) {
    insertRoom.run(seed.roomTypeId, TENANT, LOCATION, seed.mewsRoomTypeId, seed.profileKey);
  }

  const amenityIdByName = new Map<string, string>();
  const insertAmenity = db.prepare(
    "INSERT INTO amenities_features(id,tenant_id,name,slug,active) VALUES(?,?,?,?,1)",
  );
  for (const definition of MATCH_FEATURE_DEFINITIONS) {
    for (const name of definition.amenityNames) {
      if (amenityIdByName.has(name)) continue;
      const id = `amenity-${amenityIdByName.size + 1}`;
      amenityIdByName.set(name, id);
      insertAmenity.run(id, TENANT, name, slug(name));
    }
  }

  apply(db, 7, manifest.migrations.length);
  return { db, amenityIdByName };
}

function readConfiguration(db: DatabaseSync): RoomMatchConfiguration {
  return {
    roomTypes: rows(db, "SELECT tenant_id AS tenantId, id AS roomTypeId FROM room_types WHERE tenant_id=?", TENANT),
    profiles: rows(db, "SELECT tenant_id AS tenantId,room_type_id AS roomTypeId,profile_key AS profileKey,dog_policy AS dogPolicy,age_policy AS agePolicy FROM room_match_profiles"),
    partyScores: rows(db, "SELECT tenant_id AS tenantId,room_type_id AS roomTypeId,party_type AS partyType,score FROM room_match_party_scores"),
    interests: rows(db, "SELECT tenant_id AS tenantId,id AS interestId,scoring_basis AS scoringBasis FROM match_interests"),
    interestScores: rows(db, "SELECT tenant_id AS tenantId,room_type_id AS roomTypeId,interest_id AS interestId,score,priority,match_reason AS matchReason FROM room_match_interest_scores"),
    featureDefinitions: rows(db, "SELECT tenant_id AS tenantId,feature_key AS featureKey,evaluation_mode AS evaluationMode FROM match_feature_definitions"),
    features: rows(db, "SELECT tenant_id AS tenantId,room_type_id AS roomTypeId,feature_key AS featureKey,verified FROM room_match_features"),
    featureAmenities: rows(db, "SELECT tenant_id AS tenantId,feature_key AS featureKey,amenity_id AS amenityId FROM match_feature_amenities"),
    amenityIds: rows(db, "SELECT id FROM amenities_features WHERE tenant_id=?", TENANT).map((row) => ({ tenantId: TENANT, amenityId: row.id })),
    expectedFeatureAmenities: (() => {
      const amenityByName = new Map(rows(db, "SELECT id,name FROM amenities_features WHERE tenant_id=?", TENANT).map((row) => [row.name, row.id]));
      return MATCH_FEATURE_DEFINITIONS.flatMap((definition) =>
        definition.amenityNames.map((name) => ({
          tenantId: TENANT,
          featureKey: definition.key,
          amenityId: amenityByName.get(name) ?? null,
          source: name,
        })),
      );
    })(),
  };
}

function assertMatchesGuestRegistry(db: DatabaseSync) {
  const d1ByMews = new Map(
    rows(
      db,
      "SELECT p.room_type_id AS roomTypeId, r.mews_room_category_id AS mewsRoomTypeId, p.profile_key AS profileKey FROM room_match_profiles p JOIN room_types r ON r.tenant_id=p.tenant_id AND r.id=p.room_type_id",
    ).map((row) => [row.mewsRoomTypeId, row]),
  );
  assert.equal(d1ByMews.size, ROOM_MERCHANDISING.length);

  const party = (roomTypeId: string) =>
    Object.fromEntries(rows(db, "SELECT party_type,score FROM room_match_party_scores WHERE room_type_id=?", roomTypeId).map((row) => [row.party_type, row.score]));
  const interests = (roomTypeId: string) =>
    Object.fromEntries(rows(db, "SELECT interest_id,score FROM room_match_interest_scores WHERE room_type_id=?", roomTypeId).map((row) => [row.interest_id, row.score]));
  const features = (roomTypeId: string) =>
    Object.fromEntries(rows(db, "SELECT feature_key,verified FROM room_match_features WHERE room_type_id=?", roomTypeId).map((row) => [row.feature_key, row.verified === 1]));

  for (const room of ROOM_MERCHANDISING) {
    const d1 = d1ByMews.get(room.mewsRoomTypeId);
    assert.ok(d1, `Room Type ${room.key} (${room.mewsRoomTypeId}) has no D1 match profile`);
    assert.equal(d1.profileKey, room.key);
    assert.deepEqual(party(d1.roomTypeId), room.partyScores, `${room.key} party scores drift from the guest registry`);
    assert.deepEqual(features(d1.roomTypeId), room.features, `${room.key} features drift from the guest registry`);
    const seededInterests = interests(d1.roomTypeId);
    for (const [interest, score] of Object.entries(room.interestScores)) {
      assert.equal(seededInterests[interest], score, `${room.key} / ${interest} interest score drift`);
    }
    assert.equal(Object.keys(seededInterests).length, Object.keys(room.interestScores).length, `${room.key} has unexpected interest rows`);
  }
}

test("matching seeds cover every Room Type, party, interest and feature", () => {
  const { db } = buildDatabase();
  try {
    assert.equal(rows(db, "SELECT count(*) AS n FROM room_match_profiles")[0].n, 22);
    assert.equal(rows(db, "SELECT count(*) AS n FROM room_match_party_scores")[0].n, 22 * PARTY_TYPES.length);
    assert.equal(rows(db, "SELECT count(*) AS n FROM room_match_interest_scores")[0].n, 22 * 5);
    assert.equal(rows(db, "SELECT count(*) AS n FROM room_match_features")[0].n, 73);
    assert.equal(rows(db, "SELECT count(*) AS n FROM match_interests")[0].n, 8);
    assert.equal(rows(db, "SELECT count(*) AS n FROM match_feature_definitions WHERE tenant_id=?", TENANT)[0].n, MATCH_FEATURE_DEFINITIONS.length);

    // Feature- and group-driven interests are computed, not stored.
    assert.equal(
      rows(db, "SELECT count(*) AS n FROM room_match_interest_scores s JOIN match_interests i ON i.tenant_id=s.tenant_id AND i.id=s.interest_id WHERE i.scoring_basis<>'configured'")[0].n,
      0,
    );

    assertMatchesGuestRegistry(db);

    const issues = validateRoomMatchConfiguration(readConfiguration(db));
    assert.deepEqual(issues, []);
  } finally {
    db.close();
  }
});

test("feature definitions and amenity mappings match the canonical vocabulary", () => {
  const { db, amenityIdByName } = buildDatabase();
  try {
    const definitions = rows(db, "SELECT feature_key, name, evaluation_mode FROM match_feature_definitions WHERE tenant_id=? ORDER BY feature_key", TENANT);
    assert.deepEqual(
      definitions,
      [...MATCH_FEATURE_DEFINITIONS]
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((definition) => ({ feature_key: definition.key, name: definition.name, evaluation_mode: definition.evaluationMode })),
    );

    for (const definition of MATCH_FEATURE_DEFINITIONS) {
      const mapped = rows(db, "SELECT amenity_id FROM match_feature_amenities WHERE tenant_id=? AND feature_key=?", TENANT, definition.key)
        .map((row) => row.amenity_id)
        .sort();
      const expected = definition.amenityNames.map((name) => amenityIdByName.get(name)).sort();
      assert.deepEqual(mapped, expected, `${definition.key} amenity mapping`);
    }
  } finally {
    db.close();
  }
});

test("missing seed records are reported per Room Type and signal", () => {
  const { db } = buildDatabase();
  try {
    const config = readConfiguration(db);
    const [first] = config.profiles;
    const configured = config.interests.find((interest) => interest.scoringBasis === "configured")!;

    const missingParty = validateRoomMatchConfiguration({
      ...config,
      partyScores: config.partyScores.filter((row) => row.roomTypeId !== first.roomTypeId || row.partyType !== "family"),
    });
    assert.ok(missingParty.some((issue) => issue.code === "missing_party_score" && issue.subject === "family" && issue.roomTypeId === first.roomTypeId));

    const missingInterest = validateRoomMatchConfiguration({
      ...config,
      interestScores: config.interestScores.filter((row) => row.roomTypeId !== first.roomTypeId || row.interestId !== configured.interestId),
    });
    assert.ok(missingInterest.some((issue) => issue.code === "missing_interest_score" && issue.subject === configured.interestId && issue.roomTypeId === first.roomTypeId));

    const missingFeatureAmenity = validateRoomMatchConfiguration({
      ...config,
      featureAmenities: config.featureAmenities.filter((row) => row.featureKey !== "scenicView"),
    });
    assert.ok(missingFeatureAmenity.some((issue) => issue.code === "missing_feature_amenity" && issue.subject === "scenicView"));

    const missingProfile = validateRoomMatchConfiguration({
      ...config,
      profiles: config.profiles.filter((row) => row.roomTypeId !== first.roomTypeId),
    });
    assert.ok(missingProfile.some((issue) => issue.code === "missing_profile" && issue.roomTypeId === first.roomTypeId));
    assert.equal(missingProfile.some((issue) => issue.code === "missing_party_score"), false);

    // Rows for a Room Type without a profile are still validated, not skipped.
    const orphanRows = validateRoomMatchConfiguration({
      ...config,
      profiles: config.profiles.filter((row) => row.roomTypeId !== first.roomTypeId),
      partyScores: [...config.partyScores, { tenantId: TENANT, roomTypeId: first.roomTypeId, partyType: "partner", score: 6 }],
    });
    assert.ok(orphanRows.some((issue) => issue.code === "invalid_party_score" && issue.roomTypeId === first.roomTypeId));

    const badScores = validateRoomMatchConfiguration({
      ...config,
      partyScores: [...config.partyScores, { tenantId: TENANT, roomTypeId: first.roomTypeId, partyType: "partner", score: 6 }],
      interestScores: [...config.interestScores, { tenantId: TENANT, roomTypeId: first.roomTypeId, interestId: "unknown-interest", score: 9, priority: -1 }],
    });
    assert.ok(badScores.some((issue) => issue.code === "invalid_party_score"));
    assert.ok(badScores.some((issue) => issue.code === "invalid_interest_score"));
    assert.ok(badScores.some((issue) => issue.code === "unknown_interest"));

    // Mirrors the interest-score CHECK: at least one of score, priority or reason.
    const emptyInterest = validateRoomMatchConfiguration({
      ...config,
      interestScores: [...config.interestScores, { tenantId: TENANT, roomTypeId: first.roomTypeId, interestId: "spaces-for-connection", score: null, priority: null, matchReason: null }],
    });
    assert.ok(emptyInterest.some((issue) => issue.code === "invalid_interest_score" && issue.subject === "spaces-for-connection"));

    const duplicateFeature = validateRoomMatchConfiguration({
      ...config,
      features: [...config.features, config.features[0]],
    });
    assert.ok(duplicateFeature.some((issue) => issue.code === "duplicate_feature"));

    // Losing one of several canonical sources is still reported.
    const livingRoomMapping = config.featureAmenities.find((row) => row.featureKey === "separateLivingRoom")!;
    const partialMapping = validateRoomMatchConfiguration({
      ...config,
      featureAmenities: config.featureAmenities.filter((row) => row !== livingRoomMapping),
    });
    assert.ok(partialMapping.some((issue) => issue.code === "missing_feature_amenity" && issue.subject === "separateLivingRoom"));

    // Feature/group interests must not store a competing score.
    const derivedScore = validateRoomMatchConfiguration({
      ...config,
      interestScores: [...config.interestScores, { tenantId: TENANT, roomTypeId: first.roomTypeId, interestId: "spaces-for-connection", score: 5, priority: null, matchReason: null }],
    });
    assert.ok(derivedScore.some((issue) => issue.code === "invalid_interest_score" && issue.subject === "spaces-for-connection"));

    const configuredRow = config.interestScores.find((row) => row.interestId === configured.interestId)!;
    const nullConfiguredScore = validateRoomMatchConfiguration({
      ...config,
      interestScores: config.interestScores.map((row) => row === configuredRow ? { ...row, score: null, priority: 0 } : row),
    });
    assert.ok(nullConfiguredScore.some((issue) => issue.code === "missing_interest_score" && issue.subject === configured.interestId));

    const nonAmenityMapping = validateRoomMatchConfiguration({
      ...config,
      featureAmenities: [...config.featureAmenities, { tenantId: TENANT, featureKey: "ownPlace", amenityId: config.amenityIds![0].amenityId }],
    });
    assert.ok(nonAmenityMapping.some((issue) => issue.code === "unexpected_feature_amenity" && issue.subject === "ownPlace"));

    const crossTenantAmenity = validateRoomMatchConfiguration({
      ...config,
      featureAmenities: [...config.featureAmenities, { tenantId: TENANT, featureKey: "indoorTub", amenityId: "other-tenant-amenity" }],
    });
    assert.ok(crossTenantAmenity.some((issue) => issue.code === "unknown_amenity"));

    const badMode = validateRoomMatchConfiguration({
      ...config,
      featureDefinitions: config.featureDefinitions.map((row) => row.featureKey === "scenicView" ? { ...row, evaluationMode: "amennity" } : row),
    });
    assert.ok(badMode.some((issue) => issue.code === "invalid_feature_mode" && issue.subject === "scenicView"));

    // Another tenant's configured interests never make this tenant's profiles look incomplete.
    const crossTenant = validateRoomMatchConfiguration({
      ...config,
      interests: [...config.interests, { tenantId: "other-tenant", interestId: "other-interest", scoringBasis: "configured" }],
    });
    assert.equal(crossTenant.some((issue) => issue.code === "missing_interest_score" && issue.subject === "other-interest"), false);

    // Feature/group interests never demand a stored score row.
    const withoutComputed = validateRoomMatchConfiguration({
      ...config,
      interestScores: config.interestScores.filter((row) => row.interestId !== "minimal-distractions"),
    });
    assert.equal(withoutComputed.some((issue) => issue.code === "missing_interest_score"), false);
  } finally {
    db.close();
  }
});

test("eligibility stays on the profile while scoring tables carry only preferences", () => {
  const { db } = buildDatabase();
  try {
    const profileColumns = rows(db, "PRAGMA table_info(room_match_profiles)").map((row) => row.name);
    assert.ok(profileColumns.includes("dog_policy"));
    assert.ok(profileColumns.includes("age_policy"));

    for (const table of ["room_match_party_scores", "room_match_interest_scores"]) {
      const columns = rows(db, `PRAGMA table_info(${table})`).map((row) => row.name);
      for (const column of ["dog_policy", "age_policy", "dog", "age", "children"]) {
        assert.equal(columns.includes(column), false, `${table}.${column} mixes eligibility into scoring`);
      }
    }

    const [profile] = rows(db, "SELECT room_type_id FROM room_match_profiles LIMIT 1");
    assert.throws(() => db.prepare("UPDATE room_match_profiles SET dog_policy='maybe' WHERE room_type_id=?").run(profile.room_type_id));
    assert.throws(() => db.prepare("UPDATE room_match_profiles SET age_policy='adults' WHERE room_type_id=?").run(profile.room_type_id));
    assert.throws(() => db.prepare("INSERT INTO room_match_party_scores(tenant_id,room_type_id,party_type,score) VALUES(?,?,?,6)").run(TENANT, profile.room_type_id, "partner"));
    assert.throws(() => db.prepare("INSERT INTO room_match_interest_scores(tenant_id,room_type_id,interest_id,score,priority,match_reason) VALUES(?,?,?,NULL,NULL,NULL)").run(TENANT, profile.room_type_id, "spaces-for-connection"));
  } finally {
    db.close();
  }
});

test("reference lookups enforce tenant-scoped ownership", () => {
  const { db, amenityIdByName } = buildDatabase();
  try {
    const [profile] = rows(db, "SELECT room_type_id FROM room_match_profiles LIMIT 1");
    assert.throws(() =>
      db.prepare("INSERT INTO room_match_features(tenant_id,room_type_id,feature_key,verified) VALUES(?,?,?,1)").run(TENANT, profile.room_type_id, "notAFeature"),
    );
    assert.throws(() => db.prepare("DELETE FROM match_feature_definitions WHERE tenant_id=? AND feature_key='indoorTub'").run(TENANT));
    assert.throws(() =>
      db.prepare("INSERT INTO match_feature_amenities(tenant_id,feature_key,amenity_id) VALUES(?,?,?)").run(TENANT, "indoorTub", "missing-amenity"),
    );
    assert.throws(() =>
      db.prepare("INSERT INTO match_feature_amenities(tenant_id,feature_key,amenity_id) VALUES(?,?,?)").run(TENANT, "missingFeature", amenityIdByName.get("Mountain Views")),
    );
    const amenityId = amenityIdByName.get("Mountain Views")!;
    assert.throws(
      () => db.prepare("INSERT INTO match_feature_amenities(tenant_id,feature_key,amenity_id) VALUES(?,?,?)").run(TENANT, "ownPlace", amenityId),
      /match_feature_not_amenity/,
    );
    db.prepare("UPDATE match_feature_definitions SET evaluation_mode='amenity' WHERE tenant_id=? AND feature_key='ownPlace'").run(TENANT);
    db.prepare("INSERT INTO match_feature_amenities(tenant_id,feature_key,amenity_id) VALUES(?,?,?)").run(TENANT, "ownPlace", amenityId);
    assert.throws(
      () => db.prepare("UPDATE match_feature_definitions SET evaluation_mode='curated' WHERE tenant_id=? AND feature_key='ownPlace'").run(TENANT),
      /match_feature_has_amenity_mappings/,
    );

    const indexes = rows(db, "SELECT name FROM sqlite_schema WHERE type='index' AND name IN ('idx_room_match_features_feature','idx_room_match_interest_scores_interest_id','idx_match_feature_amenities_amenity')").map((row) => row.name);
    assert.deepEqual(indexes.sort(), ["idx_match_feature_amenities_amenity", "idx_room_match_features_feature", "idx_room_match_interest_scores_interest_id"]);
  } finally {
    db.close();
  }
});

test("losing an amenity surfaces the now-unbacked feature", () => {
  const { db, amenityIdByName } = buildDatabase();
  try {
    db.prepare("DELETE FROM amenities_features WHERE id IN (?,?)").run(
      amenityIdByName.get("Mountain Views"),
      amenityIdByName.get("Chalet Living Room"),
    );
    const issues = validateRoomMatchConfiguration(readConfiguration(db));
    assert.ok(issues.some((issue) => issue.code === "missing_feature_amenity" && issue.subject === "scenicView"));
    // A multi-source feature reports the lost source, not just "has no mappings".
    assert.ok(issues.some((issue) => issue.code === "missing_feature_amenity" && issue.subject === "separateLivingRoom" && /Chalet Living Room/.test(issue.message)));
  } finally {
    db.close();
  }
});

test("every mapped amenity ID and name exists in the source amenity seed", () => {
  const source = new Map<string, string>();
  for (const match of read("seed.sql").matchAll(
    /INSERT INTO amenities \(id, tenant_id, name, image_name, image_path, sort_order\) VALUES \('([^']+)', 'urban-cowboy', '([^']+)'/g,
  )) {
    source.set(match[1], match[2]);
  }
  const migration = manifest.migrations.find((entry) => entry.file.endsWith("room_match_configuration.sql"))!;
  const pairs = [...read(`migration-history/0001-0048/${migration.file}`).matchAll(
    /a\.id='([^']+)' OR lower\(trim\(a\.name\)\)='([^']+)'/g,
  )];
  assert.ok(pairs.length > 0);
  for (const [, id, name] of pairs) {
    assert.ok(source.has(id), `mapped amenity ID ${id} is not a source amenity`);
    assert.equal(source.get(id)!.toLowerCase(), name, `mapped name does not match source amenity ${id}`);
  }
});

test("audit command reports and repairs missing amenity mappings", async () => {
  const { db } = buildDatabase();
  try {
    const [mapping] = rows(db, "SELECT feature_key, amenity_id FROM match_feature_amenities WHERE feature_key='scenicView'");
    db.prepare("DELETE FROM match_feature_amenities WHERE feature_key=? AND amenity_id=?").run(mapping.feature_key, mapping.amenity_id);

    const before = await auditRoomMatchConfiguration(db);
    assert.equal(before.applied, 0);
    assert.ok(before.issues.some((issue) => issue.code === "missing_feature_amenity" && issue.subject === "scenicView"));

    const after = await auditRoomMatchConfiguration(db, { applyMappings: true });
    assert.equal(after.applied, 1);
    assert.deepEqual(after.issues, []);
  } finally {
    db.close();
  }
});

test("audit command repairs mappings after a late amenity import", async () => {
  const { db } = buildDatabase();
  try {
    const [amenity] = rows(db, "SELECT id, name FROM amenities_features WHERE name='Mountain Views'");
    db.prepare("DELETE FROM amenities_features WHERE id=?").run(amenity.id); // cascades the mapping away
    assert.ok((await auditRoomMatchConfiguration(db)).issues.some((issue) => issue.subject === "scenicView"));

    // Simulate the content import that runs after migrations.
    db.prepare("INSERT INTO amenities_features(id,tenant_id,name,slug,active) VALUES(?,?,?,?,1)").run(amenity.id, TENANT, amenity.name, "mountain-views");
    const repaired = await auditRoomMatchConfiguration(db, { applyMappings: true });
    assert.equal(repaired.applied, 1);
    assert.deepEqual(repaired.issues, []);
  } finally {
    db.close();
  }
});

test("the database rejects score rows for computed interests", () => {
  const { db } = buildDatabase();
  try {
    const [profile] = rows(db, "SELECT room_type_id FROM room_match_profiles LIMIT 1");
    assert.throws(
      () => db.prepare("INSERT INTO room_match_interest_scores(tenant_id,room_type_id,interest_id,score,priority,match_reason) VALUES(?,?,?,5,NULL,NULL)").run(TENANT, profile.room_type_id, "spaces-for-connection"),
      /interest_not_configured/,
    );
    assert.throws(
      () => db.prepare("UPDATE match_interests SET scoring_basis='feature' WHERE tenant_id=? AND id='connection-with-nature'").run(TENANT),
      /interest_has_scores/,
    );
  } finally {
    db.close();
  }
});

test("audit command separates database errors from configuration findings", () => {
  const missing = "/var/folders/k5/9wscg16x0f7dp7bfc047bgb40000gn/T/opencode/does-not-exist-cow154.sqlite";
  const result = spawnSync(process.execPath, ["scripts/audit-match-config.ts", "--db", missing, "--apply-mappings"], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Database not found/);
  assert.equal(existsSync(missing), false, "a typo'd path must not create an empty database");
});

test("the database and application feature vocabularies agree", () => {
  const { db } = buildDatabase();
  try {
    const migration = manifest.migrations.find((entry) => entry.file.endsWith("room_match_configuration.sql"))!;
    const sql = read(`migration-history/0001-0048/${migration.file}`);
    const check = sql.match(/CREATE TABLE match_feature_definitions \([\s\S]*?CHECK\(feature_key IN \(([^)]+)\)\)/)![1];
    const databaseKeys = [...check.matchAll(/'([^']+)'/g)].map((match) => match[1]).sort();
    assert.deepEqual(databaseKeys, MATCH_FEATURE_DEFINITIONS.map((definition) => definition.key).sort());

    const [profile] = rows(db, "SELECT room_type_id FROM room_match_profiles LIMIT 1");
    assert.throws(
      () => db.prepare("INSERT INTO match_feature_definitions(tenant_id,feature_key,name,evaluation_mode) VALUES(?,?,?,?)").run(TENANT, "newFeature", "New feature", "curated"),
    );
    assert.throws(
      () => db.prepare("INSERT INTO room_match_features(tenant_id,room_type_id,feature_key,verified) VALUES(?,?,?,1)").run(TENANT, profile.room_type_id, "newFeature"),
    );
  } finally {
    db.close();
  }
});
