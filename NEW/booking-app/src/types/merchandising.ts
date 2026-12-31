import type { RoomTypeGroupKey } from "./accommodations";
import type { PreferenceId } from "./booking-ui";

export type PartyType = "partner" | "friends" | "family" | "solo";
export type MatchInterest = PreferenceId;
export type DogPolicy = "allowed" | "notAllowed" | "unknown";
export type AgePolicy = "adultsOnly21" | "adult21Required" | "none";

export type RecommendationPreferences = {
  party: PartyType;
  dog: boolean;
  interests: [MatchInterest, MatchInterest?];
};

export type RoomFeatureKey =
  | "indoorTub"
  | "outdoorSoak"
  | "privateDeck"
  | "scenicView"
  | "ownPlace"
  | "simpleCozy"
  | "heatedFloors"
  | "fireplace"
  | "fullKitchen"
  | "separateLivingRoom";

export type RoomFeatures = Partial<Record<RoomFeatureKey, boolean>>;

export interface RoomMerchandising {
  key: string;
  mewsRoomTypeId: string;
  legacyNames: string[];
  roomTypeGroupKey: RoomTypeGroupKey;
  cardTagline?: string;
  cardDescription?: string;
  dogPolicy: DogPolicy;
  agePolicy: AgePolicy;
  partyScores: Record<PartyType, number>;
  interestScores: Partial<Record<MatchInterest, number>>;
  interestPriority: Partial<Record<MatchInterest, number>>;
  features: RoomFeatures;
  matchReasons: Partial<Record<MatchInterest, string>>;
}

export type MerchandisingBindingSource = "mewsRoomTypeId" | "legacyName";

export interface ResolvedRoomMerchandising {
  merchandising: RoomMerchandising;
  source: MerchandisingBindingSource;
}
