/**
 * Completeness and scoring validation for the D1 room matching configuration.
 *
 * This validates configuration records, not live availability. Hard eligibility
 * (dog and age policy) belongs to the profile; party and interest scores are
 * preferences and must never carry eligibility fields.
 */

export const PARTY_TYPES = ["partner", "friends", "family", "solo"] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

export type MatchConfigRoomType = {
  tenantId: string;
  roomTypeId: string;
};

export type MatchConfigProfile = {
  tenantId: string;
  roomTypeId: string;
  profileKey: string;
  dogPolicy: string;
  agePolicy: string;
};

export type MatchConfigPartyScore = {
  tenantId: string;
  roomTypeId: string;
  partyType: string;
  score: number;
};

export type MatchConfigInterest = {
  tenantId: string;
  interestId: string;
  scoringBasis: string;
};

export type MatchConfigInterestScore = {
  tenantId: string;
  roomTypeId: string;
  interestId: string;
  score: number | null;
  priority: number | null;
  matchReason?: string | null;
};

export type MatchConfigFeatureDefinition = {
  tenantId: string;
  featureKey: string;
  evaluationMode: string;
};

export type MatchConfigFeature = {
  tenantId: string;
  roomTypeId: string;
  featureKey: string;
  verified: boolean | number;
};

export type MatchConfigFeatureAmenity = {
  tenantId: string;
  featureKey: string;
  amenityId: string;
};

export type RoomMatchConfiguration = {
  roomTypes: readonly MatchConfigRoomType[];
  profiles: readonly MatchConfigProfile[];
  partyScores: readonly MatchConfigPartyScore[];
  interests: readonly MatchConfigInterest[];
  interestScores: readonly MatchConfigInterestScore[];
  featureDefinitions: readonly MatchConfigFeatureDefinition[];
  features: readonly MatchConfigFeature[];
  featureAmenities: readonly MatchConfigFeatureAmenity[];
  /** When provided, amenity mappings must point at these tenant-owned amenity IDs. */
  amenityIds?: readonly { tenantId: string; amenityId: string }[];
  /**
   * When provided, every expected feature/source pair must have a mapping.
   * amenityId null means the canonical source amenity is absent from the registry.
   */
  expectedFeatureAmenities?: readonly { tenantId: string; featureKey: string; amenityId: string | null; source?: string }[];
};

export type RoomMatchConfigurationIssueCode =
  | "duplicate_feature"
  | "duplicate_profile_key"
  | "invalid_age_policy"
  | "invalid_dog_policy"
  | "invalid_feature_flag"
  | "invalid_feature_mode"
  | "invalid_interest_score"
  | "invalid_party_score"
  | "missing_feature_amenity"
  | "missing_feature_definition"
  | "missing_interest_score"
  | "missing_party_score"
  | "missing_profile"
  | "unexpected_feature_amenity"
  | "unknown_amenity"
  | "unknown_interest";

export type RoomMatchConfigurationIssue = {
  code: RoomMatchConfigurationIssueCode;
  tenantId: string;
  roomTypeId?: string;
  subject?: string;
  message: string;
};

const DOG_POLICIES = new Set(["allowed", "notAllowed", "unknown"]);
const AGE_POLICIES = new Set(["adultsOnly21", "adult21Required", "none"]);
const INTEREST_BASES = new Set(["configured", "feature", "group"]);
const FEATURE_MODES = new Set(["amenity", "curated", "derived"]);

const scopeKey = (tenantId: string, id: string) => `${tenantId}\u0000${id}`;

function validScore(score: number | null): boolean {
  return score == null || (Number.isInteger(score) && score >= 0 && score <= 5);
}

export function validateRoomMatchConfiguration(
  config: RoomMatchConfiguration,
): RoomMatchConfigurationIssue[] {
  const issues: RoomMatchConfigurationIssue[] = [];

  const profileByRoom = new Map<string, MatchConfigProfile>();
  const profileKeys = new Map<string, MatchConfigProfile>();
  for (const profile of config.profiles) {
    const roomScope = scopeKey(profile.tenantId, profile.roomTypeId);
    if (profileByRoom.has(roomScope)) {
      issues.push({
        code: "duplicate_profile_key",
        tenantId: profile.tenantId,
        roomTypeId: profile.roomTypeId,
        subject: profile.profileKey,
        message: `More than one match profile for Room Type ${profile.roomTypeId}.`,
      });
    }
    profileByRoom.set(roomScope, profile);

    const keyScope = scopeKey(profile.tenantId, profile.profileKey);
    if (profileKeys.has(keyScope)) {
      issues.push({
        code: "duplicate_profile_key",
        tenantId: profile.tenantId,
        roomTypeId: profile.roomTypeId,
        subject: profile.profileKey,
        message: `Duplicate match profile key "${profile.profileKey}".`,
      });
    }
    profileKeys.set(keyScope, profile);

    if (!DOG_POLICIES.has(profile.dogPolicy)) {
      issues.push({
        code: "invalid_dog_policy",
        tenantId: profile.tenantId,
        roomTypeId: profile.roomTypeId,
        subject: profile.dogPolicy,
        message: `Unknown dog policy "${profile.dogPolicy}" for ${profile.profileKey}.`,
      });
    }
    if (!AGE_POLICIES.has(profile.agePolicy)) {
      issues.push({
        code: "invalid_age_policy",
        tenantId: profile.tenantId,
        roomTypeId: profile.roomTypeId,
        subject: profile.agePolicy,
        message: `Unknown age policy "${profile.agePolicy}" for ${profile.profileKey}.`,
      });
    }
  }

  for (const roomType of config.roomTypes) {
    if (!profileByRoom.has(scopeKey(roomType.tenantId, roomType.roomTypeId))) {
      issues.push({
        code: "missing_profile",
        tenantId: roomType.tenantId,
        roomTypeId: roomType.roomTypeId,
        message: `Room Type ${roomType.roomTypeId} has no match profile.`,
      });
    }
  }

  const roomLabel = (tenantId: string, roomTypeId: string) =>
    profileByRoom.get(scopeKey(tenantId, roomTypeId))?.profileKey ?? roomTypeId;

  const partyScores = new Set<string>();
  for (const row of config.partyScores) {
    const label = roomLabel(row.tenantId, row.roomTypeId);
    const key = `${scopeKey(row.tenantId, row.roomTypeId)}\u0000${row.partyType}`;
    if (partyScores.has(key)) {
      issues.push({
        code: "invalid_party_score",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.partyType,
        message: `Duplicate party score for ${label} / ${row.partyType}.`,
      });
    }
    partyScores.add(key);
    if (!PARTY_TYPES.includes(row.partyType as PartyType)) {
      issues.push({
        code: "invalid_party_score",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.partyType,
        message: `Unknown party type "${row.partyType}" for ${label}.`,
      });
    }
    if (!Number.isInteger(row.score) || row.score < 0 || row.score > 5) {
      issues.push({
        code: "invalid_party_score",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.partyType,
        message: `Party score ${row.score} for ${label} / ${row.partyType} must be an integer 0-5.`,
      });
    }
  }

  for (const profile of profileByRoom.values()) {
    for (const partyType of PARTY_TYPES) {
      if (!partyScores.has(`${scopeKey(profile.tenantId, profile.roomTypeId)}\u0000${partyType}`)) {
        issues.push({
          code: "missing_party_score",
          tenantId: profile.tenantId,
          roomTypeId: profile.roomTypeId,
          subject: partyType,
          message: `Missing ${partyType} party score for ${profile.profileKey}.`,
        });
      }
    }
  }

  const interestById = new Map<string, MatchConfigInterest>();
  for (const interest of config.interests) {
    interestById.set(scopeKey(interest.tenantId, interest.interestId), interest);
    if (!INTEREST_BASES.has(interest.scoringBasis)) {
      issues.push({
        code: "unknown_interest",
        tenantId: interest.tenantId,
        subject: interest.interestId,
        message: `Interest "${interest.interestId}" has an unknown scoring basis "${interest.scoringBasis}".`,
      });
    }
  }

  const configuredInterests = config.interests.filter((interest) => interest.scoringBasis === "configured");
  const interestScores = new Set<string>();
  const scoredInterests = new Set<string>();
  for (const row of config.interestScores) {
    const label = roomLabel(row.tenantId, row.roomTypeId);
    const key = `${scopeKey(row.tenantId, row.roomTypeId)}\u0000${row.interestId}`;
    if (interestScores.has(key)) {
      issues.push({
        code: "invalid_interest_score",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.interestId,
        message: `Duplicate interest score for ${label} / ${row.interestId}.`,
      });
    }
    interestScores.add(key);
    if (row.score != null) scoredInterests.add(key);
    if (!interestById.has(scopeKey(row.tenantId, row.interestId))) {
      issues.push({
        code: "unknown_interest",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.interestId,
        message: `Interest score references unknown interest "${row.interestId}" for ${label}.`,
      });
    }
    // The table CHECK requires at least one of score, priority or reason.
    const hasValue = row.score != null || row.priority != null || row.matchReason != null;
    const interest = interestById.get(scopeKey(row.tenantId, row.interestId));
    if (interest && interest.scoringBasis !== "configured" && hasValue) {
      issues.push({
        code: "invalid_interest_score",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.interestId,
        message: `Interest "${row.interestId}" is ${interest.scoringBasis}-driven and must not store a score row for ${label}.`,
      });
    }
    if (!hasValue ||
        !validScore(row.score) ||
        (row.priority != null && (!Number.isInteger(row.priority) || row.priority < 0))) {
      issues.push({
        code: "invalid_interest_score",
        tenantId: row.tenantId,
        roomTypeId: row.roomTypeId,
        subject: row.interestId,
        message: `Interest score for ${label} / ${row.interestId} must use score 0-5, a non-negative integer priority, or a match reason.`,
      });
    }
  }

  // Feature- and group-driven interests are computed from features or group
  // setting; only configured interests need a stored score row.
  for (const profile of profileByRoom.values()) {
    for (const interest of configuredInterests) {
      if (interest.tenantId !== profile.tenantId) continue;
      if (!scoredInterests.has(`${scopeKey(profile.tenantId, profile.roomTypeId)}\u0000${interest.interestId}`)) {
        issues.push({
          code: "missing_interest_score",
          tenantId: profile.tenantId,
          roomTypeId: profile.roomTypeId,
          subject: interest.interestId,
          message: `Missing configured interest score "${interest.interestId}" for ${profile.profileKey}.`,
        });
      }
    }
  }

  const definitions = new Map<string, MatchConfigFeatureDefinition>();
  for (const definition of config.featureDefinitions) {
    definitions.set(scopeKey(definition.tenantId, definition.featureKey), definition);
    if (!FEATURE_MODES.has(definition.evaluationMode)) {
      issues.push({
        code: "invalid_feature_mode",
        tenantId: definition.tenantId,
        subject: definition.featureKey,
        message: `Feature "${definition.featureKey}" has an unknown evaluation mode "${definition.evaluationMode}".`,
      });
    }
  }

  const featureRows = new Set<string>();
  for (const feature of config.features) {
    const label = roomLabel(feature.tenantId, feature.roomTypeId);
    const featureScope = `${scopeKey(feature.tenantId, feature.roomTypeId)}\u0000${feature.featureKey}`;
    if (featureRows.has(featureScope)) {
      issues.push({
        code: "duplicate_feature",
        tenantId: feature.tenantId,
        roomTypeId: feature.roomTypeId,
        subject: feature.featureKey,
        message: `Duplicate feature "${feature.featureKey}" for ${label}.`,
      });
    }
    featureRows.add(featureScope);
    if (!definitions.has(scopeKey(feature.tenantId, feature.featureKey))) {
      issues.push({
        code: "missing_feature_definition",
        tenantId: feature.tenantId,
        roomTypeId: feature.roomTypeId,
        subject: feature.featureKey,
        message: `Feature "${feature.featureKey}" for ${label} has no definition.`,
      });
    }
    if (feature.verified !== true && feature.verified !== false && feature.verified !== 0 && feature.verified !== 1) {
      issues.push({
        code: "invalid_feature_flag",
        tenantId: feature.tenantId,
        roomTypeId: feature.roomTypeId,
        subject: feature.featureKey,
        message: `Feature "${feature.featureKey}" for ${label} must be verified 0 or 1.`,
      });
    }
  }

  const amenityIds = config.amenityIds
    ? new Set(config.amenityIds.map((amenity) => scopeKey(amenity.tenantId, amenity.amenityId)))
    : null;
  const mappedFeatures = new Set<string>();
  for (const mapping of config.featureAmenities) {
    const key = scopeKey(mapping.tenantId, mapping.featureKey);
    mappedFeatures.add(key);
    const definition = definitions.get(key);
    if (!definition) {
      issues.push({
        code: "missing_feature_definition",
        tenantId: mapping.tenantId,
        subject: mapping.featureKey,
        message: `Amenity mapping references undefined feature "${mapping.featureKey}".`,
      });
    } else if (definition.evaluationMode !== "amenity") {
      issues.push({
        code: "unexpected_feature_amenity",
        tenantId: mapping.tenantId,
        subject: mapping.featureKey,
        message: `Feature "${mapping.featureKey}" is ${definition.evaluationMode}, so it must not have amenity mappings.`,
      });
    }
    if (amenityIds && !amenityIds.has(scopeKey(mapping.tenantId, mapping.amenityId))) {
      issues.push({
        code: "unknown_amenity",
        tenantId: mapping.tenantId,
        subject: mapping.amenityId,
        message: `Feature "${mapping.featureKey}" maps to missing amenity "${mapping.amenityId}".`,
      });
    }
  }

  const mappingKeys = new Set(
    config.featureAmenities.map((mapping) => `${scopeKey(mapping.tenantId, mapping.featureKey)}\u0000${mapping.amenityId}`),
  );
  for (const expected of config.expectedFeatureAmenities ?? []) {
    if (expected.amenityId == null) {
      issues.push({
        code: "missing_feature_amenity",
        tenantId: expected.tenantId,
        subject: expected.featureKey,
        message: `Amenity-backed feature "${expected.featureKey}" has no registry amenity for source "${expected.source ?? "unknown"}".`,
      });
    } else if (!mappingKeys.has(`${scopeKey(expected.tenantId, expected.featureKey)}\u0000${expected.amenityId}`)) {
      issues.push({
        code: "missing_feature_amenity",
        tenantId: expected.tenantId,
        subject: expected.featureKey,
        message: `Amenity-backed feature "${expected.featureKey}" is missing its mapping to amenity "${expected.amenityId}".`,
      });
    }
  }

  for (const definition of definitions.values()) {
    if (definition.evaluationMode !== "amenity") continue;
    if (!mappedFeatures.has(scopeKey(definition.tenantId, definition.featureKey))) {
      issues.push({
        code: "missing_feature_amenity",
        tenantId: definition.tenantId,
        subject: definition.featureKey,
        message: `Amenity-backed feature "${definition.featureKey}" has no amenity mapping.`,
      });
    }
  }

  return issues.sort((a, b) =>
    a.code.localeCompare(b.code) ||
    a.tenantId.localeCompare(b.tenantId) ||
    (a.roomTypeId ?? "").localeCompare(b.roomTypeId ?? "") ||
    (a.subject ?? "").localeCompare(b.subject ?? ""),
  );
}
