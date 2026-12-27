// COW-207: platform image defaults are neutral and tenant settings resolve
// delivery and storage providers independently.
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildImageUrl,
  DEFAULT_IMAGE_CONFIG,
  DEFAULT_IMAGE_WIDTHS,
  resolveImageConfigFromSettings,
  resolveResponsiveWidths,
} from "../src/lib/imageConfig.ts";

function setting(setting_key: string, value: unknown, enabled: boolean | number = 1) {
  return { setting_key, value, enabled };
}

test("platform DEFAULT_IMAGE_CONFIG is neutral for delivery and storage", () => {
  assert.equal(DEFAULT_IMAGE_CONFIG.provider, "none");
  assert.equal(DEFAULT_IMAGE_CONFIG.storageProvider, "none");
  assert.equal(DEFAULT_IMAGE_CONFIG.quality, 80);
  assert.deepEqual([...(DEFAULT_IMAGE_CONFIG.widths ?? [])], [...DEFAULT_IMAGE_WIDTHS]);
});

test("Urban Cowboy's JSON-encoded settings select Squarespace for delivery and storage", () => {
  const config = resolveImageConfigFromSettings([
    setting("images.storage_provider", '"squarespace"'),
    setting("images.provider", '"squarespace"'),
    setting("images.quality", "80"),
    setting("images.widths", "[300,500,750,1000,1500]"),
    setting("images.cloudinary_cloud_name", '""'),
  ]);
  assert.equal(config.provider, "squarespace");
  assert.equal(config.storageProvider, "squarespace");
  assert.equal(config.quality, 80);
  assert.deepEqual(config.widths, [300, 500, 750, 1000, 1500]);
});

test("a tenant left at the neutral defaults selects no provider", () => {
  const config = resolveImageConfigFromSettings([
    setting("images.storage_provider", '"none"'),
    setting("images.provider", '"none"'),
  ]);
  assert.equal(config.provider, "none");
  assert.equal(config.storageProvider, "none");
  assert.deepEqual(resolveResponsiveWidths(config.widths ?? [], config.provider), []);
});

test("delivery provider is independent of storage provider", () => {
  const deliveryOnly = resolveImageConfigFromSettings([
    setting("images.provider", '"squarespace"'),
    setting("images.storage_provider", '"none"'),
  ]);
  assert.equal(deliveryOnly.provider, "squarespace");
  assert.equal(deliveryOnly.storageProvider, "none");

  const storageOnly = resolveImageConfigFromSettings([
    setting("images.provider", '"none"'),
    setting("images.storage_provider", '"squarespace"'),
  ]);
  assert.equal(storageOnly.provider, "none");
  assert.equal(storageOnly.storageProvider, "squarespace");
});

test("disabled or invalid settings never select a provider", () => {
  const config = resolveImageConfigFromSettings([
    setting("images.storage_provider", '"squarespace"', 0),
    setting("images.provider", '"not-a-provider"'),
  ]);
  assert.equal(config.provider, "none");
  assert.equal(config.storageProvider, "none");
});

test("neutral config performs no URL transformation", () => {
  const built = buildImageUrl(
    "https://images.squarespace-cdn.com/v1/porch.jpg",
    300,
    DEFAULT_IMAGE_CONFIG,
  );
  assert.deepEqual(built, {
    url: "https://images.squarespace-cdn.com/v1/porch.jpg",
    transformed: false,
  });
});
