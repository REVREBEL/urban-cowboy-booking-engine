// COW-151: the shared Highlights / The Benefits catalog reconciles a room's
// complete assignment document under a collection scope. Out-of-scope
// assignments (other categories, unclassified, or removed from the catalog)
// must survive every edit, draft save and publish untouched, while in-scope
// assignments stay fully editable.
import assert from "node:assert/strict";
import test from "node:test";
import {
  appendAssignment,
  splitScopedAssignments,
  swapInScopeAssignments,
} from "../src/dashboard/amenity-assignments.ts";

const allowed = new Set(["rooms-1", "rooms-2"]);
const doc = [
  { amenityId: "rooms-1", displayOrder: 0, excluded: false },
  { amenityId: "estate-tub", displayOrder: 1, excluded: false }, // property category
  { amenityId: "rooms-2", displayOrder: 2, excluded: true },
  { amenityId: "legacy-pin", displayOrder: 5, excluded: false }, // unclassified
];

test("split separates collection-owned assignments from preserved ones", () => {
  const { editable, preserved } = splitScopedAssignments(doc, allowed);
  assert.deepEqual(editable.map((item) => item.amenityId), ["rooms-1", "rooms-2"]);
  assert.deepEqual(preserved.map((item) => item.amenityId), ["estate-tub", "legacy-pin"]);
  // The split never mutates the source document.
  assert.equal(doc.length, 4);
});

test("an empty scope preserves everything instead of dropping it", () => {
  const { editable, preserved } = splitScopedAssignments(doc, new Set());
  assert.deepEqual(editable, []);
  assert.deepEqual(preserved.map((item) => item.amenityId), doc.map((item) => item.amenityId));
});

test("swapping in-scope items keeps preserved entries and their order values", () => {
  const next = swapInScopeAssignments(doc, "rooms-1", "rooms-2");
  assert.deepEqual(next.map((item) => item.amenityId), ["rooms-2", "estate-tub", "rooms-1", "legacy-pin"]);
  // Order values stay with their positions (gaps survive); the amenities swap.
  // rooms-2 takes position 0 with order 0, rooms-1 takes position 2 with order 2.
  assert.equal(next[0].displayOrder, 0);
  assert.equal(next[0].amenityId, "rooms-2");
  assert.equal(next[2].displayOrder, 2);
  assert.equal(next[2].amenityId, "rooms-1");
  // Preserved entries keep both position and order values.
  assert.equal(next[1].displayOrder, 1);
  assert.equal(next[3].displayOrder, 5);
  // The restriction flag rides with its amenity, not its position.
  assert.equal(next.find((item) => item.amenityId === "rooms-2")?.excluded, true);
  assert.equal(next.find((item) => item.amenityId === "rooms-1")?.excluded, false);
  // The original document is not mutated.
  assert.deepEqual(doc.map((item) => item.displayOrder), [0, 1, 2, 5]);
});

test("swapping unknown ids is a safe no-op copy", () => {
  const next = swapInScopeAssignments(doc, "rooms-1", "missing");
  assert.deepEqual(next, doc);
  assert.notEqual(next, doc);
});

test("adding appends after the highest order across the whole document", () => {
  const next = appendAssignment(doc, "rooms-3");
  const added = next[next.length - 1];
  assert.equal(added.amenityId, "rooms-3");
  assert.equal(added.displayOrder, 6); // max(0,1,2,5) + 1
  assert.equal(added.excluded, false);
  assert.deepEqual(next.slice(0, 4), doc);
});

test("a full edit round keeps the document complete for draft save and publish", () => {
  // Simulate the panel: load the published doc, edit the in-scope slice, save
  // the full document back. Preserved assignments must round-trip unchanged.
  const { editable, preserved } = splitScopedAssignments(doc, allowed);
  assert.equal(editable.length, 2);
  const edited = editable.map((item) =>
    item.amenityId === "rooms-1" ? { ...item, excluded: !item.excluded } : item);
  const moved = swapInScopeAssignments(
    [...edited, ...preserved], "rooms-1", "rooms-2");
  const saved = appendAssignment(moved, "rooms-3");

  // Everything the room had is still there exactly once.
  const ids = saved.map((item) => item.amenityId);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [...allowed, "estate-tub", "legacy-pin", "rooms-3"]) {
    assert.ok(ids.includes(id), `${id} must survive the round`);
  }
  // Preserved assignments kept their original order and flags.
  const estate = saved.find((item) => item.amenityId === "estate-tub");
  assert.equal(estate?.displayOrder, 1);
  assert.equal(estate?.excluded, false);
  const legacy = saved.find((item) => item.amenityId === "legacy-pin");
  assert.equal(legacy?.displayOrder, 5);
  // The in-scope edit and the new assignment applied.
  assert.equal(saved.find((item) => item.amenityId === "rooms-1")?.excluded, true);
  assert.equal(saved.find((item) => item.amenityId === "rooms-3")?.displayOrder, 6);
});