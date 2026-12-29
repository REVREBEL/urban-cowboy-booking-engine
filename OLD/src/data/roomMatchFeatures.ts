import type { RoomFeatureKey } from "../types/merchandising";

export type MatchFeatureEvaluationMode = "amenity" | "curated" | "derived";

export type MatchFeatureDefinition = {
  key: RoomFeatureKey;
  name: string;
  /**
   * amenity: resolved from canonical amenity ownership.
   * curated: a verified fact maintained on the Room Type profile.
   * derived: computed from other matching or property records.
   */
  evaluationMode: MatchFeatureEvaluationMode;
  /** Canonical amenities_features names that back an amenity signal. */
  amenityNames: readonly string[];
};

/**
 * Canonical matching feature vocabulary.
 *
 * Mirrors match_feature_definitions and match_feature_amenities in
 * migrations/0011_room_match_configuration.sql. Curated facts deliberately have
 * no amenity mapping: they are verified on room_match_features instead of being
 * inferred from an amenity name.
 */
export const MATCH_FEATURE_DEFINITIONS: readonly MatchFeatureDefinition[] = [
  {
    key: "indoorTub",
    name: "Indoor soaking tub",
    evaluationMode: "amenity",
    amenityNames: ["Copper Clawfoot Soaking Tub"],
  },
  {
    key: "outdoorSoak",
    name: "Outdoor soaking tub",
    evaluationMode: "amenity",
    amenityNames: ["Outdoor Cedar Soaking Tub"],
  },
  {
    key: "privateDeck",
    name: "Private deck or balcony",
    evaluationMode: "amenity",
    amenityNames: ["Private Outdoor Deck & Porch", "Walden Private Balcony"],
  },
  {
    key: "scenicView",
    name: "Scenic mountain view",
    evaluationMode: "amenity",
    amenityNames: ["Mountain Views"],
  },
  {
    key: "ownPlace",
    name: "Independent own place",
    evaluationMode: "curated",
    amenityNames: [],
  },
  {
    key: "simpleCozy",
    name: "Simple cozy room",
    evaluationMode: "curated",
    amenityNames: [],
  },
  {
    key: "heatedFloors",
    name: "Heated floors",
    evaluationMode: "amenity",
    amenityNames: ["Radiant Heated Bathroom Floors"],
  },
  {
    key: "fireplace",
    name: "Fireplace or wood stove",
    evaluationMode: "amenity",
    amenityNames: ["Enameled Gas Fireplace", "River Stone Hearth Fireplace", "Cast Iron Wood Stove"],
  },
  {
    key: "fullKitchen",
    name: "Full kitchen",
    evaluationMode: "amenity",
    amenityNames: ["Full Kitchen & Dining Area", "Chalet Full Kitchen", "Chalet Kitchen with Breakfast Bar"],
  },
  {
    key: "separateLivingRoom",
    name: "Separate living room",
    evaluationMode: "amenity",
    amenityNames: [
      "Separate Living Room",
      "Chalet Living Room",
      "Lodge Penthouse Living Room",
      "Slide Mountain Downstairs Living Room",
      "Slide Mountain Haus Upstairs Living Room",
    ],
  },
];
