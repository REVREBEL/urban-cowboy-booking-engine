-- d1-migration: apply-once
-- COW-150 review fix (PR #566): migration 0006 seeded Denver's `instagram`
-- URL column with a bare handle ('urbancowboydenver') and left
-- `instagram_handle` NULL (Catskills correctly stores the URL in `instagram`
-- and the handle in `instagram_handle`). The location_profile payload schema
-- requires http(s) URLs for `instagram`, so the stored profile could never
-- load into a draft and publish. Move the handle to its own column and store
-- the canonical URL. Guarded on the exact seeded value so operator edits are
-- never clobbered and the statement is a no-op where the row is absent.

UPDATE locations
   SET instagram = 'https://www.instagram.com/urbancowboydenver',
       instagram_handle = 'urbancowboydenver'
 WHERE tenant_id = 'urban-cowboy'
   AND id = '6abd3af61c527fc4985231ee'
   AND instagram = 'urbancowboydenver';
