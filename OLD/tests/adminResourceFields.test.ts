// COW-94: representative worker responses must render useful fields, not opaque ids.
import assert from "node:assert/strict";
import test from "node:test";
import {
  RESOURCE_SECTIONS,
  displayFields,
  recordLabel,
  recordsFromResponse,
} from "../admin-app/lib/resource-fields.ts";

const section = (id: string) => {
  const config = RESOURCE_SECTIONS[id];
  assert.ok(config, `${id} has a section config`);
  return config;
};

test("media catalog renders filename, source URL and alt text", () => {
  const config = section("media");
  const rows = recordsFromResponse(
    {
      items: [
        {
          id: "media-1",
          filename: "Cowboy.svg",
          sourceUrl: "https://cdn.example/Cowboy.svg",
          altText: "Cowboy logo",
          width: 240,
          height: 80,
        },
      ],
    },
    config,
  );
  assert.equal(rows.length, 1);
  assert.equal(recordLabel(rows[0], config), "Cowboy.svg");
  const fields = Object.fromEntries(displayFields(rows[0], config).map((f) => [f.label, f.value]));
  assert.equal(fields["Source URL"], "https://cdn.example/Cowboy.svg");
  assert.equal(fields["Alt text"], "Cowboy logo");
  assert.equal(fields.Width, "240");
});

test("policy language unwraps the envelope and shows the editorial copy", () => {
  const config = section("policies");
  const rows = recordsFromResponse(
    {
      language: {
        refundableLanguage: "Full refund",
        refundableLanguageSubTitle: "Cancel and get your deposit back",
        nonRefundableLanguage: "Nothing back",
      },
    },
    config,
  );
  assert.equal(rows.length, 1);
  assert.equal(recordLabel(rows[0], config), "Full refund");
  const labels = displayFields(rows[0], config).map((f) => f.label);
  assert.ok(labels.includes("Refundable detail"));
  assert.ok(labels.includes("Non-refundable"));
  assert.ok(!labels.some((label) => label === "Record"));
});

test("analytics rows show day, metric and value", () => {
  const config = section("analytics");
  const rows = recordsFromResponse(
    {
      items: [
        { tenant_id: "urban-cowboy", day: "2026-11-23", metric: "sessions", value: 42 },
      ],
    },
    config,
  );
  assert.equal(rows.length, 1);
  const fields = Object.fromEntries(displayFields(rows[0], config).map((f) => [f.label, f.value]));
  assert.equal(fields.Day, "2026-11-23");
  assert.equal(fields.Metric, "sessions");
  assert.equal(fields.Value, "42");
  assert.equal(fields.Tenant, "urban-cowboy");
});

test("recovery accepts snake_case cart rows without exposing an opaque label", () => {
  const config = section("recovery");
  const rows = recordsFromResponse(
    { items: [{ id: "r1", cart_id: "cart-9", created_at: "2026-11-23T00:00:00Z" }] },
    config,
  );
  const fields = Object.fromEntries(displayFields(rows[0], config).map((f) => [f.label, f.value]));
  assert.equal(fields.Cart, "cart-9");
  assert.equal(fields.Created, "2026-11-23T00:00:00Z");
  assert.notEqual(recordLabel(rows[0], config), "Record");
  // COW-145: Foreign keys (like cart_id) must NEVER become primary titles; returns "Name unavailable"
  assert.equal(recordLabel(rows[0], config), "Name unavailable");

  const namedRow = recordsFromResponse(
    { items: [{ id: "r1", cart_id: "cart-9", guest_name: "Jane Doe" }] },
    config,
  )[0];
  assert.equal(recordLabel(namedRow, config), "Jane Doe");
});

test("rates with only foreign mews id falls back to Name unavailable", () => {
  const config = section("rates");
  const rowWithoutName = recordsFromResponse(
    { items: [{ id: "rate-1", rateProductId: "mews-prod-99" }] },
    config,
  )[0];
  assert.equal(recordLabel(rowWithoutName, config), "Name unavailable");

  const rowWithName = recordsFromResponse(
    { items: [{ id: "rate-1", name: "Cowboy Summer Special", rateProductId: "mews-prod-99" }] },
    config,
  )[0];
  assert.equal(recordLabel(rowWithName, config), "Cowboy Summer Special");
});

test("field labels and keys stay unique for snake_case and camelCase responses", () => {
  const cases = [
    {
      sectionId: "recovery",
      snake: { items: [{ id: "r1", cart_id: "cart-9", status: "open", created_at: "2026-11-23" }] },
      camel: { items: [{ id: "r1", cartId: "cart-9", status: "open", createdAt: "2026-11-23" }] },
      expected: ["Cart", "Status", "Created", "ID"],
    },
    {
      sectionId: "analytics",
      snake: { items: [{ tenant_id: "urban-cowboy", day: "2026-11-23", metric: "sessions", value: 4 }] },
      camel: { items: [{ tenantId: "urban-cowboy", day: "2026-11-23", metric: "sessions", value: 4 }] },
      expected: ["Day", "Metric", "Value", "Tenant"],
    },
  ];

  for (const testCase of cases) {
    const config = section(testCase.sectionId);
    for (const payload of [testCase.snake, testCase.camel]) {
      const row = recordsFromResponse(payload, config)[0];
      const fields = displayFields(row, config);
      const labels = fields.map((field) => field.label);
      assert.deepEqual(new Set(labels).size, labels.length, `${testCase.sectionId} labels must be unique`);
      assert.deepEqual(labels, testCase.expected, `${testCase.sectionId} keeps one field per concept`);
      assert.deepEqual(new Set(fields.map((f) => f.value)).size, fields.length);
    }
  }
});

test("empty, missing and malformed payloads produce no rows", () => {
  for (const value of [{ items: [] }, [], null, undefined, "oops"]) {
    assert.deepEqual(recordsFromResponse(value, section("media")), []);
  }
});

test("long values are bounded for display", () => {
  const config = section("media");
  const long = "x".repeat(500);
  const fields = displayFields({ id: "m1", filename: long }, config);
  const filename = fields.find((field) => field.label === "File");
  assert.ok(filename);
  assert.ok(filename.value.endsWith("…"));
  assert.ok(filename.value.length <= 241);
});
