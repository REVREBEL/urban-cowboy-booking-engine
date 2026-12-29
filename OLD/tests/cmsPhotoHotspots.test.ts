import assert from "node:assert/strict";
import test from "node:test";
import { cmsIconUrl, cmsPhotoKeys } from "../src/lib/cmsPhotoHotspots.ts";
import { cmsHighlightsForPhoto } from "../src/journey/cmsTour.ts";
import type { CmsRoomAmenity, CmsPhotoHotspotMap } from "../src/types/photo-hotspot-cms.ts";

const fileId = "6ac89730346974fa55ed2a44";
const photo = `https://cdn.example.test/${fileId}_room.jpg?width=1600`;

test("imported photo identity remains stable across URLs and responsive variants", () => {
  assert.deepEqual(cmsPhotoKeys(photo), [`file:${fileId}`]);
  assert.deepEqual(cmsPhotoKeys(photo.replace("width=1600", "width=900")), [`file:${fileId}`]);
  assert.equal(cmsPhotoKeys(fileId)[0], `file:${fileId}`);
});

test("wrapped imported filenames retain identities for the canonical asset and source", () => {
  const wrapperId = "6ad658aa4a59edc8f0bb6c42";
  const sourceId = "6acfd9c115bb4e953736bd1c";
  const uploadId = "6acf99a70c36d6a9b4936dac";
  const wrapped = `https://cdn.example.test/${wrapperId}_${sourceId}_${uploadId}_Alpine.jpeg`;
  assert.deepEqual(cmsPhotoKeys(wrapped), [
    `file:${wrapperId}`,
    `file:${sourceId}`,
    `file:${uploadId}`,
  ]);
});

test("D1 amenity and hotspot payloads compose photo highlights", () => {
  const amenities: CmsRoomAmenity[] = [{
    id: "amenity-tub",
    name: "Copper Clawfoot Soaking Tub",
    shortName: "Copper Tub",
    shortDescription: "Soak overlooking the mountains.",
    longDescription: "Hand-finished copper with a view into the trees.",
    iconPath: "/assets/icons/icons-simple/copper_clawfoot_tub.svg",
  }];
  const hotspots: CmsPhotoHotspotMap = {
    [`file:${fileId}`]: [{
      id: "pin-1",
      amenityId: "amenity-tub",
      photoKey: `file:${fileId}`,
      x: 38,
      y: 58,
      order: 1,
    }],
  };
  const highlights = cmsHighlightsForPhoto(photo, amenities, hotspots);
  assert.equal(highlights.length, 1);
  assert.equal(highlights[0].id, "pin-1");
  assert.equal(highlights[0].title, "Copper Tub");
  assert.equal(highlights[0].note, "Soak overlooking the mountains.");
  assert.equal(highlights[0].iconPath, "/assets/icons/icons-simple/copper_clawfoot_tub.svg");
});

test("only checked-in public SVG icon paths are exposed", () => {
  assert.equal(cmsIconUrl("assets/icons/icons-simple/copper_clawfoot_tub.svg"), "/assets/icons/icons-simple/copper_clawfoot_tub.svg");
  assert.equal(cmsIconUrl("/public/assets/icons/icons-simple/copper_clawfoot_tub.svg"), "/assets/icons/icons-simple/copper_clawfoot_tub.svg");
  assert.equal(cmsIconUrl("https://malicious.example/icon.svg"), null);
  assert.equal(cmsIconUrl("assets/icons/../../private.svg"), null);
  assert.equal(cmsIconUrl("javascript:alert(1)"), null);
});
