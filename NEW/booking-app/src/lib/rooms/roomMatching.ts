import { roomTypeGroupSupportsMinimalDistractions } from "./roomTypeGroups";
import type { ShapedRoom } from "@/types/mews";
import type { MatchInterest, RecommendationPreferences, RoomMerchandising } from "@/types/merchandising";

export type RecommendationSearchContext = {
  children: number;
  infants: number;
  dogRequested?: boolean;
};

export function interestScore(merchandising: RoomMerchandising, interest: MatchInterest): number {
  const configured = merchandising.interestScores[interest];
  if (configured != null) return configured;
  if (interest === "spaces-for-connection") return merchandising.features.separateLivingRoom ? 5 : 0;
  if (interest === "spaces-to-gather") return merchandising.features.fullKitchen ? 5 : 0;
  if (interest === "minimal-distractions") {
    return roomTypeGroupSupportsMinimalDistractions(merchandising.roomTypeGroupKey) ? 5 : 0;
  }
  return 0;
}

function priorityScore(merchandising: RoomMerchandising, interests: [MatchInterest, MatchInterest?]): number {
  let sum = merchandising.interestPriority[interests[0]] ?? 99;
  if (interests[1]) sum += merchandising.interestPriority[interests[1]] ?? 99;
  return sum;
}

export function isRoomRecommendationEligible(
  room: ShapedRoom,
  preferences: RecommendationPreferences | null,
  search: RecommendationSearchContext,
): boolean {
  const merchandising = room.merchandising;
  if (merchandising?.agePolicy === "adultsOnly21" && (search.children > 0 || search.infants > 0)) {
    return false;
  }
  if (preferences?.dog || search.dogRequested) {
    if (!merchandising || merchandising.dogPolicy !== "allowed") return false;
  }
  return true;
}

export function recommendationScore(room: ShapedRoom, preferences: RecommendationPreferences): number {
  const merchandising = room.merchandising;
  if (!merchandising) return Number.NEGATIVE_INFINITY;
  const [primary, secondary] = preferences.interests;
  const primaryFit = interestScore(merchandising, primary);
  const partyFit = merchandising.partyScores[preferences.party] ?? 0;
  let score = primaryFit * 10 + partyFit * 2;
  if (secondary) {
    const secondaryFit = interestScore(merchandising, secondary);
    score += secondaryFit * 10;
    const high = Math.max(primaryFit, secondaryFit);
    const low = Math.min(primaryFit, secondaryFit);
    if (primaryFit >= 4 && secondaryFit >= 4) score += 50;
    else if (high >= 4 && low >= 2) score += 20;
  }
  return score;
}

export function rankRecommendedRooms(
  rooms: ShapedRoom[],
  preferences: RecommendationPreferences | null,
  search: RecommendationSearchContext,
): ShapedRoom[] {
  const eligible = rooms.filter((room) => isRoomRecommendationEligible(room, preferences, search));
  if (!preferences || eligible.length <= 1) return eligible;
  const indices = eligible.map((_, idx) => idx);
  const scores = eligible.map((room) => recommendationScore(room, preferences));
  const priorities = eligible.map((room) =>
    room.merchandising ? priorityScore(room.merchandising, preferences.interests) : 999,
  );
  const prices = eligible.map((room) => room.fromGross ?? Number.POSITIVE_INFINITY);
  indices.sort((a, b) => {
    if (scores[a] !== scores[b]) return scores[b] - scores[a];
    if (priorities[a] !== priorities[b]) return priorities[a] - priorities[b];
    if (prices[a] !== prices[b]) return prices[a] - prices[b];
    return a - b;
  });
  return indices.map((idx) => eligible[idx]);
}
