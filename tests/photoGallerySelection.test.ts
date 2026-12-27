import assert from "node:assert/strict";
import test from "node:test";
import { photoGalleryForRoom, photoSourceFromUrl, selectPhotoImages } from "../src/data/photoGalleries.ts";
import type { RoomTypeCmsGalleryMap } from "../src/types/room-type-cms.ts";

const first = "https://images.example.test/hero.webp";
const second = "https://images.example.test/portrait.jpg";

test("published D1 editorial gallery images are selected in order, while Mews remains selectable", () => {
  const galleries: RoomTypeCmsGalleryMap = {
    "mews-room-a": { roomTypeId: "mews-room-a", images: [first, second] },
  };
  const original = ["https://images.mews.com/mews-image?width=1600"];
  assert.deepEqual(selectPhotoImages(original, photoGalleryForRoom("mews-room-a", galleries), "editorial"), {
    images: [first, second],
    photoSource: "editorial",
  });
  assert.deepEqual(selectPhotoImages(original, galleries["mews-room-a"], "mews"), {
    images: original,
    photoSource: "mews",
  });
  assert.deepEqual(selectPhotoImages(original, undefined, "editorial"), {
    images: original,
    photoSource: "mews",
  });
  assert.deepEqual(selectPhotoImages([], undefined, "editorial"), {
    images: [],
    photoSource: "fallback",
  });
});

test("Studio demo aliases resolve published D1 galleries without changing booking identifiers", () => {
  const demoRoomId = "demo-alpine";
  const canonicalRoomId = "9cbb022a-742f-4abe-9586-b10600706caf";
  const galleries = {
    [canonicalRoomId]: { roomTypeId: canonicalRoomId, images: [first] },
  };
  assert.equal(photoGalleryForRoom(demoRoomId, galleries, true)?.images[0], first);
  assert.equal(photoGalleryForRoom(demoRoomId, galleries, false), undefined);
  assert.equal(photoSourceFromUrl(), "editorial");
});
