-- d1-migration: apply-once
-- System-owned content classification shared by content registries.
CREATE TABLE sys_content_categories (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO sys_content_categories (id, code, name, description, sort_order) VALUES
 ('general','general','General','Content without a more specific classification.',0),
 ('amenities','amenities','Amenities','Icons and content representing guest amenities and features.',10);

-- Preserve existing category values and map them into system-owned references.
INSERT OR IGNORE INTO sys_content_categories (id, code, name, description, sort_order)
SELECT lower(replace(category,' ','-')), lower(replace(category,' ','-')), trim(category),
       'Migrated from existing icon classification.', 100
  FROM icons WHERE trim(category) <> '';

ALTER TABLE icons ADD COLUMN category_id TEXT REFERENCES sys_content_categories(id);
UPDATE icons SET category_id = (
  SELECT c.id FROM sys_content_categories c
   WHERE c.code=lower(replace(icons.category,' ','-'))
);
CREATE TRIGGER icons_category_required_insert
BEFORE INSERT ON icons WHEN NEW.category_id IS NULL
BEGIN SELECT RAISE(ABORT,'icon_category_required'); END;
CREATE TRIGGER icons_category_required_update
BEFORE UPDATE OF category_id ON icons WHEN NEW.category_id IS NULL
BEGIN SELECT RAISE(ABORT,'icon_category_required'); END;
DROP INDEX IF EXISTS idx_icons_by_category;
CREATE INDEX idx_icons_by_category ON icons(tenant_id,category_id,is_global,status,name);
