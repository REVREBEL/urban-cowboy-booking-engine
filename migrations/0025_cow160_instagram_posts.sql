-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-160: Property-scoped Instagram Feed (instagram_posts).
-- Adds the canonical instagram_posts table with tenant/location scoping,
-- per-location slug and shortcode uniqueness, status/publish invariants,
-- and feed + image lookup indexes.

CREATE TABLE IF NOT EXISTS instagram_posts (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name))>0),
  slug TEXT NOT NULL CHECK(length(trim(slug))>0),
  media_type TEXT NOT NULL CHECK(media_type IN ('post','reel','unknown')),
  caption TEXT,
  caption_rich_text TEXT,
  instagram_url TEXT NOT NULL CHECK(length(trim(instagram_url))>0),
  image_asset_id TEXT,
  image_url TEXT,
  shortcode TEXT NOT NULL CHECK(length(trim(shortcode))>0),
  instagram_username TEXT NOT NULL CHECK(length(trim(instagram_username))>0),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order>=0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, location_id, slug),
  UNIQUE(tenant_id, location_id, shortcode),
  FOREIGN KEY(tenant_id, location_id) REFERENCES locations(tenant_id, id),
  FOREIGN KEY(tenant_id, image_asset_id) REFERENCES media_assets(tenant_id, id),
  CHECK(published_at IS NULL OR julianday(published_at) IS NOT NULL),
  -- Bi-directional published_at <-> status invariant:
  -- 1. If published, must have a valid published_at timestamp
  CHECK(status<>'published' OR published_at IS NOT NULL),
  -- 2. If NOT published (draft/archived), published_at must be NULL
  CHECK(status='published' OR published_at IS NULL)
);

CREATE INDEX IF NOT EXISTS ix_instagram_posts_feed
  ON instagram_posts(tenant_id, location_id, status, sort_order);

CREATE INDEX IF NOT EXISTS ix_instagram_posts_image
  ON instagram_posts(tenant_id, image_asset_id)
  WHERE image_asset_id IS NOT NULL;
