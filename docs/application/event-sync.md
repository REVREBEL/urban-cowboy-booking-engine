# Automated events and image storage

Engine Options → Events → Auto Publish Events: Save as Draft (default) or Auto-Publish. The tenant-scoped boolean is `events.auto_publish`. The D1 insert trigger applies it only to new, unlocked imported events. Manual events keep their chosen status; subsequent imports preserve publication status.

## Ingestion contract

Populate `source` and `external_key` together; manual events leave both NULL. Use stable event/series keys and never INSERT OR REPLACE.

```sql
INSERT INTO events
  (id, tenant_id, location_id, title, starts_at, source, external_key,
   latitude, longitude, distance_miles, proximity_tier, source_image_url)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
ON CONFLICT(tenant_id, source, external_key)
WHERE source IS NOT NULL AND external_key IS NOT NULL
DO UPDATE SET title = excluded.title, starts_at = excluded.starts_at,
  latitude = excluded.latitude, longitude = excluded.longitude,
  distance_miles = excluded.distance_miles, proximity_tier = excluded.proximity_tier,
  source_image_url = excluded.source_image_url,
  updated_at = datetime('now'), mutation_version = lower(hex(randomblob(16)))
WHERE events.is_locked = 0;
```

Staff edits lock imported events by default. Staff can explicitly unlock. Cancel only by tenant, source and external key with `is_locked = 0`. Never reconcile missing rows from failed/incomplete feeds. A three-month purge must protect staff/manual events and recurring events with no finite end:

```sql
DELETE FROM events
WHERE tenant_id = ?1 AND source = ?2 AND external_key IS NOT NULL AND is_locked = 0
AND (
  (recurrence_type = 'one_time' AND julianday(COALESCE(ends_at, starts_at)) < julianday('now', '-3 months'))
  OR (recurrence_type != 'one_time' AND recurrence_end_at IS NOT NULL
      AND julianday(recurrence_end_at) < julianday('now', '-3 months')
      AND (ends_at IS NULL OR julianday(recurrence_end_at) + julianday(ends_at) - julianday(starts_at) < julianday('now', '-3 months')))
);
```

Coordinates/distance are nullable. For Catskills, measure from Urban Cowboy Lodge; other tenants use their own property. Tiers: On-Property, Short Drive (under 20 miles), Regional Day Trip (20–35 miles); NULL if unknown or out of range. These SQL examples are the external pipeline contract, not scheduled feed jobs.

## Images

Paste an HTTP(S) URL or upload a JPEG, PNG or WebP (up to 10 MiB). Both persist the URL/path in `events.source_image_url`. Uploads use private R2 binding `EVENT_IMAGES` with separate production and staging buckets (`urban-cowboy-event-images`, `urban-cowboy-event-images-staging`), and local development bucket `urban-cowboy-event-images-local`. Provision deployed buckets before deployment. The Worker serves linked published/visible images publicly; draft/archived images require an authorized admin. Removed references stop serving; object lifecycle cleanup is separate.
