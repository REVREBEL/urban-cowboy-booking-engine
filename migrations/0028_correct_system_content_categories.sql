-- The icon registry uses a fixed system taxonomy, not tenant-defined values.
INSERT OR IGNORE INTO sys_content_categories(id,code,name,description,sort_order)
VALUES ('other','other','Other','Assets that do not fit another system category.',50);
-- Existing catch-all and legacy classifications have no equivalent in the new taxonomy.
UPDATE icons SET category_id='other', category='other'
 WHERE category_id NOT IN ('property','rooms','outlet','location','other')
    OR category_id IS NULL
    OR lower(trim(category)) IN ('general','amenities');
DELETE FROM sys_content_categories WHERE id<>'other';
INSERT INTO sys_content_categories (id,code,name,description,sort_order) VALUES
 ('property','property','Property','Property-wide identity, information and visual assets.',10),
 ('rooms','rooms','Rooms','Guest rooms, suites and room-related assets.',20),
 ('outlet','outlet','Outlet','Food, beverage and other outlet assets.',30),
 ('location','location','Location','Property locations, buildings and place-specific assets.',40)
ON CONFLICT(id) DO UPDATE SET code=excluded.code,name=excluded.name,description=excluded.description,sort_order=excluded.sort_order,active=1;
UPDATE sys_content_categories SET name='Other',description='Assets that do not fit another system category.',sort_order=50,active=1 WHERE id='other';
