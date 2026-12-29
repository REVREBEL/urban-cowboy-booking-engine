// COW-160: curated Instagram feed lifecycle and guest-output contract tests.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  listAdminInstagramPosts,
  getAdminInstagramPost,
  saveAdminInstagramPost,
  deleteAdminInstagramPost,
  setAdminInstagramPostStatus,
  listGuestInstagramPosts,
} from "../worker/instagram-admin.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (relPath: string) => readFileSync(new URL(relPath, root), "utf8");
const TENANT_A = "urban-cowboy";
const TENANT_B = "other-tenant";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const migrationFiles = readdirSync(new URL("../migrations/", import.meta.url))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of migrationFiles) {
    db.exec(read(`migrations/${file}`));
    if (file.includes("0001_baseline")) {
      db.exec(`
        INSERT OR IGNORE INTO tenants (id, slug, name) VALUES
          ('${TENANT_A}', 'urban-cowboy', 'Urban Cowboy'),
          ('${TENANT_B}', 'other-tenant', 'Other Tenant');
      `);
    }
  }
  db.exec(`
    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('loc-catskills', '${TENANT_A}', 'catskills', 'The Catskills'),
      ('loc-nashville', '${TENANT_A}', 'nashville', 'Nashville'),
      ('loc-other-tenant', '${TENANT_B}', 'other', 'Other Property');
    INSERT INTO media_assets (id, tenant_id, location_id, kind, squarespace_url) VALUES
      ('asset-uc', '${TENANT_A}', 'loc-catskills', 'image', 'https://images.example.com/uc.jpg'),
      ('asset-nashville', '${TENANT_A}', 'loc-nashville', 'image', 'https://images.example.com/nashville.jpg'),
      ('asset-other', '${TENANT_B}', NULL, 'image', 'https://images.example.com/other.jpg');
  `);
  return db;
}

function makeD1Adapter(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let bound: unknown[] = [];
      return {
        bind(...args: unknown[]) { bound = args; return this; },
        async all() {
          const stmt = db.prepare(sql);
          return { results: /\?\d+/.test(sql)
            ? stmt.all(Object.fromEntries(bound.map((v, i) => [`?${i + 1}`, v])))
            : stmt.all(...bound) };
        },
        async first() {
          const stmt = db.prepare(sql);
          const row = /\?\d+/.test(sql)
            ? stmt.get(Object.fromEntries(bound.map((v, i) => [`?${i + 1}`, v])))
            : stmt.get(...bound);
          return (row as Record<string, unknown>) ?? null;
        },
        async run() {
          const stmt = db.prepare(sql);
          const res = /\?\d+/.test(sql)
            ? stmt.run(Object.fromEntries(bound.map((v, i) => [`?${i + 1}`, v])))
            : stmt.run(...bound);
          return { success: true, meta: { changes: res.changes } };
        },
      };
    },
  };
}

const portfolioAdmin: Principal = {
  sub: "admin-1",
  email: "admin@urbancowboy.com",
  groups: ["admin"],
  roles: ["viewer", "admin"],
  authorizedProperties: "all",
  tenantId: TENANT_A,
};
const auth = (p: Principal) => async () => p;

function postBody(overrides: Record<string, unknown> = {}) {
  return {
    id: "post-1",
    name: "Instagram 01",
    slug: "instagram-01",
    mediaType: "post",
    shortcode: "Da3ai7Uh_FS",
    instagramUsername: "urbancowboylodge",
    instagramUrl: "https://www.instagram.com/urbancowboylodge/p/Da3ai7Uh_FS/",
    caption: "Come stay with us",
    captionRichText: "<p onclick=\"bad()\">Come stay <script>alert(1)</script>with us</p>",
    sortOrder: 1,
    ...overrides,
  };
}

function jsonRequest(path: string, body: unknown, method = "POST") {
  return new Request(`https://admin.test${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("COW-160 create, scoped duplicates, media identity and sanitization", async () => {
  const db = makeDb();
  const env: any = { DB: makeD1Adapter(db), TENANT_ID: TENANT_A };

  const created = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", { ...postBody(), locationId: "loc-catskills" }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(created.status, 201);
  const createdBody = await created.json() as any;
  assert.equal(createdBody.post.status, "draft");
  assert.equal(createdBody.post.slug, "instagram-01");
  assert.ok(!createdBody.post.captionRichText.includes("script"));
  assert.ok(!createdBody.post.captionRichText.includes("onclick"));

  const withAsset = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts/post-1", {
      ...postBody(), locationId: "loc-catskills", imageAssetId: "asset-uc",
    }, "PUT"),
    env, "post-1", auth(portfolioAdmin),
  );
  assert.equal(withAsset.status, 200);
  assert.equal((await withAsset.json() as any).post.imageAssetId, "asset-uc");

  const clearedAsset = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts/post-1", {
      ...postBody(), locationId: "loc-catskills", imageAssetId: null,
    }, "PUT"),
    env, "post-1", auth(portfolioAdmin),
  );
  assert.equal(clearedAsset.status, 200);
  assert.equal((await clearedAsset.json() as any).post.imageAssetId, null);

  const dupSlug = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", {
      ...postBody(), id: "post-2", slug: "instagram-01", shortcode: "OtherCode1", locationId: "loc-catskills",
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(dupSlug.status, 409);
  assert.equal((await dupSlug.json() as any).error, "duplicate_slug");

  const dupShortcode = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", {
      ...postBody(), id: "post-3", slug: "another-slug", locationId: "loc-catskills",
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(dupShortcode.status, 409);
  assert.equal((await dupShortcode.json() as any).error, "duplicate_shortcode");

  // Same slug/shortcode in a different property is allowed.
  const otherProperty = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", { ...postBody(), id: "post-4", locationId: "loc-nashville" }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(otherProperty.status, 201);

  const crossTenantAsset = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", {
      ...postBody(), id: "post-5", slug: "different-slug", shortcode: "Different1",
      imageAssetId: "asset-other", locationId: "loc-catskills",
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );
  assert.equal(crossTenantAsset.status, 400);
  assert.equal((await crossTenantAsset.json() as any).error, "image_asset_not_found");

  const list = await listAdminInstagramPosts(
    new Request("https://admin.test/api/admin/instagram-posts?location=loc-catskills"),
    env,
    auth(portfolioAdmin),
  );
  assert.equal(list.status, 200);
  const rows = (await list.json() as any).posts;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mediaType, "post");
  assert.equal(rows[0].slug, "instagram-01");
});

test("COW-160 publication lifecycle and guest output are published-only and sanitized", async () => {
  const db = makeDb();
  const env: any = { DB: makeD1Adapter(db), TENANT_ID: TENANT_A };
  await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", {
      ...postBody(), locationId: "loc-catskills", imageAssetId: "asset-uc",
    }),
    env,
    undefined,
    auth(portfolioAdmin),
  );

  const guestBefore = await listGuestInstagramPosts(
    new Request("https://guest.test/api/content/instagram-posts?location=loc-catskills"),
    env,
  );
  assert.equal(guestBefore.status, 200);
  assert.equal(((await guestBefore.json() as any).posts ?? []).length, 0);

  const published = await setAdminInstagramPostStatus(
    jsonRequest("/api/admin/instagram-posts/post-1/status", { status: "published" }),
    env,
    "post-1",
    auth(portfolioAdmin),
  );
  assert.equal(published.status, 200);
  const publishedBody = await published.json() as any;
  assert.equal(publishedBody.post.status, "published");
  assert.ok(publishedBody.post.publishedAt && !Number.isNaN(Date.parse(publishedBody.post.publishedAt)));

  const guestAfter = await listGuestInstagramPosts(
    new Request("https://guest.test/api/content/instagram-posts?location=loc-catskills"),
    env,
  );
  assert.equal(guestAfter.status, 200);
  const guestPosts = (await guestAfter.json() as any).posts;
  assert.equal(guestPosts.length, 1);
  assert.equal(guestPosts[0].mediaType, "post");
  assert.equal(guestPosts[0].shortcode, "Da3ai7Uh_FS");
  assert.ok(!guestPosts[0].captionRichText.includes("script"));
  assert.equal(guestPosts[0].hostedImageUrl, "https://images.example.com/uc.jpg");
  assert.equal(guestPosts[0].imageUrl, null);

  const crossTenant = await listGuestInstagramPosts(
    new Request("https://guest.test/api/content/instagram-posts?tenant=other-tenant"),
    env,
  );
  assert.equal(crossTenant.status, 403);

  const unpublished = await setAdminInstagramPostStatus(
    jsonRequest("/api/admin/instagram-posts/post-1/status", { status: "draft" }),
    env,
    "post-1",
    auth(portfolioAdmin),
  );
  assert.equal(unpublished.status, 200);
  const guestFinal = await listGuestInstagramPosts(
    new Request("https://guest.test/api/content/instagram-posts?location=loc-catskills"),
    env,
  );
  assert.equal(((await guestFinal.json() as any).posts ?? []).length, 0);

  const get = await getAdminInstagramPost(
    new Request("https://admin.test/api/admin/instagram-posts/post-1"),
    env,
    "post-1",
    auth(portfolioAdmin),
  );
  assert.equal(get.status, 200);
  const getBody = await get.json() as any;
  assert.equal(getBody.post.status, "draft");

  const removed = await deleteAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts/post-1", {}, "DELETE"),
    env,
    "post-1",
    auth(portfolioAdmin),
  );
  assert.equal(removed.status, 200);
});


test("COW-160 review: composite FKs and publication invariant are enforced in SQLite", () => {
  const db = makeDb();
  const base = postBody();
  const insert = (status: string, publishedAt: string | null, id: string) =>
    db.prepare(`INSERT INTO instagram_posts
      (id, tenant_id, location_id, name, slug, media_type, instagram_url, shortcode,
       instagram_username, sort_order, status, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, TENANT_A, "loc-catskills", base.name, `db-${id}`, base.mediaType,
      base.instagramUrl, `DB${id}`, base.instagramUsername, 0, status, publishedAt,
    );

  // Published without published_at, and draft/archived with a timestamp, must both fail.
  assert.throws(() => insert("published", null, "bad-published"), /CHECK constraint failed/);
  assert.throws(() => insert("draft", "2026-01-01 00:00:00", "bad-draft"), /CHECK constraint failed/);
  assert.throws(() => insert("archived", "2026-01-01 00:00:00", "bad-archived"), /CHECK constraint failed/);

  // Tenant-scoped composite FKs reject a location or asset from another tenant.
  assert.throws(
    () => db.prepare(`INSERT INTO instagram_posts
      (id, tenant_id, location_id, name, slug, media_type, instagram_url, shortcode, instagram_username, sort_order, status)
      VALUES ('bad-location', ?, ?, 'x', 'bad-location', 'post', ?, 'BadLocation', 'uc', 0, 'draft')`)
      .run(TENANT_A, "loc-other-tenant", base.instagramUrl),
    /FOREIGN KEY constraint failed/,
  );
  assert.throws(
    () => db.prepare(`INSERT INTO instagram_posts
      (id, tenant_id, location_id, name, slug, media_type, instagram_url, shortcode, instagram_username, sort_order, status, image_asset_id)
      VALUES ('bad-asset', ?, ?, 'x', 'bad-asset', 'post', ?, 'BadAsset', 'uc', 0, 'draft', ?)`)
      .run(TENANT_A, "loc-catskills", base.instagramUrl, "asset-other"),
    /FOREIGN KEY constraint failed/,
  );
});

test("COW-160 review: cross-property media, cross-tenant scope and guest property scoping", async () => {
  const db = makeDb();
  const env: any = { DB: makeD1Adapter(db), TENANT_ID: TENANT_A };

  const crossProperty = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", {
      ...postBody(), locationId: "loc-catskills", imageAssetId: "asset-nashville",
    }),
    env, undefined, auth(portfolioAdmin),
  );
  assert.equal(crossProperty.status, 400);
  assert.equal((await crossProperty.json() as any).error, "image_asset_cross_property");

  const crossTenantLocation = await saveAdminInstagramPost(
    jsonRequest("/api/admin/instagram-posts", {
      ...postBody(), id: "post-cross-tenant", locationId: "loc-other-tenant",
    }),
    env, undefined, auth(portfolioAdmin),
  );
  assert.equal(crossTenantLocation.status, 403);

  const guestNoScope = await listGuestInstagramPosts(
    new Request("https://guest.test/api/content/instagram-posts"),
    env,
  );
  assert.equal(guestNoScope.status, 400);
  assert.equal((await guestNoScope.json() as any).error, "location_required");
});
