> **Superseded:** See [M4 owner feedback v11](../m4-owner-feedback-v11/README.md) for user profile avatars.

# M4 — Dedicated Instagram posts

Current review candidate, superseding v9.

## Instagram collection

instagram_posts owns the curated feed per property. Internal id, name, slug, media_type, plain and rich captions, Instagram permalink, image_asset_id, original image_url, shortcode, Instagram username, sort order, publication status and timestamps are dedicated fields. Tenant and property identity are constrained. Slug and shortcode are unique within tenant/property; images reference same-tenant media assets. The hosted Webflow Image and Instagram Image URL are distinct: the hosted copy maps to the reusable media asset and source version, while the external Instagram URL remains a separate source field. The staged images are not yet resolved (40 historical source references, no verified candidate asset IDs). Resolve location availability and actual file identity during import. The historical revision payloads and source references are retained as import evidence, not a second live authority.

Media type is normalized to post/reel/unknown. The historical 20 permalinks establish consistent route classifications (13 posts and 7 reels); opaque Webflow option IDs remain source evidence. A post route does not establish whether the original media is a photo or carousel. Archived/draft flags map to status, published status requires a valid published_at, and published_at preserves the publication timestamp. Collection and locale IDs are source metadata, not operational fields; the collection ID value was not supplied in the headers. All 19 source headers have explicit dispositions. The v10 candidate is schema-only; actual records are imported in M5 after verifying media mappings.

## Validation

103 tables, 1,053 columns, 223 FK groups, 375 indexes, 15 views, zero triggers. All 1,035 prior columns and 322 tracked source fields accounted for, with the 19 Instagram headers mapped explicitly. 1,213 system seed rows verified. 23 targeted checks passed, including insertion of all 20 historical posts into an isolated validation database without fabricated asset IDs. The canonical v10 review table remains empty. Previously approved global setting destinations are retained by catalog regeneration. Strict seed acceptance remains pending 13 tenant reference classifications.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v10.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v10.html

Regenerate with apply_instagram_posts.py, catalog_database_standards.py, build_instagram_manifest.py, seed_reference_data.py, test_instagram_posts.py and audit_reference_seeds.py.
