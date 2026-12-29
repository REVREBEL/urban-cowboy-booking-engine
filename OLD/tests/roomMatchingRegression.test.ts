// COW-154: scoring validation and guest recommendation regressions.
import assert from "node:assert/strict";
import test from "node:test";
import { MATCH_FEATURE_DEFINITIONS } from "../src/data/roomMatchFeatures.ts";
import { roomTypeGroupSupportsMinimalDistractions } from "../src/data/roomTypeGroups.ts";
import {
  interestScore,
  isRoomRecommendationEligible,
  rankRecommendedRooms,
  recommendationScore,
} from "../src/lib/roomMatching.ts";
import { ROOM_MERCHANDISING, merchandisingForKey } from "../src/lib/roomMerchandising.ts";
import type { ShapedRoom } from "../src/types/mews.ts";
import type {
  MatchInterest,
  PartyType,
  RecommendationPreferences,
  RoomMerchandising,
} from "../src/types/merchandising.ts";

const PARTIES: PartyType[] = ["partner", "friends", "family", "solo"];
const CONFIGURED_INTERESTS: MatchInterest[] = [
  "connection-with-nature",
  "indoor-sanctuaries",
  "scenic-mountain-views",
  "simple-comforts",
  "your-own-hideaway",
];
const FEATURE_INTERESTS: MatchInterest[] = ["spaces-for-connection", "spaces-to-gather"];
const GROUP_INTERESTS: MatchInterest[] = ["minimal-distractions"];

function room(key: string, price = 500): ShapedRoom {
  const merchandising = merchandisingForKey(key);
  assert.ok(merchandising, `Missing merchandising fixture: ${key}`);
  return {
    roomTypeId: `room-type-${key}`,
    categoryId: `room-type-${key}`,
    name: merchandising.legacyNames[0],
    description: "",
    imageIds: [],
    normalBedCount: 1,
    extraBedCount: 0,
    roomClass: "Room",
    spaceType: "Room",
    availableRoomCount: 1,
    capacity: 2,
    rates: [],
    fromGross: price,
    property: null,
    merchandising,
    merchandisingSource: "mewsRoomTypeId",
  };
}

function allRooms(): ShapedRoom[] {
  return ROOM_MERCHANDISING.map((merchandising, index) => room(merchandising.key, 100 + index));
}

function rank(
  interests: [MatchInterest, MatchInterest?],
  party: PartyType = "partner",
  search: { children?: number; infants?: number; dog?: boolean } = {},
): ShapedRoom[] {
  return rankRecommendedRooms(
    allRooms(),
    { party, dog: false, interests },
    { children: search.children ?? 0, infants: search.infants ?? 0, dogRequested: search.dog },
  );
}

const keys = (rooms: ShapedRoom[]) => rooms.map((entry) => entry.merchandising?.key);

test("every merchandising score is a complete integer 0-5 value", () => {
  for (const room of ROOM_MERCHANDISING) {
    for (const party of PARTIES) {
      const score = room.partyScores[party];
      assert.ok(Number.isInteger(score) && score >= 0 && score <= 5, `${room.key} / ${party}: ${score}`);
    }
    for (const interest of CONFIGURED_INTERESTS) {
      const score = room.interestScores[interest];
      assert.ok(Number.isInteger(score) && (score as number) >= 0 && (score as number) <= 5, `${room.key} / ${interest}: ${score}`);
    }
    for (const [interest, priority] of Object.entries(room.interestPriority)) {
      assert.ok(Number.isInteger(priority) && (priority as number) >= 0, `${room.key} / ${interest} priority: ${priority}`);
    }
    const defined = new Set(MATCH_FEATURE_DEFINITIONS.map((definition) => definition.key));
    for (const feature of Object.keys(room.features)) {
      assert.ok(defined.has(feature as never), `${room.key} uses undefined feature ${feature}`);
    }
  }
});

test("configured interests read the stored score; feature and group interests derive", () => {
  const lodgePenthouse = merchandisingForKey("lodge-penthouse-suite")!;
  const waldenKing = merchandisingForKey("walden-king")!;
  const chalet = merchandisingForKey("chalet")!;
  const forestHouseQueen = merchandisingForKey("forest-house-queen")!;
  const lodgeKing = merchandisingForKey("lodge-king")!;

  assert.equal(interestScore(lodgePenthouse, "scenic-mountain-views"), lodgePenthouse.interestScores["scenic-mountain-views"]);
  assert.equal(interestScore(lodgePenthouse, "spaces-for-connection"), 5);
  assert.equal(interestScore(waldenKing, "spaces-for-connection"), 0);
  assert.equal(interestScore(chalet, "spaces-to-gather"), 5);
  assert.equal(interestScore(waldenKing, "spaces-to-gather"), 0);
  assert.equal(interestScore(forestHouseQueen, "minimal-distractions"), roomTypeGroupSupportsMinimalDistractions("forest-house") ? 5 : 0);
  assert.equal(interestScore(lodgeKing, "minimal-distractions"), 0);
});

function ladder(interest: MatchInterest): string[] {
  return ROOM_MERCHANDISING
    .filter((room) => room.interestPriority[interest] != null)
    .sort((a, b) => a.interestPriority[interest]! - b.interestPriority[interest]!)
    .map((room) => room.key);
}

test("documented single-interest ladders keep their order", () => {
  assert.deepEqual(ladder("indoor-sanctuaries"), [
    "alpine-bathing-suite",
    "alpine-bathing-suite-den",
    "alpine-penthouse-bathing-suite",
    "lodge-penthouse-suite",
    "cabin",
    "lodge-3-bedroom-suite",
  ]);
  assert.deepEqual(ladder("connection-with-nature"), [
    "walden-forest-bathing-suite",
    "walden-sunrise-bathing-suite",
    "walden-forest-bathing-suite-den",
    "chalet",
  ]);
  assert.deepEqual(ladder("your-own-hideaway"), [
    "cabin",
    "chalet",
    "mountain-view-haus-2-bedroom",
    "opas-cabin-2-bedroom",
    "slide-mountain-haus-5-room",
    "mountain-view-haus-4-bedroom",
    "opas-cabin-4-bedroom",
    "slide-mountain-haus-2-bedroom",
  ]);
  assert.deepEqual(ladder("scenic-mountain-views"), [
    "walden-sunrise-bathing-suite",
    "alpine-bathing-suite-den",
    "alpine-penthouse-bathing-suite",
    "lodge-penthouse-suite",
    "alpine-bathing-suite",
    "mountain-view-haus-2-bedroom",
    "mountain-view-haus-4-bedroom",
    "lodge-3-bedroom-suite",
    "walden-forest-bathing-suite",
    "forest-house-king",
    "chalet",
    "slide-mountain-haus-double-queen",
    "walden-king",
    "lodge-2-bedroom",
    "lodge-king",
  ]);
  assert.deepEqual(ladder("simple-comforts"), [
    "slide-mountain-haus-double-queen",
    "forest-house-queen",
    "walden-king",
    "lodge-king",
    "forest-house-king",
    "slide-mountain-haus-2-bedroom",
    "opas-cabin-2-bedroom",
    "lodge-2-bedroom",
  ]);

  assert.deepEqual(keys(rank(["indoor-sanctuaries"])).slice(0, 3), [
    "alpine-bathing-suite",
    "alpine-bathing-suite-den",
    "alpine-penthouse-bathing-suite",
  ]);
  assert.deepEqual(keys(rank(["scenic-mountain-views"])).slice(0, 3), [
    "walden-sunrise-bathing-suite",
    "alpine-bathing-suite-den",
    "alpine-penthouse-bathing-suite",
  ]);
  assert.deepEqual(keys(rank(["your-own-hideaway"])).slice(0, 2), ["cabin", "chalet"]);
});

test("two-interest intersection bonus reproduces the documented examples", () => {
  assert.equal(keys(rank(["connection-with-nature", "your-own-hideaway"]))[0], "chalet");
  assert.equal(keys(rank(["indoor-sanctuaries", "your-own-hideaway"]))[0], "cabin");
  assert.equal(keys(rank(["connection-with-nature", "scenic-mountain-views"]))[0], "walden-sunrise-bathing-suite");
  assert.equal(keys(rank(["your-own-hideaway", "scenic-mountain-views"], "partner"))[0], "mountain-view-haus-2-bedroom");
});

test("recommendation score follows the documented interest-first formula", () => {
  const synthetic: RoomMerchandising = {
    key: "synthetic",
    mewsRoomTypeId: "synthetic",
    legacyNames: ["Synthetic"],
    roomTypeGroupKey: "lodge",
    dogPolicy: "allowed",
    agePolicy: "none",
    partyScores: { partner: 5, friends: 0, family: 0, solo: 0 },
    interestScores: { "indoor-sanctuaries": 5, "connection-with-nature": 2 },
    interestPriority: {},
    features: {},
    matchReasons: {},
  };
  const shaped: ShapedRoom = { ...room("lodge-king"), merchandising: synthetic };

  assert.equal(recommendationScore(shaped, { party: "partner", dog: false, interests: ["indoor-sanctuaries"] }), 60);
  assert.equal(recommendationScore(shaped, { party: "friends", dog: false, interests: ["indoor-sanctuaries"] }), 50);
  assert.equal(recommendationScore(shaped, { party: "partner", dog: false, interests: ["indoor-sanctuaries", "connection-with-nature"] }), 100);

  synthetic.interestScores["connection-with-nature"] = 5;
  assert.equal(recommendationScore(shaped, { party: "partner", dog: false, interests: ["indoor-sanctuaries", "connection-with-nature"] }), 160);

  synthetic.interestScores["connection-with-nature"] = 3;
  synthetic.partyScores.partner = 0;
  assert.equal(recommendationScore(shaped, { party: "partner", dog: false, interests: ["indoor-sanctuaries", "connection-with-nature"] }), 100);
});

test("priority, then price, then input order break score ties", () => {
  const preferences: RecommendationPreferences = { party: "partner", dog: false, interests: ["scenic-mountain-views"] };
  const search = { children: 0, infants: 0 };
  const [first, second] = rank(["scenic-mountain-views"]);

  const sameScore = rankRecommendedRooms([room(second.merchandising!.key, 100), room(first.merchandising!.key, 500)], preferences, search);
  assert.deepEqual(keys(sameScore), [first.merchandising!.key, second.merchandising!.key]);

  const samePriority = [room("alpine-bathing-suite", 500), room("alpine-bathing-suite", 100)];
  const byPrice = rankRecommendedRooms(samePriority, preferences, search);
  assert.equal(byPrice[0].fromGross, 100);

  const identical = [room("alpine-bathing-suite", 300), room("alpine-bathing-suite", 300)];
  assert.deepEqual(rankRecommendedRooms(identical, preferences, search).map((entry) => entry.roomTypeId), identical.map((entry) => entry.roomTypeId));
});

test("party type is a preference and never removes inventory", () => {
  for (const party of PARTIES) {
    const ranked = rankRecommendedRooms(allRooms(), { party, dog: false, interests: ["simple-comforts"] }, { children: 0, infants: 0 });
    assert.equal(ranked.length, ROOM_MERCHANDISING.length, party);
  }
});

test("dog and child eligibility stay hard filters independent of interest and party", () => {
  const dogFriendly = ROOM_MERCHANDISING.filter((entry) => entry.dogPolicy === "allowed").map((entry) => entry.key).sort();
  assert.deepEqual(keys(rank(["simple-comforts"], "partner", { dog: true })).sort(), dogFriendly);

  const withoutChildren = ROOM_MERCHANDISING.filter((entry) => entry.agePolicy !== "adultsOnly21").map((entry) => entry.key).sort();
  assert.deepEqual(keys(rank(["simple-comforts"], "family", { children: 1 })).sort(), withoutChildren);
  assert.deepEqual(keys(rank(["simple-comforts"], "family", { infants: 1 })).sort(), withoutChildren);

  for (const key of ["alpine-bathing-suite", "walden-king"]) {
    const entry = merchandisingForKey(key)!;
    assert.equal(entry.agePolicy, "adultsOnly21");
    assert.equal(isRoomRecommendationEligible(room(key), { party: "family", dog: false, interests: ["simple-comforts"] }, { children: 1, infants: 0 }), false);
  }
  const lodge = merchandisingForKey("lodge-king")!;
  assert.equal(lodge.agePolicy, "adult21Required");
  assert.equal(isRoomRecommendationEligible(room("lodge-king"), { party: "family", dog: false, interests: ["simple-comforts"] }, { children: 1, infants: 0 }), true);
});

test("eligibility ignores party and interests while scoring ignores dog and age", () => {
  const entry = room("forest-house-queen");
  const search = { children: 0, infants: 0 };
  assert.equal(
    isRoomRecommendationEligible(entry, { party: "partner", dog: false, interests: ["scenic-mountain-views"] }, search),
    isRoomRecommendationEligible(entry, { party: "solo", dog: false, interests: ["simple-comforts"] }, search),
  );
  // Dog and age requests do change eligibility, but never the preference score.
  const withDog: RecommendationPreferences = { party: "partner", dog: true, interests: ["scenic-mountain-views"] };
  assert.equal(isRoomRecommendationEligible(entry, withDog, search), false);
  assert.equal(recommendationScore(entry, withDog), recommendationScore(entry, { ...withDog, dog: false }));
});
