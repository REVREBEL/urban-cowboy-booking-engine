import test from "node:test";
import assert from "node:assert/strict";
import { classifyInstagramUrl, applyInstagramDefaults } from "../src/lib/instagram.ts";
import { sanitizeRichText, richTextToPlainText } from "../src/lib/rich-text.ts";
import { instagramPostSchema } from "../src/types/editor-contracts.ts";

const basePost = {
  name: "Instagram 20",
  slug: "instagram-20",
  mediaType: "post",
  caption: "Book direct, midweek, 20% off",
  captionRichText: "<p>Book direct &amp; save</p>",
  instagramUrl: "https://www.instagram.com/urbancowboylodge/p/Da3ai7Uh_FS/",
  shortcode: "Da3ai7Uh_FS",
  instagramUsername: "urbancowboylodge",
  sortOrder: 20,
  status: "draft",
};

test("classifyInstagramUrl derives shortcode and media type from the permalink route", () => {
  assert.deepEqual(
    classifyInstagramUrl("https://www.instagram.com/urbancowboylodge/p/Da3ai7Uh_FS/"),
    { shortcode: "Da3ai7Uh_FS", mediaType: "post" },
  );
  assert.deepEqual(
    classifyInstagramUrl("https://www.instagram.com/urbancowboylodge/reel/Da3fg8BPPt1/"),
    { shortcode: "Da3fg8BPPt1", mediaType: "reel" },
  );
  assert.deepEqual(
    classifyInstagramUrl("https://www.instagram.com/urbancowboylodge/tv/Da3fg8BPPt1/"),
    { shortcode: "Da3fg8BPPt1", mediaType: "unknown" },
  );
  assert.deepEqual(classifyInstagramUrl("not a url"), { shortcode: null, mediaType: "unknown" });
});

test("applyInstagramDefaults fills only missing classification", () => {
  const derived = applyInstagramDefaults({
    instagramUrl: "https://www.instagram.com/urbancowboylodge/reel/Da3fg8BPPt1/",
    shortcode: "",
    mediaType: "unknown",
  });
  assert.equal(derived.shortcode, "Da3fg8BPPt1");
  assert.equal(derived.mediaType, "reel");

  const explicit = applyInstagramDefaults({
    instagramUrl: "https://www.instagram.com/urbancowboylodge/reel/Da3fg8BPPt1/",
    shortcode: "EditorChosen1",
    mediaType: "post",
  });
  assert.equal(explicit.shortcode, "EditorChosen1");
  assert.equal(explicit.mediaType, "post");
});

test("sanitizeRichText strips active content and unsafe attributes", () => {
  const dirty = '<p onclick="alert(1)">Hello <strong>world</strong><script>alert(2)</script>'
    + '<a href="javascript:alert(3)" target="_blank">bad</a>'
    + '<a href="https://example.com" target="_blank">good</a></p>';
  const clean = sanitizeRichText(dirty);
  assert.ok(clean);
  assert.ok(!clean!.includes("script"));
  assert.ok(!clean!.includes("onclick"));
  assert.ok(!clean!.includes("javascript:"));
  assert.ok(clean!.includes("<strong>world</strong>"));
  assert.ok(clean!.includes('href="https://example.com"'));
  assert.ok(clean!.includes('rel="noopener noreferrer"'));
});

test("sanitizeRichText escapes stray markup and preserves known entities", () => {
  const clean = sanitizeRichText("<p>Keep &amp; share & <b>bold</b></p>");
  assert.equal(clean, "<p>Keep &amp; share &amp; <b>bold</b></p>");
  assert.equal(sanitizeRichText("   "), null);
  assert.equal(sanitizeRichText(null), null);
  assert.equal(richTextToPlainText("<p>Hello <b>world</b></p>"), "Hello world");
});

test("instagramPostSchema enforces scoped identity fields", () => {
  assert.equal(instagramPostSchema.safeParse(basePost).success, true);
  assert.equal(instagramPostSchema.safeParse({ ...basePost, slug: "Bad Slug" }).success, false);
  assert.equal(instagramPostSchema.safeParse({ ...basePost, shortcode: "bad code!" }).success, false);
  assert.equal(
    instagramPostSchema.safeParse({ ...basePost, instagramUrl: "https://example.com/p/abc" }).success,
    false,
  );
  assert.equal(
    instagramPostSchema.safeParse({ ...basePost, instagramUrl: "https://instagram.com/p/bad+code" }).success,
    false,
  );
  assert.equal(instagramPostSchema.safeParse({ ...basePost, sortOrder: -1 }).success, false);
});
