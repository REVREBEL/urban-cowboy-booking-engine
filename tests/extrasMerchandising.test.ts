// COW-158: extras/upgrades merchandising resolution contract.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clampRequestedUnits,
  compareExtras,
  extraLocationIds,
  findMewsAuthorityFields,
  groupExtrasByMewsProduct,
  isExtraAvailableAt,
  isUpgradeAvailableAt,
  merchandiseExtra,
  merchandiseExtras,
  mewsProductIdOf,
  normalizeExtraQuantity,
  orderExtras,
  orderUpgrades,
  resolveExtraDescription,
  resolveExtraForMewsProduct,
  resolveExtraMedia,
  resolveExtraName,
  resolveExtraSlug,
} from "../src/lib/extrasMerchandising.ts";
import type { ExtraContract } from "../src/types/d1-contracts.ts";

function extra(overrides: Partial<ExtraContract> = {}): ExtraContract {
  return {
    id: "extra-1",
    tenantId: "urban-cowboy",
    name: "Chocolate Truffles",
    longDescription: "Six handpicked truffles.",
    mewsProductId: "mews-truffles",
    iconMediaAssetId: null,
    quantityCap: null,
    sortOrder: 0,
    status: "published",
    createdAt: "2026-01-01 00:00:00",
    updatedAt: "2026-01-01 00:00:00",
    itemName: null,
    shortDescription: null,
    slug: null,
    enableQuantity: null,
    ...overrides,
  };
}

const assignment = (extraId: string, locationId: string) => ({
  updatedAt: "2026-01-01 00:00:00",
  tenantId: "urban-cowboy",
  locationId,
  extraId,
});

test("name resolution prefers item_name, then name, then the row id", () => {
  assert.equal(resolveExtraName(extra({ itemName: "  Truffles  " })), "Truffles");
  assert.equal(resolveExtraName(extra({ itemName: "   " })), "Chocolate Truffles");
  assert.equal(resolveExtraName(extra({ itemName: null, name: " " })), "extra-1");
});

test("slug resolution never falls back to a Mews id", () => {
  assert.equal(resolveExtraSlug(extra({ slug: "truffles" })), "truffles");
  assert.equal(resolveExtraSlug(extra({ slug: null, id: "extra-9" })), "extra-9");
});

test("card copy prefers short description and detail copy prefers long description", () => {
  const row = extra({ shortDescription: "Short", longDescription: "Long" });
  assert.equal(resolveExtraDescription(row, "card"), "Short");
  assert.equal(resolveExtraDescription(row, "detail"), "Long");
  assert.equal(
    resolveExtraDescription(extra({ shortDescription: null, longDescription: "Long" }), "card"),
    "Long",
  );
  assert.equal(
    resolveExtraDescription(extra({ shortDescription: "Short", longDescription: null }), "detail"),
    "Short",
  );
});

test("extras order by sort_order, resolved name, then id", () => {
  const rows = [
    extra({ id: "c", sortOrder: 2, name: "C" }),
    extra({ id: "b", sortOrder: 1, name: "Zulu" }),
    extra({ id: "a", sortOrder: 1, name: "Alpha" }),
    extra({ id: "d", sortOrder: 1, name: "Alpha" }),
  ];
  assert.deepEqual(orderExtras(rows).map((row) => row.id), ["a", "d", "b", "c"]);
  assert.deepEqual(orderExtras([...rows].reverse()).map((row) => row.id), ["a", "d", "b", "c"]);
  assert.equal(compareExtras(rows[0]!, rows[0]!), 0);
});

test("upgrades order by priority descending, then name and id", () => {
  const rows = [
    { id: "low", name: "Low", priority: 1 },
    { id: "high-b", name: "Suite", priority: 9 },
    { id: "high-a", name: "Suite", priority: 9 },
  ];
  assert.deepEqual(orderUpgrades(rows).map((row) => row.id), ["high-a", "high-b", "low"]);
});

test("no assignment rows means tenant-wide; assignments restrict the extra", () => {
  const assignments = [assignment("extra-1", "catskills")];
  assert.deepEqual(extraLocationIds(assignments, "extra-1"), ["catskills"]);
  assert.equal(isExtraAvailableAt(assignments, "extra-1", "catskills"), true);
  assert.equal(isExtraAvailableAt(assignments, "extra-1", "denver"), false);
  assert.equal(isExtraAvailableAt(assignments, "extra-1", null), true);
  assert.equal(isExtraAvailableAt([], "extra-2", "denver"), true);
});

test("upgrades use their direct location with NULL as tenant-wide", () => {
  assert.equal(isUpgradeAvailableAt({ locationId: "catskills" }, "catskills"), true);
  assert.equal(isUpgradeAvailableAt({ locationId: "catskills" }, "denver"), false);
  assert.equal(isUpgradeAvailableAt({ locationId: null }, "denver"), true);
});

test("quantity stays a one-unit booking unless explicitly enabled above one", () => {
  assert.deepEqual(normalizeExtraQuantity({ enableQuantity: null, quantityCap: 4 }), {
    enabled: false,
    cap: 1,
  });
  assert.deepEqual(normalizeExtraQuantity({ enableQuantity: false, quantityCap: 4 }), {
    enabled: false,
    cap: 1,
  });
  assert.deepEqual(normalizeExtraQuantity({ enableQuantity: true, quantityCap: 1 }), {
    enabled: false,
    cap: 1,
  });
  assert.deepEqual(normalizeExtraQuantity({ enableQuantity: true, quantityCap: 0 }), {
    enabled: false,
    cap: 1,
  });
  assert.deepEqual(normalizeExtraQuantity({ enableQuantity: true, quantityCap: 4 }), {
    enabled: true,
    cap: 4,
  });
  // A fractional source value never yields a fractional request ceiling.
  assert.deepEqual(normalizeExtraQuantity({ enableQuantity: true, quantityCap: 3.7 }), {
    enabled: true,
    cap: 3,
  });
});

test("requested units are clamped into the policy range", () => {
  const policy = { enabled: true, cap: 4 };
  assert.equal(clampRequestedUnits(policy, null), 1);
  assert.equal(clampRequestedUnits(policy, 0), 1);
  assert.equal(clampRequestedUnits(policy, 3), 3);
  assert.equal(clampRequestedUnits(policy, 99), 4);
  assert.equal(clampRequestedUnits({ enabled: false, cap: 1 }, 5), 1);
  // Form values may arrive as strings; they are coerced, not silently reset.
  assert.equal(clampRequestedUnits(policy, "3"), 3);
  assert.equal(clampRequestedUnits(policy, " 2 "), 2);
  assert.equal(clampRequestedUnits(policy, ""), 1);
  assert.equal(clampRequestedUnits(policy, "abc"), 1);
});

test("Mews product references group aliases and keep unbound rows separate", () => {
  const rows = [
    extra({ id: "cake", mewsProductId: "shared" }),
    extra({ id: "smores", mewsProductId: "shared" }),
    extra({ id: "wine", mewsProductId: "wine" }),
    extra({ id: "draft", mewsProductId: null }),
  ];
  const { bound, unbound } = groupExtrasByMewsProduct(rows);
  assert.equal(bound.get("shared")?.length, 2);
  assert.equal(bound.get("wine")?.length, 1);
  assert.deepEqual(unbound.map((row) => row.id), ["draft"]);
  assert.equal(mewsProductIdOf(extra({ mewsProductId: "  " })), null);
  assert.equal(resolveExtraForMewsProduct(rows, "shared", "smores")?.id, "smores");
  assert.equal(resolveExtraForMewsProduct(rows, "shared")?.id, "cake");
  assert.equal(resolveExtraForMewsProduct(rows, "missing"), null);
  // Rows carrying a status resolve to published cards only.
  const withStatus = [
    extra({ id: "draft-cake", mewsProductId: "shared", status: "draft", sortOrder: 0 }),
    extra({ id: "archived-cake", mewsProductId: "shared", status: "archived", sortOrder: 1 }),
    extra({ id: "live-cake", mewsProductId: "shared", status: "published", sortOrder: 9 }),
  ];
  assert.equal(resolveExtraForMewsProduct(withStatus, "shared")?.id, "live-cake");
  assert.equal(resolveExtraForMewsProduct(withStatus, "shared", "draft-cake")?.id, "live-cake");
});

test("the authority guard flags price or availability fields on D1 payloads", () => {
  assert.deepEqual(findMewsAuthorityFields({ id: "x", name: "Y" }), []);
  assert.deepEqual(findMewsAuthorityFields({ id: "x", price: 10, availability: 2 }), [
    "price",
    "availability",
  ]);
  const merchandised = merchandiseExtra(extra());
  assert.deepEqual(findMewsAuthorityFields(merchandised.extra as unknown as Record<string, unknown>), []);
});

test("media resolution prefers ordered placements, skips excluded, falls back to the icon", () => {
  const placements = [
    { mediaAssetId: "second", placementType: "extra_card", displayOrder: 2 },
    { mediaAssetId: "first", placementType: "extra_hero", displayOrder: 1, altTextOverride: "Hero" },
    { mediaAssetId: "excluded", placementType: "extra_hero", displayOrder: 0, excluded: true },
  ];
  assert.deepEqual(resolveExtraMedia(extra(), placements), {
    mediaAssetId: "first",
    placementType: "extra_hero",
    altText: "Hero",
    caption: null,
    description: null,
    source: "placement",
  });
  assert.equal(resolveExtraMedia(extra({ iconMediaAssetId: "icon-1" }), placements)?.mediaAssetId, "first");
  assert.deepEqual(
    resolveExtraMedia(extra({ iconMediaAssetId: "icon-1" }), []),
    { mediaAssetId: "icon-1", placementType: null, altText: null, caption: null, description: null, source: "icon" },
  );
  assert.equal(resolveExtraMedia(extra({ iconMediaAssetId: null }), []), null);
});

test("the list view filters unpublished rows, applies property scope and orders", () => {
  const rows = [
    extra({ id: "b", sortOrder: 2 }),
    extra({ id: "a", sortOrder: 1 }),
    extra({ id: "draft", status: "draft" }),
    extra({ id: "denver-only", sortOrder: 3 }),
  ];
  const assignments = [assignment("denver-only", "denver")];
  assert.deepEqual(
    merchandiseExtras(rows, { assignments, locationId: "catskills" }).map((row) => row.id),
    ["a", "b"],
  );
  assert.deepEqual(
    merchandiseExtras(rows, { assignments, locationId: "denver" }).map((row) => row.id),
    ["a", "b", "denver-only"],
  );
  assert.deepEqual(
    merchandiseExtras(rows, { locationId: null }).map((row) => row.id),
    ["a", "b", "denver-only"],
  );
});

test("merchandising is bookable only with a Mews product reference", () => {
  assert.equal(merchandiseExtra(extra()).bookable, true);
  assert.equal(merchandiseExtra(extra({ mewsProductId: null })).bookable, false);
  assert.equal(merchandiseExtra(extra({ mewsProductId: "  " })).bookable, false);
});

test("booking regression: Mews still receives a product id set, never a quantity", () => {
  const root = new URL("../", import.meta.url);
  const sources = [
    readFileSync(new URL("worker/mews/pricing.ts", root), "utf8"),
    readFileSync(new URL("worker/mews/reservation-price.ts", root), "utf8"),
    readFileSync(new URL("worker/mews/reservation.ts", root), "utf8"),
  ];
  for (const source of sources) {
    assert.match(source, /ProductIds/);
    // Duplicates can never become a Mews quantity.
    assert.match(source, /new Set\(/);
    assert.doesNotMatch(source, /ProductIds\s*:\s*\w*[Qq]uantity/);
    assert.doesNotMatch(source, /Quantity\s*:/);
  }
});
