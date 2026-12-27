# COW-99 — Captured editorial photo import (historical source format)

**Status:** offline capture importer only. **Date:** 2026-11-23. **Follows:** [W2.3 CMS import](w2-3-cms-import-reconciliation.md).

This document records the legacy source format used to import captured editorial
photo metadata. It is not a runtime integration: the Worker does not fetch
Webflow, and this tool accepts captured JSON only. Guest content reads are
canonical D1-only; see [COW-217 cutover](cow217-d1-cutover.md). The importer
stores URL references only — no image binaries are downloaded or rehosted.

## Adapter contract

`worker/photo-source-adapter.ts` defines the provider-neutral boundary:

- `PhotoSourceAdapter.parse(input)` returns a `PhotoSourceSnapshot` with stable aliases, room type references, one-based gallery positions, metadata, issues and the rooms seen in the source.
- `worker/photo-source-webflow.ts` is an offline parser for captured CMS payloads. It emits the provider-neutral snapshot; it makes no network requests. Room types resolve from the imported item ID or the explicit `mews-room-type-id` binding — never from a filename or gallery heading. Zero or ambiguous matches are reported and skipped.
- A later Squarespace adapter implements the same contract. For a photo that replaces an existing image it emits `sameAs`, pointing at an existing alias (for example a Webflow file ID); the importer resolves that alias to the same master media ID.

## Master media identity

- New IDs are derived deterministically from `(tenant, provider-neutral logical key)` and use the neutral `mm-` prefix. URLs and provider names never become identity.
- `media_aliases` holds stable source identifiers (`webflow_file_id`, `webflow_cdn_url`, and any future provider alias). Resolution is tenant-scoped and joins `media_assets` on both tenant and ID, so another tenant's alias is never reused.
- A re-import resolves the same aliases, updates `squarespace_url`/`squarespace_url`-backed version URL, dimensions and alt text on the **same** `media_assets.id`, and upserts the same placement ID (`pl-<roomTypeId>-<mediaId>`). Hotspot mappings keyed on media/placement IDs survive.
- Reordering changes only `media_placements.display_order`. Room remapping adds a placement; the old placement is never deleted. A single source image may be placed in several rooms: one master asset, one placement per room, one `update` decision after the first `create`.
- New assets get version 1 (`<mediaId>:v1`) and a matching `media_asset_metadata.current_version_id`. An existing asset keeps its real version IDs and current pointer: a URL-only re-import never creates a version row and never rewinds a replacement (e.g. an arbitrary v1 key with an active v2).
- `--db <sqlite-file>` is opened **read-only** and validated against the required schema; a dry run never migrates or mutates the supplied export.
- Guest galleries read the immutable `roomGallery` snapshot, not live placements. `--sql-out` emits a reviewable SQL artifact from the local export. It does not apply or publish changes; follow the repository's approved D1 change workflow to review and apply any generated SQL.
- A URL-only reimport preserves known width/height when the source omits dimensions (`COALESCE` in the current-version update), so replacement/crop decisions keep their geometry facts.

## Safety properties

1. Rooms that do not resolve to exactly one canonical room type contribute no statements.
2. An unresolved/invalid photo is reported and skipped; it never creates a placeholder media ID.
3. Duplicate source aliases in one run are reported; only the first is imported.
4. Removed source images are **reported only**. No `DELETE` statement is ever emitted.
5. Placement order collisions are freed by parking the occupying placement once; a re-import with unchanged order produces no park update.
6. Aliases are inserted with `ON CONFLICT DO NOTHING`, so a second provider cannot steal an existing master ID.

## CLI

```bash
# Offline dry run from a captured editorial payload
node scripts/sync-webflow-photos.mjs \
  --file tests/fixtures/webflow-room-types-photos.json \
  --room-types tests/fixtures/webflow-photo-room-types.json

# Emit a reviewable artifact only. --sql-out requires a local DB export and
# the explicit D1 location ID; this command performs no remote operation.
node scripts/sync-webflow-photos.mjs --file photos.json --room-types room-types.json \
  --db local.sqlite --location catskills --sql-out captured-photos-review.sql
```

`--room-types` is required for explicit room resolution. `--db` points at a
local SQLite file built from a D1 export and is mandatory with `--sql-out`.
Without it, the dry run seeds the supplied room types into an in-memory
database, so per-room matching is meaningful but existing-state diffs are
empty. `--now` fixes the timestamp for deterministic output.

The dry-run report shows matched, created, updated, duplicate, invalid, unresolved and reported-removed counts plus each source issue. `--sql-out` writes an atomic D1 file import script with no deletions and no explicit transaction statements.

## Verification

```bash
node --test tests/webflowPhotoImport.test.ts
npm test                 # 588 tests pass
npm run typecheck
npm run lint:controls
npm run d1:migrate:check
```

The test suite covers explicit room resolution, deterministic IDs, ordered placements, URL changes, provider switch, duplicate aliases, tenant isolation, room remapping, shared images across rooms, arbitrary v1/current-v2 preservation, repeated idempotent import, read-only `--db`, empty-source safety, non-deletion, published-gallery URL refresh with draft preservation, null-dimension geometry preservation, and the local CLI artifact → local D1 read-back workflow. Live provider fetching and direct remote D1 application are intentionally unsupported.

## Next

This historical importer supplies durable master IDs for existing photo
references. It is not part of guest runtime or a live content sync process.
