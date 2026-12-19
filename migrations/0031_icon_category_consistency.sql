-- d1-migration: apply-once
-- Keep the legacy category code synchronized with the canonical reference.
-- Only update rows where category is out of sync to avoid unbatched full-table write locks.
UPDATE icons SET category=(SELECT code FROM sys_content_categories WHERE id=icons.category_id)
WHERE category_id IS NOT NULL
  AND category IS NOT (SELECT code FROM sys_content_categories WHERE id=icons.category_id)
  AND EXISTS(SELECT 1 FROM sys_content_categories WHERE id=icons.category_id);
CREATE TRIGGER icons_category_consistency_insert BEFORE INSERT ON icons
WHEN NOT EXISTS(SELECT 1 FROM sys_content_categories WHERE id=NEW.category_id AND code=NEW.category AND active=1)
BEGIN SELECT RAISE(ABORT,'invalid_icon_category'); END;
CREATE TRIGGER icons_category_consistency_update BEFORE UPDATE OF category,category_id ON icons
WHEN NOT EXISTS(SELECT 1 FROM sys_content_categories WHERE id=NEW.category_id AND code=NEW.category AND active=1)
BEGIN SELECT RAISE(ABORT,'invalid_icon_category'); END;
