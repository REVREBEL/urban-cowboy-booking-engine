#!/usr/bin/env node
// COW-186: reconcile the pre-built Squarespace SERVICE products into the
// squarespace_room_products mapping table.
//
// The approved production Squarespace 7.1 structure already exists: one hidden,
// non-selling SERVICE product per room type, with the room's Mews room category
// UUID stored as the product SKU. This script only records that mapping. It
// never creates products and never writes D1 directly.
//
// Default mode is read-only: it paginates the Products API v2
// (GET /v2/commerce/products?type=SERVICE) and prints a reconciliation plan.
//
//   node scripts/sync-squarespace-products.mjs --room-types room-types.json
//   node scripts/sync-squarespace-products.mjs --room-types room-types.json --sql-out /tmp/squarespace-products.sql
//   node scripts/sync-squarespace-products.mjs --products products.json --room-types room-types.json   (offline)
//
// Room types come from D1, not from Squarespace, so they must be exported first:
//   wrangler d1 execute urban-cowboy-content --remote --json \
//     --command "SELECT id, name, mews_room_category_id FROM room_types" > room-types.json
//
// Applying is a separate, explicit step (production needs its own approval):
//   wrangler d1 execute urban-cowboy-content --local  --file /tmp/squarespace-products.sql
//   wrangler d1 execute urban-cowboy-content --remote --file /tmp/squarespace-products.sql
//
// Credentials: SQUARESPACE_API_KEY from the environment or the shared .env.

import { readFile, writeFile } from "node:fs/promises";

const {
  parseServiceProductsPage,
  buildSquarespaceProductMappingPlan,
  renderSquarespaceMappingSql,
} = await import("../worker/squarespace-products.ts");

const DEFAULT_TENANT = "urban-cowboy";
const DEFAULT_BASE_URL = "https://api.squarespace.com";
const PAGE_LIMIT = 50;

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

async function loadEnvSecret(name) {
  if (process.env[name]?.trim()) return process.env[name].trim();
  try {
    const raw = await readFile(new URL("../.env", import.meta.url), "utf8");
    const match = raw.match(new RegExp(`^${name}=(.*)$`, "m"));
    const value = match?.[1]?.trim().replace(/^["']|["']$/g, "");
    return value || null;
  } catch {
    return null;
  }
}

async function loadRoomTypes(path) {
  if (!path) return [];
  const raw = JSON.parse(await readFile(path, "utf8"));
  const list = Array.isArray(raw) ? raw : raw.results ?? raw.roomTypes;
  if (!Array.isArray(list)) {
    throw new Error("room types file must be an array (wrangler --json output) or { roomTypes: [] }");
  }
  return list.map((room) => ({
    id: String(room.id),
    name: String(room.name ?? ""),
    mewsSku: room.mews_room_category_id == null ? null : String(room.mews_room_category_id),
  }));
}

async function fetchAllProducts(baseUrl, apiKey, log) {
  const products = [];
  let cursor = null;
  let pages = 0;
  do {
    const url = new URL(`${baseUrl}/v2/commerce/products`);
    url.searchParams.set("type", "SERVICE");
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url, {
      headers: {
        authorization: `Bearer ${apiKey}`,
        // Required by the v2 spec on every request.
        "user-agent": "REVREBEL Urban Cowboy Booking Engine (COW-186 product mapping)",
      },
    });
    if (!response.ok) {
      throw new Error(`Products API failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
    }
    const payload = await response.json();
    const page = parseServiceProductsPage(payload);
    products.push(...page.products);
    cursor = page.cursor;
    pages += 1;
    log(`fetched page ${pages}: ${page.products.length} product(s)`);
  } while (cursor && pages < 100);
  return products;
}

async function main() {
  const roomTypesPath = argValue("--room-types");
  const productsPath = argValue("--products");
  const sqlOut = argValue("--sql-out");
  const tenantId = argValue("--tenant") ?? process.env.TENANT_ID ?? DEFAULT_TENANT;
  const baseUrl = (argValue("--api-base") ?? process.env.SQUARESPACE_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");

  // Generating SQL without room types would silently produce nothing; refuse.
  if (!roomTypesPath || (sqlOut && !roomTypesPath)) {
    console.error(
      "--room-types <file> is required.\n" +
        "Room types come from D1 (table room_types), not from Squarespace.\n" +
        "Export them first, for example:\n" +
        "  wrangler d1 execute urban-cowboy-content --remote --json " +
        "--command \"SELECT id, name, mews_room_category_id FROM room_types\" > room-types.json",
    );
    process.exit(1);
  }

  const roomTypes = await loadRoomTypes(roomTypesPath);
  if (!roomTypes.length) {
    console.error("--room-types produced no room types; refusing to plan an import");
    process.exit(1);
  }

  let products;
  if (productsPath) {
    const raw = JSON.parse(await readFile(productsPath, "utf8"));
    const page = parseServiceProductsPage(Array.isArray(raw) ? { products: raw } : raw);
    products = page.products;
    console.log(`source      : ${productsPath} (offline)`);
  } else {
    const apiKey = await loadEnvSecret("SQUARESPACE_API_KEY");
    if (!apiKey) {
      console.error("SQUARESPACE_API_KEY is not set (environment or .env); use --products for an offline run");
      process.exit(1);
    }
    console.log(`source      : ${baseUrl}/v2/commerce/products?type=SERVICE`);
    products = await fetchAllProducts(baseUrl, apiKey, (line) => console.log(`  ${line}`));
  }

  const plan = buildSquarespaceProductMappingPlan(tenantId, roomTypes, products);
  const skus = products.reduce((total, product) => total + product.skus.length, 0);

  console.log(`tenant      : ${tenantId}`);
  console.log(`room types  : ${roomTypes.length}`);
  console.log(`products    : ${products.length} (${skus} SKU(s))`);
  console.log(`mapped      : ${plan.rows.length}`);
  console.log(`unresolved  : ${plan.unresolvedRooms.length}`);
  console.log(`unmapped    : ${plan.unmappedProducts.length}`);

  if (plan.unresolvedRooms.length) {
    console.log("\nunresolved rooms:");
    for (const room of plan.unresolvedRooms) {
      console.log(`  - ${room.roomTypeId} (${room.roomName || "unnamed"}): ${room.reason}`);
    }
  }
  if (plan.unmappedProducts.length) {
    console.log("\nSERVICE products not claimed by any room (informational):");
    for (const product of plan.unmappedProducts.slice(0, 20)) {
      console.log(`  - ${product.squarespaceProductId} (${product.productName || "unnamed"}): SKU(s) ${product.skus.join(", ") || "none"}`);
    }
  }

  console.log("\nroom mapping:");
  for (const row of plan.rows) {
    console.log(`  ${row.roomTypeId.padEnd(42)} ${row.mewsSku} -> ${row.squarespaceProductId}`);
  }

  if (sqlOut) {
    if (!plan.rows.length) {
      console.error("--sql-out given but no rooms resolved; refusing to write an empty mapping");
      process.exit(1);
    }
    await writeFile(sqlOut, renderSquarespaceMappingSql(plan), "utf8");
    console.log(`\nwrote ${sqlOut}`);
    console.log("Review it, then apply explicitly:");
    console.log("  wrangler d1 execute urban-cowboy-content --remote --file " + sqlOut);
  } else {
    console.log("\nread-only plan; pass --sql-out <file> to generate the mapping SQL");
  }
}

main().catch((error) => {
  console.error(String(error?.message ?? error));
  process.exit(1);
});
