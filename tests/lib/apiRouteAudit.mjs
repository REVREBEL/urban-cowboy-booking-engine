// Shared runtime harness for the COW-214 API route/method audit.
//
// Bundles the real Worker entrypoint once, prepares a migrated SQLite template
// database, and runs individual requests against a fresh copy of that template
// so mutations never leak between operations. The external HTTP boundary
// (Cloudflare Access JWKS, Mews, Webflow, webhooks, Squarespace) is mocked to
// return representative JSON; no real network call is made.

import { build } from "esbuild";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createCipheriv, createHash, createHmac, generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const readFile = (rel) => readFileSync(resolve(root, rel), "utf8");

export const TEAM = "cow214-audit.cloudflareaccess.com";
export const AUD = "cow214-audit-aud";
export const TENANT = "urban-cowboy";
export const OTHER_TENANT = "other-tenant";
export const LOCATION = "catskills";
export const OTHER_LOCATION = "foreign-loc";
export const BASE_URL = "https://book.urbancowboy.revrebel.io";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" });
const JWKS = { keys: [{ kid: "cow214-kid", kty: "RSA", alg: "RS256", use: "sig", n: jwk.n, e: jwk.e }] };

const b64u = (value) => Buffer.from(value).toString("base64url");
export function signToken(email, extra = {}) {
  const header = { alg: "RS256", typ: "JWT", kid: "cow214-kid" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: `sub-${email}`,
    email,
    groups: [],
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: now + 3600,
    nbf: now - 60,
    ...extra,
  };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(sign("RSA-SHA256", Buffer.from(input), privateKey))}`;
}

export const TOKENS = {
  admin: signToken("admin@example.com"),
  viewer: signToken("viewer@example.com"),
  guest: null,
};

// ---------------------------------------------------------------------------
// Upstream HTTP mock
// ---------------------------------------------------------------------------

const upstreamRequests = [];
const rejectedWebflowRequests = [];
const originalFetch = globalThis.fetch;
const WEBFLOW_HOST_SUFFIXES = ["webflow.com", "webflow.io", "website-files.com"];

export function isWebflowHost(input) {
  try {
    const hostname = new URL(input).hostname.toLowerCase();
    return WEBFLOW_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
  } catch {
    return false;
  }
}

export function installFetchMock() {
  globalThis.fetch = (async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    let body = null;
    try {
      const raw = init?.body;
      if (typeof raw === "string") body = JSON.parse(raw);
    } catch { body = null; }
    upstreamRequests.push({ method, url });

    if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
      return jsonResponse(JWKS, 200);
    }
    if (url.startsWith("https://mews.audit.test/api/distributor/v1/")) {
      const path = url.split("/api/distributor/v1/")[1];
      return jsonResponse(mewsResponse(path, body), 200);
    }
    if (isWebflowHost(url)) {
      rejectedWebflowRequests.push({ method, url });
      throw new Error("Webflow network access is disabled in this audit");
    }
    if (url.startsWith("https://hooks.audit.test/")) {
      return jsonResponse({ ok: true }, 200);
    }
    if (url.startsWith("https://api.squarespace.com/")) {
      return jsonResponse({ error: "mock_squarespace_unexpected" }, 599);
    }
    return jsonResponse({ error: "unexpected_upstream", url }, 502);
  });
}

export function restoreFetchMock() {
  globalThis.fetch = originalFetch;
}

export function resetUpstreamRequests() {
  upstreamRequests.length = 0;
  rejectedWebflowRequests.length = 0;
}

export function getUpstreamRequests() {
  return [...upstreamRequests];
}

export function getRejectedWebflowRequests() {
  return [...rejectedWebflowRequests];
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mewsResponse(path, body) {
  if (path === "configuration/get") {
    return {
      CurrencyCode: "USD",
      ImageBaseUrl: "https://images.audit.test/",
      Configurations: [
        {
          Id: "config-hotel",
          Enterprise: {
            Id: "hotel-1",
            Name: { "en-US": "Urban Cowboy Audit Lodge" },
            Description: { "en-US": "Audit property" },
            DefaultCurrencyCode: "USD",
            Categories: [
              {
                Id: "mews-cat-alpine",
                Name: { "en-US": "Alpine Suite" },
                Description: { "en-US": "Alpine suite" },
                NormalBedCount: 1,
                ExtraBedCount: 0,
                SpaceType: "Room",
                ImageIds: [],
              },
            ],
            Products: [],
            CategoryImageAssignments: [],
          },
        },
      ],
    };
  }
  if (path === "hotels/getAvailability") {
    return {
      RateGroups: [{ Id: "group-1", Name: "Public Rates" }],
      Rates: [{ Id: "mews-rate-flex", Name: "Flexible Rate" }],
      RoomCategoryAvailabilities: [
        {
          RoomCategoryId: "mews-cat-alpine",
          RoomOccupancyAvailabilities: [{ OccupancyData: body?.OccupancyData ?? [], Pricing: [] }],
        },
      ],
      ViolatedRestrictions: [],
    };
  }
  if (path === "reservations/getPricing") {
    return {
      OccupancyPrices: [
        {
          OccupancyData: body?.Occupancies?.[0]?.OccupancyData ?? [],
          Pricing: [
            {
              RateId: "mews-rate-flex",
              Price: {
                TotalAmount: { EUR: { GrossValue: 300, NetValue: 270 } },
                AverageAmountPerNight: { EUR: { GrossValue: 150, NetValue: 135 } },
              },
            },
          ],
        },
      ],
    };
  }
  if (path === "reservations/price") {
    return {
      ReservationPrice: [
        {
          TotalAmount: { Currency: "EUR", GrossValue: 300, NetValue: 270 },
          AmountToChargeOnConfirmation: { Currency: "EUR", GrossValue: 300, NetValue: 270 },
          ProductOrderPrices: [],
        },
      ],
    };
  }
  if (path === "reservationGroups/create") {
    return {
      Id: "reservation-group-1",
      CustomerId: "customer-1",
      PaymentRequestId: "payment-request-1",
      CreditCardAvailable: true,
      TotalAmount: { Currency: "EUR", GrossValue: 300, NetValue: 270 },
      Reservations: [
        {
          Id: "reservation-1",
          Number: "UC-1001",
          RoomCategoryId: "mews-cat-alpine",
          RateId: "mews-rate-flex",
          StartUtc: "2027-01-10T15:00:00Z",
          EndUtc: "2027-01-12T10:00:00Z",
          AdultCount: 2,
          ChildCount: 0,
          Amount: { Currency: "EUR", GrossValue: 300, NetValue: 270 },
        },
      ],
    };
  }
  if (path === "reservationGroups/get") {
    return {
      Id: "reservation-group-1",
      PaymentRequests: [{ Id: "payment-request-1", State: "Pending" }],
      Payments: [],
      Reservations: [{ Number: "UC-1001" }],
    };
  }
  if (path === "vouchers/validate") {
    return { Valid: true, Voucher: { Code: body?.VoucherCode ?? "PROMO" } };
  }
  return {};
}

function webflowResponse(url) {
  if (url.includes("/items/live")) return { items: [] };
  if (url.includes("/items")) return { items: [] };
  if (url.includes("/collections/")) {
    return { id: "collection", fields: [], records: [] };
  }
  return { items: [] };
}

// ---------------------------------------------------------------------------
// Worker bundle
// ---------------------------------------------------------------------------

let workerPromise = null;
let workerDir = null;

export function loadWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const bundled = await build({
        entryPoints: [resolve(root, "worker/index.ts")],
        bundle: true,
        write: false,
        platform: "node",
        format: "esm",
      });
      workerDir = mkdtempSync(join(tmpdir(), "cow214-worker-"));
      const file = join(workerDir, "worker.mjs");
      writeFileSync(file, bundled.outputFiles[0].contents);
      const mod = await import(pathToFileURL(file).href);
      return { worker: mod.default, dir: workerDir };
    })();
  }
  return workerPromise;
}

// ---------------------------------------------------------------------------
// Migrated template database
// ---------------------------------------------------------------------------

let templateDir = null;
let templatePath = null;

export function ensureTemplateDb() {
  if (templatePath) return templatePath;
  const dir = mkdtempSync(join(tmpdir(), "cow214-db-"));
  const path = join(dir, "template.sqlite");
  let db = null;
  try {
    db = new DatabaseSync(path);
    db.exec("PRAGMA foreign_keys = ON");
    const manifest = JSON.parse(readFile("migrations/manifest.json"));
    for (const entry of manifest.migrations) db.exec(readFile(`migrations/${entry.file}`));
    seedBaseline(db);
    const initialized = db;
    db = null;
    initialized.close();
    templateDir = dir;
    templatePath = path;
    return path;
  } catch (error) {
    try {
      db?.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    throw error;
  }
}

export async function cleanupAuditHarness() {
  const dir = templateDir;
  const worker = workerPromise;
  templateDir = null;
  templatePath = null;
  workerPromise = null;
  try {
    if (dir) rmSync(dir, { recursive: true, force: true });
  } finally {
    try {
      if (worker) await worker.catch(() => null);
    } finally {
      const workerTempDir = workerDir;
      workerDir = null;
      if (workerTempDir) rmSync(workerTempDir, { recursive: true, force: true });
    }
  }
}

/** Insert deterministic fixture rows shared by every operation probe. */
export function seedBaseline(db) {
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}', 'urban-cowboy', 'Urban Cowboy'),
      ('${OTHER_TENANT}', 'other-tenant', 'Other Tenant');

    INSERT INTO ref_status (tenant_id, code, name, sort_order, is_system_owned)
    SELECT t.id, r.code, r.name, r.sort_order, 0
    FROM tenants t CROSS JOIN ref_status r
    WHERE t.id IN ('${TENANT}', '${OTHER_TENANT}') AND r.tenant_id='revrebel'
    ON CONFLICT(tenant_id,code) DO NOTHING;
    INSERT INTO ref_event_status (tenant_id, code, name, sort_order, is_system_owned)
    SELECT t.id, r.code, r.name, r.sort_order, 0
    FROM tenants t CROSS JOIN ref_event_status r
    WHERE t.id IN ('${TENANT}', '${OTHER_TENANT}') AND r.tenant_id='revrebel'
    ON CONFLICT(tenant_id,code) DO NOTHING;
    INSERT INTO ref_recurrence_type (tenant_id, code, name, sort_order, is_system_owned)
    SELECT t.id, r.code, r.name, r.sort_order, 0
    FROM tenants t CROSS JOIN ref_recurrence_type r
    WHERE t.id IN ('${TENANT}', '${OTHER_TENANT}') AND r.tenant_id='revrebel'
    ON CONFLICT(tenant_id,code) DO NOTHING;

    INSERT INTO locations (id, tenant_id, slug, name, time_zone, mews_hotel_id) VALUES
      ('${LOCATION}', '${TENANT}', 'catskills', 'Urban Cowboy Catskills', 'America/New_York', 'hotel-1'),
      ('nashville', '${TENANT}', 'nashville', 'Urban Cowboy Nashville', 'America/Chicago', 'hotel-2'),
      ('${OTHER_LOCATION}', '${OTHER_TENANT}', 'foreign', 'Foreign Property', 'America/New_York', NULL);

    INSERT INTO tenant_hostnames (hostname, tenant_id) VALUES
      ('book.urbancowboy.revrebel.io', '${TENANT}');

    INSERT INTO buildings (id, tenant_id, location_id, name, slug, sort_order, status) VALUES
      ('building-main', '${TENANT}', '${LOCATION}', 'The Lodge', 'the-lodge', 1, 'published'),
      ('building-nashville', '${TENANT}', 'nashville', 'The Mansion', 'the-mansion', 2, 'draft');

    INSERT INTO room_classes (id, tenant_id, name, sort_order) VALUES
      ('rc-suite', '${TENANT}', 'Suite', 1);
    INSERT INTO bed_types (id, tenant_id, name, sort_order, active) VALUES
      ('bt-king', '${TENANT}', 'King', 1, 1);
    INSERT INTO room_type_groups (id, tenant_id, location_id, name, sort_order, section_status) VALUES
      ('group-1', '${TENANT}', '${LOCATION}', 'Signature Suites', 1, 'designed');
    INSERT INTO review_sources (id, tenant_id, name, sort_order) VALUES
      ('review-source-1', '${TENANT}', 'Condé Nast Traveler', 1);
    INSERT INTO match_interests (id, tenant_id, name, sort_order, scoring_basis) VALUES
      ('match-1', '${TENANT}', 'Nature', 1, 'configured');

    INSERT INTO room_types (
      id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order,
      full_name, short_name, short_description, long_description, building_id,
      square_feet, number_of_bedrooms, number_of_beds, is_suite, is_room,
      bed_type_source_id, number_of_units, active
    ) VALUES (
      'room-alpine', '${TENANT}', '${LOCATION}', 'mews-cat-alpine', 'Alpine Suite', 'alpine-suite', 1,
      'Alpine Suite', 'Alpine', 'Mountain view suite', 'A quiet alpine suite', 'building-main',
      '420', 1, 1, 1, 0, 'bt-king', 2, 1
    );
    INSERT INTO room_type_classes (tenant_id, room_type_id, room_class_id) VALUES
      ('${TENANT}', 'room-alpine', 'rc-suite');
    INSERT INTO room_type_group_memberships (tenant_id, location_id, room_type_id, group_id) VALUES
      ('${TENANT}', '${LOCATION}', 'room-alpine', 'group-1');

    INSERT INTO rooms (tenant_id, location_id, id, room_type_id, name, inventory_kind, mews_resource_id) VALUES
      ('${TENANT}', '${LOCATION}', 'physical-1', 'room-alpine', 'Alpine Suite 101', 'physical-room', 'mews-resource-1'),
      ('${TENANT}', '${LOCATION}', 'physical-2', 'room-alpine', 'Alpine Suite 102', 'physical-room', 'mews-resource-2'),
      ('${TENANT}', '${LOCATION}', 'component-parent', 'room-alpine', 'Component Parent', 'component-room', NULL),
      ('${TENANT}', '${LOCATION}', 'component-child', 'room-alpine', 'Component Child', 'physical-room', NULL),
      ('${TENANT}', '${LOCATION}', 'component-child2', 'room-alpine', 'Component Child 2', 'physical-room', NULL);
    INSERT INTO room_components (tenant_id, location_id, room_id, component_room_id) VALUES
      ('${TENANT}', '${LOCATION}', 'component-parent', 'component-child');

    INSERT INTO ref_colors (tenant_id, code, name, hex_value, active, sort_order, is_system_owned) VALUES
      ('${TENANT}', 'primary', 'Primary', '#112233', 1, 1, 0),
      ('${TENANT}', 'secondary', 'Secondary', '#445566', 1, 2, 0);
    INSERT INTO ref_fonts (tenant_id, code, name, css_family, fallback_font_code, active, is_system_owned) VALUES
      ('${TENANT}', 'body-font', 'Body Font', 'Georgia, serif', 'georgia', 1, 0);
    INSERT INTO ref_font_pairs (tenant_id, code, name, primary_font_code, secondary_font_code, is_system_owned) VALUES
      ('${TENANT}', 'body-pair', 'Body Pair', 'body-font', 'body-font', 0);
    INSERT INTO ref_themes (tenant_id, code, name, button_color_code, text_color_code, font_pair_code, accent_color_code, card_fill_color_code, button_style_code, border_style_code, is_system_owned) VALUES
      ('${TENANT}', 'theme-1', 'Audit Theme', 'primary', 'primary', 'body-pair', 'secondary', 'secondary', 'filled', 'none', 0),
      ('${TENANT}', 'theme-delete', 'Deletable Theme', 'primary', 'primary', 'body-pair', 'secondary', 'secondary', 'filled', 'none', 0);

    UPDATE app_settings SET value='true', enabled=1, is_global=1
      WHERE tenant_id='${TENANT}' AND setting_key='booking.configurable_rate_cards';
    INSERT INTO app_settings (
      id, tenant_id, setting_key, group_name, portal_name, description, value_type,
      default_value, value, enabled, is_global, target_table, target_id
    ) VALUES
      ('setting-custom-1', '${TENANT}', 'ui.custom.banner', 'General',
       'Banner', 'Audit fixture', 'boolean', 'false', 'false', 1, 1, NULL, NULL);
    UPDATE app_settings SET value='"squarespace"'
      WHERE tenant_id='${TENANT}' AND setting_key='images.storage_provider';

    INSERT INTO rates (id, tenant_id, location_id, name, rate_product_id, eyebrow, headline, description, cta_label, status) VALUES
      ('rate-flex', '${TENANT}', '${LOCATION}', 'Flexible Rate', 'mews-rate-flex', 'Best', 'Book now', 'Flexible cancellation', 'Reserve', 'published');
    INSERT INTO rate_cards (
      tenant_id, id, name, theme_id, desktop_overlay_position_code, mobile_overlay_position_code,
      full_card_path, default_card, eyebrow, headline, description, cta_label
    ) VALUES (
      '${TENANT}', 'rate-flex', 'Flexible Rate', 'theme-1', 'normal', 'normal',
      '/assets/rate-cards/sample.jpg', 1, 'Best', 'Book now', 'Flexible cancellation', 'Reserve'
    );
    INSERT INTO rate_card_assignments (tenant_id, rate_id, card_id) VALUES ('${TENANT}', 'rate-flex', 'rate-flex');

    INSERT INTO policies (id, tenant_id, type_id, name, slug, short_description, availability_scope) VALUES
      ('policy-1', '${TENANT}', 'property', 'Standard Policy', 'standard_policy', 'Audit policy', 'location'),
      ('policy-delete', '${TENANT}', 'property', 'Deletable Policy', 'deletable_policy', 'Unused policy', 'unknown'),
      ('policy-room', '${TENANT}', 'room_type', 'Room Policy', 'room_policy', 'Room type policy', 'location');
    INSERT INTO policy_availability_locations (tenant_id, policy_id, location_id, enabled) VALUES
      ('${TENANT}', 'policy-1', '${LOCATION}', 1),
      ('${TENANT}', 'policy-1', 'nashville', 1),
      ('${TENANT}', 'policy-room', '${LOCATION}', 1);
    INSERT INTO policy_assignments (
      id, tenant_id, policy_id, policy_type_id, location_id, is_global, enabled, display_order, override_priority
    ) VALUES ('assignment-1', '${TENANT}', 'policy-1', 'property', '${LOCATION}', 0, 1, 0, 0);

    INSERT OR IGNORE INTO amenity_feature_categories (tenant_id, id, name, sort_order, active) VALUES
      ('${TENANT}', 'rooms', 'Rooms', 1, 1),
      ('${TENANT}', 'feature', 'Feature', 2, 1),
      ('${TENANT}', 'amenity', 'Amenity', 3, 1),
      ('${TENANT}', 'outlet', 'Outlet', 4, 1),
      ('${TENANT}', 'property', 'Property', 5, 1),
      ('${TENANT}', 'location', 'Location', 6, 1),
      ('${TENANT}', 'other', 'Other', 7, 1);
    INSERT OR IGNORE INTO amenity_feature_types (tenant_id, id, name, sort_order, active) VALUES
      ('${TENANT}', 'feature', 'Feature', 1, 1),
      ('${TENANT}', 'amenity', 'Amenity', 2, 1);
    INSERT INTO icons (
      id, tenant_id, name, slug, category, category_id, svg_content, svg_hash,
      normalized_svg_hash, view_box, is_global, status
    ) VALUES (
      '11111111-1111-4111-8111-111111111111', '${TENANT}', 'Audit Icon', 'audit-icon', 'other', 'other',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
      '${"1".repeat(64)}', '${"2".repeat(64)}', '0 0 24 24', 1, 'active'
    );
    INSERT INTO icons (
      id, tenant_id, name, slug, category, category_id, svg_content, svg_hash,
      normalized_svg_hash, view_box, is_global, status
    ) VALUES (
      '22222222-2222-4222-8222-222222222222', '${TENANT}', 'Audit Icon Two', 'audit-icon-two', 'other', 'other',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>',
      '${"3".repeat(64)}', '${"4".repeat(64)}', '0 0 24 24', 1, 'active'
    );
    INSERT INTO amenities_features (
      id, tenant_id, name, short_name, short_description, long_description, slug,
      type_id, category_id, active, sort_order, is_global, icon_id
    ) VALUES (
      'feature-1', '${TENANT}', 'Fireplace', 'Fireplace', 'Cozy fire', 'A warm fireplace',
      'fireplace', 'feature', 'rooms', 1, 1, 0, '11111111-1111-4111-8111-111111111111'
    );
    INSERT INTO amenity_feature_locations (tenant_id, amenity_feature_id, location_id, enabled) VALUES
      ('${TENANT}', 'feature-1', '${LOCATION}', 1);
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded) VALUES
      ('room-alpine', 'feature-1', 0, 0);

    INSERT INTO outlet_types (tenant_id, id, name, sort_order, active) VALUES
      ('${TENANT}', 'restaurant', 'Restaurant', 1, 1);
    INSERT INTO outlets (id, tenant_id, location_id, name, outlet_name, short_name, slug, status, outlet_type_id, short_description) VALUES
      ('outlet-1', '${TENANT}', '${LOCATION}', 'The Public House', 'The Public House Dining Room', 'Public House', 'public-house', 'published', 'restaurant', 'Wood-fired dining');
    INSERT INTO activities (id, tenant_id, name, slug, full_name, short_name, short_description, benefit_headline, sort_order, active) VALUES
      ('activity-1', '${TENANT}', 'Fly Fishing', 'fly-fishing', 'Catskills Guided Fly Fishing', 'Fly Fishing', 'Cast a line', 'Catch brook trout', 1, 1);
    INSERT INTO activity_locations (tenant_id, activity_id, location_id, enabled, overrides_json) VALUES
      ('${TENANT}', 'activity-1', '${LOCATION}', 1, '{}');
    INSERT INTO events (
      id, tenant_id, location_id, title, slug, short_description, venue_type, venue_name,
      time_zone, starts_at, ends_at, recurrence_type, display_flag, status
    ) VALUES (
      'event-1', '${TENANT}', '${LOCATION}', 'Lobby Acoustic Sessions', 'lobby-acoustic',
      'Acoustic folk by the fireplace.', 'custom', 'Main Firepit', 'America/New_York',
      '2027-02-06T19:00:00', '2027-02-06T21:00:00', 'one_time', 1, 'published'
    );

    UPDATE events SET source_image_url = '/api/event-images/11111111-1111-4111-8111-111111111111' WHERE id = 'event-1';

    INSERT INTO instagram_posts (
      id, tenant_id, location_id, name, slug, media_type, caption, instagram_url, shortcode,
      instagram_username, sort_order, status, published_at
    ) VALUES (
      'post-1', '${TENANT}', '${LOCATION}', 'Snow Day', 'snow-day', 'post', 'Fresh snow',
      'https://instagram.com/p/abc123', 'abc123', 'urbancowboy', 1, 'published', '2026-12-01T00:00:00Z'
    );

    INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, squarespace_url) VALUES
      ('media-1', '${TENANT}', '${LOCATION}', 'image', 'lodge.jpg', 'https://images.audit.test/lodge.jpg');
    INSERT INTO media_versions (id, media_asset_id, version, squarespace_asset_id, squarespace_url, width, height) VALUES
      ('media-version-1', 'media-1', 1, 'sq-1', 'https://images.audit.test/lodge.jpg', 1200, 800),
      ('media-version-2', 'media-1', 2, 'sq-2', 'https://images.audit.test/lodge-v2.jpg', 1200, 800);
    INSERT INTO media_version_files (version_id, tenant_id, media_asset_id, cloudinary_public_id, cloudinary_version) VALUES
      ('media-version-1', '${TENANT}', 'media-1', 'audit/lodge', 'v1'),
      ('media-version-2', '${TENANT}', 'media-1', 'audit/lodge', 'v2');
    INSERT INTO media_version_fingerprints (version_id, tenant_id, media_asset_id, sha256, phash, width, height, exif_orientation) VALUES
      ('media-version-1', '${TENANT}', 'media-1', 'media-hash-1', NULL, 1200, 800, 1),
      ('media-version-2', '${TENANT}', 'media-1', 'media-hash-2', NULL, 1200, 800, 1);
    INSERT INTO media_assets_metadata (media_asset_id, tenant_id, description, status, current_version_id) VALUES
      ('media-1', '${TENANT}', 'Lodge exterior', 'active', 'media-version-1');
    INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order) VALUES
      ('placement-1', '${TENANT}', 'media-1', 'room_types', 'room-alpine', 'gallery', 1);

    INSERT INTO users (id, tenant_id, external_subject, email, display_name, role, status, is_global, last_sign_in_at, created_by) VALUES
      ('user-admin', '${TENANT}', 'sub-admin@example.com', 'admin@example.com', 'Admin User', 'admin', 'active', 1, datetime('now'), 'system'),
      ('user-viewer', '${TENANT}', 'sub-viewer@example.com', 'viewer@example.com', 'Viewer User', 'viewer', 'active', 0, datetime('now'), 'system');
    INSERT INTO user_locations (tenant_id, user_id, location_id) VALUES
      ('${TENANT}', 'user-viewer', '${LOCATION}');

    INSERT INTO system_users (id, external_subject, email, display_name, role_id, status) VALUES
      ('sys-admin', 'sub-admin@example.com', 'admin@example.com', 'Platform Admin', 'system_admin', 'active'),
      ('sys-support', 'sub-support@example.com', 'support@example.com', 'Support Agent', 'system_support', 'active');

    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id, group_name, portal_name) VALUES
      ('content-1', '${TENANT}', '${LOCATION}', 'policy', 'policy-1', 'draft', 'revision-1', 'Policies', 'Policy One');
    INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at, created_by) VALUES
      ('revision-1', 'content-1', 1, '{"title":"Policy One"}', NULL, 'admin@example.com');
    INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES
      ('${TENANT}', 'content-1', 'revision-1');
    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, policy_definition_id) VALUES
      ('${TENANT}', 'content-1', 'policy', 'policy-1');

    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id, group_name, portal_name)
    VALUES ('content-policy-language', '${TENANT}', '${LOCATION}', 'policy', 'policy-language', 'published',
      'revision-policy-language', 'Policy Language', 'Policy Language');
    INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at, created_by)
    VALUES ('revision-policy-language', 'content-policy-language', 1,
      '{"refundable-language":"Refundable","refundable-language-sub-title":"Cancel in time","partially-refundable-language":"Partially refundable","partially-refundable-language-sub-title":"Fee applies","non-refundable-language":"Non-refundable","non-refundable-language-sub-title":"Stay locked","at-time-of-booking":"Due today","at-time-of-booking-sub-title":"Charged once confirmed","next-due-date":"Final payment","next-due-date-sub-title":"Remaining amount due"}',
      datetime('now'), 'api-route-audit');

    INSERT INTO content_items (id, tenant_id, location_id, kind, slug, status, current_revision_id, group_name, portal_name) VALUES
      ('content-location', '${TENANT}', '${LOCATION}', 'location_profile', 'catskills', 'draft', 'revision-location', 'Locations', 'Catskills Profile'),
      ('content-feature', '${TENANT}', '${LOCATION}', 'location_feature', 'location-feature-1', 'draft', 'revision-feature', 'Locations', 'Feature 1'),
      ('content-site-settings', '${TENANT}', '${LOCATION}', 'site_settings', 'site-settings', 'published', 'revision-settings', 'Settings', 'Site Settings');
    INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at, created_by) VALUES
      ('revision-location', 'content-location', 1, '{"fullName":"Urban Cowboy Catskills","city":"Phoenicia"}', NULL, 'admin@example.com'),
      ('revision-feature', 'content-feature', 1, '{"headline":"Stone fireplace","paragraph":"Warm up by the fire.","displayOrder":1}', NULL, 'admin@example.com'),
      ('revision-settings', 'content-site-settings', 1, '{"productionLayout":"card","demoLayout":"card","enableDemoEngine":false,"enableEventDatesQuickSelection":false,"enableFeatureSection":false,"multiRoomLayout":"list"}', datetime('now'), 'admin@example.com');
    INSERT INTO content_item_pointers (tenant_id, content_item_id, working_revision_id) VALUES
      ('${TENANT}', 'content-location', 'revision-location'),
      ('${TENANT}', 'content-feature', 'revision-feature'),
      ('${TENANT}', 'content-site-settings', 'revision-settings');
    INSERT INTO editorial_entity_links (tenant_id, content_item_id, kind, location_id) VALUES
      ('${TENANT}', 'content-location', 'location_profile', '${LOCATION}');

    INSERT INTO published_snapshots (tenant_id, location_id, collection, version, payload_json, item_count, checksum) VALUES
      ('${TENANT}', '', 'locations', 'snap-1', '{"collection":"locations","records":[]}', 0, 'checksum-1');
    INSERT INTO snapshot_pointers (tenant_id, location_id, collection, current_version, previous_version) VALUES
      ('${TENANT}', '', 'locations', 'snap-1', NULL);

    INSERT INTO extras (id, tenant_id, name, long_description, mews_product_id, quantity_cap, status, sort_order) VALUES
      ('extra-1', '${TENANT}', 'Firewood Bundle', 'A bundle of firewood', 'mews-prod-firewood', 3, 'published', 1);
    INSERT INTO location_extras (tenant_id, location_id, extra_id) VALUES
      ('${TENANT}', '${LOCATION}', 'extra-1');
    INSERT INTO upgrades (id, tenant_id, location_id, name, description, priority, status) VALUES
      ('upgrade-1', '${TENANT}', '${LOCATION}', 'Suite Upgrade', 'Upgrade to a suite', 1, 'published');
    INSERT INTO room_type_reviews (id, tenant_id, room_type_id, review, review_source, reviewer_name_or_handle, status, review_date) VALUES
      ('review-1', '${TENANT}', 'room-alpine', 'Beautiful room', 'review-source-1', 'CNT', 'published', '2026-11-01');

    INSERT INTO recovery_campaigns (id, tenant_id, template_key, purpose, status) VALUES
      ('campaign-1', '${TENANT}', 'recovery-email-1', 'booking_recovery', 'active');
    INSERT INTO guest_contacts (id, tenant_id, email_ciphertext, email_nonce, encryption_key_version, email_hmac, hmac_key_version, expires_at) VALUES
      ('contact-1', '${TENANT}', X'000102030405060708090A0B0C0D0E0F1011', X'000102030405060708090A0B', 'v1', zeroblob(32), 'v1', datetime('now', '+30 days'));
    INSERT INTO guest_sessions (id, tenant_id, location_id, anonymous_id, consent_status, contact_id, expires_at) VALUES
      ('session-1', '${TENANT}', '${LOCATION}', 'anon-1', 'unknown', 'contact-1', datetime('now', '+30 days'));
    INSERT INTO booking_carts (id, tenant_id, location_id, session_id, status, last_step, check_in, check_out, adults, children, expires_at) VALUES
      ('cart-1', '${TENANT}', '${LOCATION}', 'session-1', 'abandoned', 'room', '2027-01-10', '2027-01-12', 2, 0, datetime('now', '+30 days'));
    INSERT INTO booking_cart_rooms (tenant_id, cart_id, position, mews_room_category_id, mews_rate_id, adults, children) VALUES
      ('${TENANT}', 'cart-1', 1, 'mews-cat-alpine', 'mews-rate-flex', 2, 0);
    INSERT INTO booking_recovery_tokens (id, tenant_id, cart_id, token_hash, expires_at) VALUES
      ('token-1', '${TENANT}', 'cart-1', zeroblob(32), datetime('now', '+30 days'));
    INSERT INTO guest_consent_events (id, tenant_id, contact_id, session_id, purpose, decision, notice_version, source, occurred_at, expires_at) VALUES
      ('consent-1', '${TENANT}', 'contact-1', 'session-1', 'booking_recovery', 'granted', 'v1', 'audit', datetime('now'), datetime('now', '+30 days'));
    INSERT INTO squarespace_room_products (tenant_id, room_type_id, mews_sku, squarespace_product_id) VALUES
      ('${TENANT}', 'room-alpine', 'mews-cat-alpine', 'sq-product-1');
    INSERT INTO guest_email_deliveries (id, tenant_id, contact_id, campaign_id, cart_id, status, idempotency_key, scheduled_at, expires_at) VALUES
      ('delivery-1', '${TENANT}', 'contact-1', 'campaign-1', 'cart-1', 'queued', 'idem-1', datetime('now', '-1 day'), datetime('now', '+30 days'));

    INSERT INTO mews_reference_sync (id, tenant_id, location_id, reference_type, reference_id, payload_json, source_system) VALUES
      ('mews-ref-cat-alpine', '${TENANT}', '${LOCATION}', 'room_category', 'mews-cat-alpine', '{"id":"mews-cat-alpine","name":"Alpine Suite"}', 'mews'),
      ('mews-ref-cat-alpine-v2', '${TENANT}', '${LOCATION}', 'room_category', 'mews-cat-alpine-v2', '{"id":"mews-cat-alpine-v2","name":"Alpine Suite Deluxe"}', 'mews');

    INSERT INTO custom_theme_revisions (theme_id, version, light_tokens_json, dark_tokens_json, dimensions_json, actor, note)
      SELECT theme_id, 2, light_tokens_json, dark_tokens_json, dimensions_json, 'admin@example.com', 'Audit draft'
      FROM custom_theme_revisions WHERE theme_id = 'theme_default' AND version = 1;
    UPDATE custom_themes SET draft_version = 2 WHERE id = 'theme_default';
  `);

  // A real SHA-256 of the storefront recovery token lets the redeem route reach
  // its domain logic instead of failing at hash comparison.
  const rawRecoveryToken = "audit-recovery-token-value-123456";
  const tokenHash = createHash("sha256").update(rawRecoveryToken).digest();
  db.prepare("UPDATE booking_recovery_tokens SET token_hash = ? WHERE id = 'token-1'").run(tokenHash);

  // Encrypt the fixture guest email with the audit recovery secret so dispatch
  // can decrypt it in memory (AES-256-GCM, 12-byte nonce, ciphertext||tag).
  const encryptionSecret = "audit-encryption-secret-32-bytes-long!";
  const hmacSecret = "audit-hmac-secret-key-32-bytes-long!!";
  const aesKey = createHash("sha256").update(encryptionSecret).digest();
  const nonce = Buffer.from("000102030405060708090a0b", "hex");
  const guestEmail = "guest@example.com";
  const cipher = createCipheriv("aes-256-gcm", aesKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(guestEmail, "utf8"), cipher.final(), cipher.getAuthTag()]);
  const emailHmac = createHmac("sha256", hmacSecret).update(guestEmail).digest();
  db.prepare("UPDATE guest_contacts SET email_ciphertext = ?, email_nonce = ?, email_hmac = ?, encryption_key_version = 'v1', hmac_key_version = 'v1' WHERE id = 'contact-1'")
    .run(ciphertext, nonce, emailHmac);

  // The hotspot concurrency token is the latest revision id for the mapping.
  const hotspotSnapshot = JSON.stringify({
    id: "mapping-1",
    tenantId: TENANT,
    mediaAssetId: "media-1",
    placementId: "placement-1",
    targetTable: "room_types",
    targetId: "room-alpine",
    amenityId: "feature-1",
    sourceX: 0.4,
    sourceY: 0.5,
    sourceVersionId: "media-version-1",
    sourceWidth: 1200,
    sourceHeight: 800,
    exifOrientation: 1,
    cropLeft: null,
    cropTop: null,
    cropWidth: null,
    cropHeight: null,
    displayOrder: 0,
    status: "published",
    reviewState: "approved",
    reviewReason: null,
    derivedFrom: null,
    duplicateOf: null,
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
  });
  db.exec(`
    INSERT INTO photo_hotspot_mappings (
      id, tenant_id, media_asset_id, placement_id, target_table, target_id, amenity_id,
      source_x, source_y, source_version_id, source_width, source_height, exif_orientation,
      display_order, status, review_state, review_reason, created_at, updated_at
    ) VALUES (
      'mapping-1', '${TENANT}', 'media-1', 'placement-1', 'room_types', 'room-alpine', 'feature-1',
      0.4, 0.5, 'media-version-1', 1200, 800, 1, 0, 'published', 'approved', NULL, '2026-12-24 00:00:00', '2026-12-24 00:00:00'
    );
  `);
  db.prepare(`
    INSERT INTO photo_hotspot_mapping_revisions (
      id, tenant_id, mapping_id, media_asset_id, from_version_id, to_version_id, action, snapshot_json, actor, note
    ) VALUES ('mapping-revision-1', ?, 'mapping-1', 'media-1', NULL, 'media-version-1', 'create', ?, 'admin@example.com', 'Audit fixture')
  `).run(TENANT, hotspotSnapshot);
  // The audit fixture explicitly declares that its canonical D1 add-on
  // collection is empty; omitting this completeness marker is a 503, not [].
  db.exec(`
    INSERT INTO content_items (
      id, tenant_id, location_id, kind, slug, status, current_revision_id, group_name, portal_name
    ) VALUES (
      'audit-add-on-sync', '${TENANT}', '${LOCATION}', 'add_on_sync', 'complete', 'published',
      'audit-add-on-sync-r1', 'Add-ons', 'D1 completeness marker'
    );
    INSERT INTO content_revisions (id, content_item_id, revision, payload_json, published_at, created_by)
    VALUES (
      'audit-add-on-sync-r1', 'audit-add-on-sync', 1, '{"expectedCount":0}',
      '2026-12-24T00:00:00.000Z', 'api-route-audit'
    );
  `);
}

// ---------------------------------------------------------------------------
// Request runner
// ---------------------------------------------------------------------------

function makeD1(db) {
  const prepare = (sql) => {
    let params = [];
    const stmt = {
      get sql() { return sql; },
      get params() { return params; },
      bind(...values) { params = values; return stmt; },
      async all() {
        return { results: db.prepare(sql).all(...params), success: true };
      },
      async first(column) {
        const row = db.prepare(sql).get(...params);
        if (!row) return null;
        if (column) return row[column];
        return row;
      },
      async run() {
        const info = db.prepare(sql).run(...params);
        return { success: true, meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) } };
      },
      async raw() {
        return db.prepare(sql).all(...params);
      },
    };
    return stmt;
  };

  return {
    prepare,
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) {
          const sql = statement.sql;
          const params = statement.params ?? [];
          const info = db.prepare(sql).run(...params);
          results.push({ success: true, meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) } });
        }
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async exec(sql) {
      db.exec(sql);
      return { count: 1 };
    },
  };
}

function makeBucket() {
  const objects = new Map([
    ["11111111-1111-4111-8111-111111111111", { bytes: new Uint8Array([0xff, 0xd8, 0xff]), contentType: "image/jpeg" }],
    ["sample.jpg", { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), contentType: "image/jpeg" }],
    [`fonts/${TENANT}/sample.woff2`, { bytes: new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01, 0x00, 0x00]), contentType: "font/woff2" }],
  ]);
  return {
    async put(key, value, options) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(await value.arrayBuffer());
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType ?? "application/octet-stream" });
    },
    async get(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        body: entry.bytes,
        get httpMetadata() { return { contentType: entry.contentType }; },
        writeHttpMetadata(headers) { headers.set("content-type", entry.contentType); },
      };
    },
    async delete(key) { objects.delete(key); },
  };
}

function makeKv() {
  const store = new Map();
  return {
    async get(key, type) {
      const value = store.get(key);
      if (value === undefined) return null;
      return type === "json" ? JSON.parse(value) : value;
    },
    async put(key, value) { store.set(key, String(value)); },
    async delete(key) { store.delete(key); },
  };
}

export function buildEnv(db, options = {}) {
  const d1 = makeD1(db);
  return {
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ADMIN_EMAILS: "admin@example.com",
    PORTFOLIO_ADMIN_EMAILS: "admin@example.com",
    TENANT_ID: TENANT,
    LOCAL_DEV_PREVIEW: options.localPreview ? "1" : "0",
    DB: d1,
    ASSETS: {
      async fetch() {
        return new Response("<html>ASSET_FALLBACK</html>", { status: 200, headers: { "content-type": "text/html" } });
      },
    },
    BUCKET: makeBucket(),
    EVENT_IMAGES: makeBucket(),
    CALENDAR_CACHE: makeKv(),
    MEWS_BASE_URL: "https://mews.audit.test",
    MEWS_APP_BASE_URL: "https://pay.mews.audit.test",
    MEWS_CLIENT: "audit-client",
    MEWS_HOTEL_ID: "hotel-1",
    MEWS_CONFIG_ID: "config-hotel",
    MEWS_ADULT_AGE_CATEGORY_ID: "adult-cat",
    MEWS_CHILD_AGE_CATEGORY_ID: "child-cat",
    WEBHOOK_EVENTS: "https://hooks.audit.test/events",
    RECOVERY_ENCRYPTION_SECRET: "audit-encryption-secret-32-bytes-long!",
    RECOVERY_HMAC_SECRET: "audit-hmac-secret-key-32-bytes-long!!",
    ...options.env,
  };
}

/**
 * Keep one migrated SQLite database open while exercising the real Worker.
 * Integration tests can route an Admin Portal proxy fetch into this session
 * and independently read the persisted rows after the write.
 */
export async function createWorkerSession(options = {}) {
  installFetchMock();
  const workerInfo = await loadWorker();
  const template = ensureTemplateDb();
  const dir = mkdtempSync(join(tmpdir(), "cow216-runtime-"));
  let db = null;
  try {
    const dbPath = join(dir, "db.sqlite");
    copyFileSync(template, dbPath);
    db = new DatabaseSync(dbPath);
    db.exec("PRAGMA foreign_keys = ON");
    const env = buildEnv(db, {
      localPreview: Boolean(options.localPreview),
      env: options.env,
    });

    let activeDb = db;
    return {
      db,
      env,
      async fetch(request) {
        const pending = [];
        const response = await workerInfo.worker.fetch(request, env, {
          waitUntil(promise) { pending.push(Promise.resolve(promise)); },
          passThroughOnException() {},
        });
        if (pending.length) await Promise.allSettled(pending);
        return response;
      },
      close() {
        const closingDb = activeDb;
        activeDb = null;
        if (!closingDb) return;
        try {
          closingDb.close();
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    try {
      db?.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    throw error;
  }
}

function materializePath(template, params = {}) {
  return template.replace(/\{([^}]+)\}/g, (_, name) => encodeURIComponent(params[name] ?? `missing-${name}`));
}

export { materializePath };

/** The identity used when the operation does not override `jwt`. */
export function resolveJwtForSpec(spec, concretePath) {
  if (spec.jwt !== undefined) return spec.jwt;
  const needsAdmin = concretePath.startsWith("/api/admin")
    || concretePath.startsWith("/api/themes")
    || concretePath.startsWith("/api/analytics")
    || concretePath === "/api/recovery"
    || concretePath.startsWith("/api/content/editor")
    || concretePath.startsWith("/api/content/events")
    || concretePath.startsWith("/api/content/offers")
    || concretePath.startsWith("/api/content/upgrades")
    || concretePath.startsWith("/api/content/parity")
    || concretePath.startsWith("/api/content/snapshots")
    || concretePath.startsWith("/api/d1");
  return needsAdmin ? TOKENS.admin : null;
}

export function identityLabel(spec, concretePath) {
  const jwt = resolveJwtForSpec(spec, concretePath);
  if (!jwt) return "public (no credential)";
  if (jwt === TOKENS.viewer) return "viewer Access JWT";
  return "admin Access JWT (system_admin fixture)";
}

/**
 * Dispatch one request against a caller-owned SQLite connection and environment.
 * Used by both the isolated route audit and the D1 persistence audit so write
 * and read-back share one migrated database. Does not close the connection.
 */
export async function dispatchRequest(db, spec, envOptions = {}) {
  installFetchMock();
  const workerInfo = await loadWorker();
  const env = buildEnv(db, { localPreview: Boolean(spec.localPreview), env: spec.env, ...envOptions });
  let assetsFetches = 0;
  const originalAssetsFetch = env.ASSETS.fetch;
  env.ASSETS.fetch = async (...args) => { assetsFetches += 1; return originalAssetsFetch(...args); };

  const path = materializePath(spec.path, spec.params);
  const url = new URL(path, BASE_URL);
  if (spec.query) {
    for (const [key, value] of Object.entries(spec.query)) {
      if (Array.isArray(value)) value.forEach((v) => url.searchParams.append(key, String(v)));
      else if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }

  const headers = new Headers(spec.headers ?? {});
  const jwt = resolveJwtForSpec(spec, path);
  if (jwt) headers.set("cf-access-jwt-assertion", jwt);
  if (spec.localPreview) headers.set("x-local-preview", "1");

  let body = spec.body;
  if (body !== undefined && !(body instanceof FormData) && !(body instanceof Uint8Array) && typeof body !== "string") {
    headers.set("content-type", "application/json");
    body = JSON.stringify(body);
  } else if (body !== undefined && spec.contentType && !headers.has("content-type")) {
    headers.set("content-type", spec.contentType);
  }

  resetUpstreamRequests();
  const pending = [];
  const ctx = {
    waitUntil(promise) { pending.push(Promise.resolve(promise).catch(() => undefined)); },
    passThroughOnException() {},
  };
  const request = new Request(url.toString(), {
    method: spec.method ?? "GET",
    headers,
    ...(spec.method && ["POST", "PUT", "PATCH", "DELETE"].includes(spec.method) && body !== undefined ? { body } : {}),
  });

  let response;
  let thrown = null;
  try {
    response = await workerInfo.worker.fetch(request, env, ctx);
  } catch (error) {
    thrown = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }

  if (pending.length) {
    await Promise.race([
      Promise.allSettled(pending),
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]);
  }

  let text = "";
  let json = null;
  let contentType = "";
  let status = 0;
  let headersOut = {};
  if (response) {
    status = response.status;
    contentType = response.headers.get("content-type") ?? "";
    headersOut = Object.fromEntries(response.headers.entries());
    if (spec.method !== "HEAD") {
      text = await response.text();
      if (contentType.includes("json")) {
        try { json = JSON.parse(text); } catch { json = null; }
      }
    }
  }

  return {
    method: spec.method ?? "GET",
    status,
    contentType,
    headers: headersOut,
    text,
    json,
    thrown,
    assetsFetches,
    upstream: getUpstreamRequests(),
  };
}

/**
 * Run one request against a fresh copy of the seeded template database.
 * Spec: { method, path, params, query, body, rawBody, contentType, jwt, headers, localPreview }
 */
export async function runRequest(spec) {
  const template = ensureTemplateDb();
  const dir = mkdtempSync(join(tmpdir(), "cow214-run-"));
  let db = null;
  try {
    resetUpstreamRequests();
    const dbPath = join(dir, "db.sqlite");
    copyFileSync(template, dbPath);
    db = new DatabaseSync(dbPath);
    db.exec("PRAGMA foreign_keys = ON");
    return await dispatchRequest(db, spec);
  } finally {
    try {
      db?.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

export function responseShape(result) {
  if (result.thrown) return "threw";
  if (result.status === 0) return "no_response";
  if (result.method === "HEAD") return "headers-only";
  if (result.contentType.includes("json")) {
    const body = result.json;
    if (body && typeof body === "object" && !Array.isArray(body)) {
      if (typeof body.error === "string") return `error:${body.error}`;
      if (body.error && typeof body.error === "object") {
        return `error:${body.error.code ?? body.error.message ?? "object"}`;
      }
      const keys = Object.keys(body).sort().slice(0, 6);
      return keys.length ? `object:${keys.join(",")}` : "object:{}";
    }
    if (Array.isArray(body)) return `array:${body.length}`;
    return typeof body;
  }
  if (result.contentType.includes("html")) return "html";
  if (result.contentType.includes("svg")) return "svg";
  if (result.contentType.includes("css")) return "css";
  return result.contentType || "empty";
}

export function readInventory() {
  return JSON.parse(readFile("docs/api/route-inventory.json"));
}

export function inventoryOperations() {
  return readInventory().routes.flatMap((route) =>
    route.methods.map((method) => ({ method, path: route.path, route })),
  );
}
