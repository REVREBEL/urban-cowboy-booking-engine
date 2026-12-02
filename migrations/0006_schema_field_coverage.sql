-- d1-migration: apply-once

-- Candidate schema coverage: preserve source attributes independently of application integration.

-- Nullable fields preserve unknown source values; no values invented.

ALTER TABLE locations ADD COLUMN full_name TEXT;

ALTER TABLE locations ADD COLUMN short_name TEXT;

ALTER TABLE locations ADD COLUMN address_line_1 TEXT;

ALTER TABLE locations ADD COLUMN address_line_2 TEXT;

ALTER TABLE locations ADD COLUMN city TEXT;

ALTER TABLE locations ADD COLUMN state TEXT;

ALTER TABLE locations ADD COLUMN postal_code TEXT;

ALTER TABLE locations ADD COLUMN primary_phone TEXT;

ALTER TABLE locations ADD COLUMN front_desk_operations_emails TEXT;

ALTER TABLE locations ADD COLUMN reservations_email TEXT;

ALTER TABLE locations ADD COLUMN sales_email TEXT;

ALTER TABLE locations ADD COLUMN general_email TEXT;

ALTER TABLE locations ADD COLUMN website TEXT;

ALTER TABLE locations ADD COLUMN instagram TEXT;

ALTER TABLE locations ADD COLUMN facebook TEXT;

ALTER TABLE locations ADD COLUMN tripadvisor_url TEXT;

ALTER TABLE locations ADD COLUMN short_description TEXT;

ALTER TABLE locations ADD COLUMN long_description TEXT;

ALTER TABLE locations ADD COLUMN location_details TEXT;

ALTER TABLE locations ADD COLUMN google_maps_url TEXT;

ALTER TABLE locations ADD COLUMN instagram_handle TEXT;

ALTER TABLE locations ADD COLUMN privacy_policy TEXT;

ALTER TABLE locations ADD COLUMN terms_conditions TEXT;

ALTER TABLE locations ADD COLUMN accessibility TEXT;

ALTER TABLE locations ADD COLUMN youtube TEXT;

ALTER TABLE amenities_features ADD COLUMN full_name TEXT;

ALTER TABLE amenities_features ADD COLUMN marketing_headline TEXT;

ALTER TABLE amenities_features ADD COLUMN marketing_subheadline TEXT;

ALTER TABLE events ADD COLUMN slug TEXT;

ALTER TABLE events ADD COLUMN short_description TEXT;

ALTER TABLE events ADD COLUMN long_description TEXT;

ALTER TABLE events ADD COLUMN read_more_url TEXT;

ALTER TABLE events ADD COLUMN adults_only_21 INTEGER CHECK(adults_only_21 IN (0,1));

ALTER TABLE rates ADD COLUMN slug TEXT;

INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS(SELECT 1 FROM photo_hotspot_mappings AS NEW WHERE NOT EXISTS (SELECT 1 FROM amenities_features a WHERE a.id=NEW.amenity_id AND a.tenant_id=NEW.tenant_id)
 OR NOT EXISTS (SELECT 1 FROM media_versions v WHERE v.id=NEW.source_version_id AND v.media_asset_id=NEW.media_asset_id)
 OR (NEW.derived_from IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.derived_from AND h.tenant_id=NEW.tenant_id))
 OR (NEW.duplicate_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.duplicate_of AND h.tenant_id=NEW.tenant_id))
 OR (NEW.placement_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_placements p WHERE p.id=NEW.placement_id AND p.tenant_id=NEW.tenant_id AND p.media_asset_id=NEW.media_asset_id)));
DELETE FROM amenity_registry_assertions;

CREATE TRIGGER photo_hotspot_mappings_scope_insert BEFORE INSERT ON photo_hotspot_mappings
WHEN NOT EXISTS (SELECT 1 FROM amenities_features a WHERE a.id=NEW.amenity_id AND a.tenant_id=NEW.tenant_id)
 OR NOT EXISTS (SELECT 1 FROM media_versions v WHERE v.id=NEW.source_version_id AND v.media_asset_id=NEW.media_asset_id)
 OR (NEW.derived_from IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.derived_from AND h.tenant_id=NEW.tenant_id))
 OR (NEW.duplicate_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.duplicate_of AND h.tenant_id=NEW.tenant_id))
 OR (NEW.placement_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_placements p WHERE p.id=NEW.placement_id AND p.tenant_id=NEW.tenant_id AND p.media_asset_id=NEW.media_asset_id))
BEGIN SELECT RAISE(ABORT,'invalid_hotspot_relationship'); END;

CREATE TRIGGER photo_hotspot_mappings_scope_update BEFORE UPDATE ON photo_hotspot_mappings
WHEN NOT EXISTS (SELECT 1 FROM amenities_features a WHERE a.id=NEW.amenity_id AND a.tenant_id=NEW.tenant_id)
 OR NOT EXISTS (SELECT 1 FROM media_versions v WHERE v.id=NEW.source_version_id AND v.media_asset_id=NEW.media_asset_id)
 OR (NEW.derived_from IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.derived_from AND h.tenant_id=NEW.tenant_id))
 OR (NEW.duplicate_of IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photo_hotspot_mappings h WHERE h.id=NEW.duplicate_of AND h.tenant_id=NEW.tenant_id))
 OR (NEW.placement_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_placements p WHERE p.id=NEW.placement_id AND p.tenant_id=NEW.tenant_id AND p.media_asset_id=NEW.media_asset_id))
BEGIN SELECT RAISE(ABORT,'invalid_hotspot_relationship'); END;

CREATE INDEX [idx_amenities_features_by_scope]
ON [amenities_features] (
  [tenant_id] ASC,
  [is_global] ASC,
  [active] ASC,
  [type_id] ASC,
  [category_id] ASC
);

DROP INDEX idx_amenity_feature_by_scope;

CREATE UNIQUE INDEX [idx_amenities_features_slug]
ON [amenities_features] (
  [tenant_id] ASC,
  [slug] ASC
);

DROP INDEX idx_amenity_feature_slug;

CREATE INDEX idx_app_settings_locations_location ON "app_settings_locations"(tenant_id,location_id,setting_id);

DROP INDEX idx_app_setting_locations_location;

CREATE INDEX idx_photo_hotspot_mapping_revisions_asset
  ON photo_hotspot_mapping_revisions (tenant_id, media_asset_id, to_version_id);

DROP INDEX idx_hotspot_mapping_revisions_asset;

CREATE INDEX idx_photo_hotspot_mapping_revisions_mapping
  ON photo_hotspot_mapping_revisions (tenant_id, mapping_id, created_at DESC);

DROP INDEX idx_hotspot_mapping_revisions_mapping;

CREATE INDEX idx_photo_hotspot_mappings_duplicate
  ON photo_hotspot_mappings (tenant_id, duplicate_of);

DROP INDEX idx_hotspot_mappings_duplicate;

CREATE INDEX idx_photo_hotspot_mappings_tenant_amenity
  ON photo_hotspot_mappings (tenant_id, amenity_id);

DROP INDEX idx_hotspot_mappings_tenant_amenity;

CREATE INDEX idx_photo_hotspot_mappings_tenant_media
  ON photo_hotspot_mappings (tenant_id, media_asset_id, placement_id, status, display_order);

DROP INDEX idx_hotspot_mappings_tenant_media;

CREATE INDEX idx_photo_hotspot_mappings_tenant_review
  ON photo_hotspot_mappings (tenant_id, review_state, status);

DROP INDEX idx_hotspot_mappings_tenant_review;

CREATE INDEX idx_media_assets_metadata_tenant_status
  ON "media_assets_metadata" (tenant_id, status);

DROP INDEX idx_media_asset_metadata_tenant_status;

CREATE UNIQUE INDEX idx_content_items_scope_kind
  ON content_items (tenant_id,location_id,id,kind);

DROP INDEX idx_review_content_items_scope_kind;

CREATE INDEX idx_extras_status_sort ON extras (tenant_id,status,sort_order,id);

DROP INDEX idx_review_extras_status_sort;

CREATE UNIQUE INDEX idx_extras_tenant_id ON extras (tenant_id,id);

DROP INDEX idx_review_extras_tenant_id;

CREATE UNIQUE INDEX idx_rates_tenant_id ON "rates" (tenant_id, id);

DROP INDEX idx_review_rates_tenant_id;

CREATE INDEX idx_room_type_publications_status
  ON "room_type_publications" (tenant_id, status);

DROP INDEX idx_room_type_publication_status;

DROP INDEX idx_review_room_types_tenant_id;

DROP INDEX idx_room_type_reviews;

-- Backfill only newly introduced columns from the dated source export.
-- Source: Webflow CMS snapshot 2026-11-15; existing IDs and records are unchanged.
UPDATE locations SET full_name='Urban Cowboy Hotel Denver', short_name='Denver', address_line_1=NULL, address_line_2=NULL, city=NULL, state=NULL, postal_code=NULL, primary_phone=NULL, front_desk_operations_emails=NULL, reservations_email=NULL, sales_email=NULL, general_email=NULL, website='https://www.urbancowboy.com/denver', instagram='urbancowboydenver', facebook=NULL, tripadvisor_url=NULL, short_description='The Denver Cowboy is set in the George Schleier Mansion, an 1880s Capitol Hill landmark full of original woodwork, hand-carved details, gargoyles, and a grand cupola. ', long_description='The Denver Cowboy is set in the George Schleier Mansion, an 1880s Capitol Hill landmark full of original woodwork, hand-carved details, gargoyles, and a grand cupola. Stay in a custom-designed suite and wander out back to the Public House for cocktails and wood-fired pizza. The Cowboy has always been about freedom; it’s a special place for travelers, dreamers, and romantics. You’ll always find a welcome mat at our door. ', location_details=NULL, google_maps_url=NULL, instagram_handle=NULL, privacy_policy=NULL, terms_conditions=NULL, accessibility=NULL, youtube=NULL WHERE tenant_id='urban-cowboy' AND id='6abd3af61c527fc4985231ee';
UPDATE locations SET full_name='Urban Cowboy Hotel Nashville East', short_name='Urban Cowboy Nashville', address_line_1=NULL, address_line_2=NULL, city='Nashville', state='TN', postal_code=NULL, primary_phone=NULL, front_desk_operations_emails=NULL, reservations_email=NULL, sales_email=NULL, general_email=NULL, website='https://www.urbancowboy.com/east-nashville', instagram=NULL, facebook=NULL, tripadvisor_url=NULL, short_description=NULL, long_description='The Nashville Cowboy is set in an 1800s Queen Anne Victorian mansion, tucked in the heart of historic East Nashville. Stay in a custom-designed suite, catch live music in the Parlor Wine bar, and enjoy award-winning cocktails and Michelin star pizza at Urban Cowboy Public House. The spirit of The Cowboy has always been about freedom. We''re an oasis for travelers, dreamers, and romantics. You’ll always find a welcome mat at our door.', location_details=NULL, google_maps_url=NULL, instagram_handle=NULL, privacy_policy=NULL, terms_conditions=NULL, accessibility=NULL, youtube=NULL WHERE tenant_id='urban-cowboy' AND id='6abd3a7647e33acec861e9c2';
UPDATE locations SET full_name='Cowboy Bar Nashville Downtown', short_name='Cowboy Bar', address_line_1=NULL, address_line_2=NULL, city='Nashville Downtown', state=NULL, postal_code=NULL, primary_phone=NULL, front_desk_operations_emails=NULL, reservations_email=NULL, sales_email=NULL, general_email=NULL, website=NULL, instagram=NULL, facebook=NULL, tripadvisor_url=NULL, short_description='So you’ve already hit Broadway, what’s next? Come experience downtown Nashville’s only Cowboy Bar.', long_description='So you’ve already hit Broadway, what’s next? Come experience downtown Nashville’s only Cowboy Bar. Kick back in our ground-floor saloon with a drink and a slice of Frankies pizza, then head upstairs to our award-winning cocktail bar with the best view in Nashville. ', location_details=NULL, google_maps_url=NULL, instagram_handle=NULL, privacy_policy=NULL, terms_conditions=NULL, accessibility=NULL, youtube=NULL WHERE tenant_id='urban-cowboy' AND id='6abd3a169dd47278e0f1c7de';
UPDATE locations SET full_name='Urban Cowboy Lodge & Resort', short_name='Catskills', address_line_1='37 Alpine Road', address_line_2=NULL, city='Big Indian', state='NY', postal_code='12410', primary_phone='(845) 254-5016', front_desk_operations_emails=NULL, reservations_email=NULL, sales_email=NULL, general_email='catskills@urbancowboy.com', website='https://www.urbancowboy.com/catskills', instagram='https://www.instagram.com/urbancowboylodge', facebook=NULL, tripadvisor_url='https://www.tripadvisor.com/Hotel_Review-g47318-d666026-Reviews-Urban_Cowboy_Lodge-Big_Indian_Catskill_Region_New_York.html', short_description='Built in 1898, Urban Cowboy Lodge & Resort sits deep in a Catskills valley, with the Esopus Creek running right through it. ', long_description='Built in 1898, Urban Cowboy Lodge & Resort sits deep in a Catskills valley, with the Esopus Creek running right through it. Just two and a half hours from New York City, it feels a world away. Cowboy has always been about freedom: a place for travelers, dreamers, romantics, and anyone looking to disappear for a while. Come for the mountains, the water, the quiet, or the company. However you find your way here, there’s always a welcome mat at the door.', location_details='The Catskills are made for disappearing for a while: winding mountain roads, wooded trails, swimming holes, small towns, good food, and plenty of open space. Close enough for a weekend, far enough to feel gone.', google_maps_url='https://share.google/FWFnGhpkFNIxlQ7Vw', instagram_handle='urbancowboylodge', privacy_policy=NULL, terms_conditions=NULL, accessibility=NULL, youtube=NULL WHERE tenant_id='urban-cowboy' AND id='6abc9142d98b325b2821ca23';
UPDATE amenities_features SET full_name='Alpine Bathing Suite Den', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ad6d75d5e807d490aea8749';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6b3390141c26168dfc836';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad6a828965ee41a33acf7dd';
UPDATE amenities_features SET full_name='Sitting Area', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ad6a7e955709e03156b0f27';
UPDATE amenities_features SET full_name='Sitting Area', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ad6a780383dbad6847f4caf';
UPDATE amenities_features SET full_name='Sitting Area', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ad6a743150bc7febd6e3d57';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6a6d66180ad5a94cb441c';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6a6b8f40a9b9b834a5af8';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6a69c1a8b24fed14a419c';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6a67754c863455a89d679';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6a64fa5e0c6736914d97a';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6ad6a62dbd014fde39414513';
UPDATE amenities_features SET full_name='Dinning Table Seating', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ad67f144f2955a2561b0efd';
UPDATE amenities_features SET full_name='Letter Writing Desk', marketing_headline='Letter Writing Desk', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ad67d35bc83aca4323cda03';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad656569d1756c3fbef5564';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad6560fe6d8040dbdc93791';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad655dae6d8040dbdc926ec';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad655b440d41a07fde73bc3';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad6556fbd0a7441b42730ba';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6ad6550182f8316ecc078396';
UPDATE amenities_features SET full_name='Walden Bathing Suite Den', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312dc';
UPDATE amenities_features SET full_name='Walden Den Alcove', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312da';
UPDATE amenities_features SET full_name='Walden Private Balcony', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312d8';
UPDATE amenities_features SET full_name='Mountain Views', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312d6';
UPDATE amenities_features SET full_name='Slide Mountain Haus Living Room', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312d4';
UPDATE amenities_features SET full_name='Slide Mountain Downstairs Living Room', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312d2';
UPDATE amenities_features SET full_name='Sitting Area', marketing_headline='Sitting Area', marketing_subheadline='A little more room to sit somewhere that is not the bed.' WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312d0';
UPDATE amenities_features SET full_name='Separate Living Room', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312ce';
UPDATE amenities_features SET full_name='Private Wet Bar', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312cc';
UPDATE amenities_features SET full_name='Outdoor Patio or Balcony with Chairs', marketing_headline='Outdoor Patio or Balcony with Chairs', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312c8';
UPDATE amenities_features SET full_name='Outdoor Patio or Balcony with Chairs', marketing_headline='Outdoor Patio or Balcony with Chairs', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312c6';
UPDATE amenities_features SET full_name='Opa''s Full Kitchen', marketing_headline='Full Kitchen', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312c4';
UPDATE amenities_features SET full_name='Opa''s Cabin Living Room', marketing_headline='The Living Room', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312c2';
UPDATE amenities_features SET full_name='Marshall Speaker', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312c0';
UPDATE amenities_features SET full_name='Kitchen with Breakfast Bar', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312bc';
UPDATE amenities_features SET full_name='Chalet Living Room', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312b8';
UPDATE amenities_features SET full_name='Chalet Full Kitchen', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312b6';
UPDATE amenities_features SET full_name='Cabin Sitting Area', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312b4';
UPDATE amenities_features SET full_name='Cabin Bedroom', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312b2';
UPDATE amenities_features SET full_name='Single Bed', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312ae';
UPDATE amenities_features SET full_name='Single Bed with Headboard', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312ac';
UPDATE amenities_features SET full_name='Lodge Penthouse King Bed', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312aa';
UPDATE amenities_features SET full_name='Two Beds without Headboards', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312a8';
UPDATE amenities_features SET full_name='Two Beds with Headboards', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312a6';
UPDATE amenities_features SET full_name='Bathroom Amenities', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312a4';
UPDATE amenities_features SET full_name='Alpine Bear Pattern Bed', marketing_headline='Alpine King Bed', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b6312a0';
UPDATE amenities_features SET full_name='Built-In Alcove', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b63129e';
UPDATE amenities_features SET full_name='Architectural Diamond Window', marketing_headline='Architectural Diamond Window', marketing_subheadline='Penthouse view framed by the mountain light and sky.' WHERE tenant_id='urban-cowboy' AND id='6acfadbc62dec1d97b63129c';
UPDATE amenities_features SET full_name='Lodge Penthouse Living Room', marketing_headline='Lodge Penthouse Living Room', marketing_subheadline='Lodge Penthouse Living Room' WHERE tenant_id='urban-cowboy' AND id='6acfaa2ef94e6428a3ad2661';
UPDATE amenities_features SET full_name='Cabin King Bed + Bunk', marketing_headline='Cabin King Bed + Bunk', marketing_subheadline='Cabin King Bed + Bunk' WHERE tenant_id='urban-cowboy' AND id='6acfa9e57c6104a6aa94c51e';
UPDATE amenities_features SET full_name='Alpine King Bed', marketing_headline='Alpine King Bed', marketing_subheadline='Alpine King Bed' WHERE tenant_id='urban-cowboy' AND id='6acfa9a401e6d06e270bdcdf';
UPDATE amenities_features SET full_name='Double Beds', marketing_headline='Two Beds', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acfa9526e22d8f55d602032';
UPDATE amenities_features SET full_name='Family Friendly', marketing_headline='Family Friendly', marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6acb3c6dd423991cbf6a43ec';
UPDATE amenities_features SET full_name='Minibar', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6ac3e0882889661b038ec787';
UPDATE amenities_features SET full_name='Wifi Access', marketing_headline='Wifi Access', marketing_subheadline='Wifi Access' WHERE tenant_id='urban-cowboy' AND id='6abd4326ec76c56b4485eb30';
UPDATE amenities_features SET full_name='Walk-in Rain Shower', marketing_headline=NULL, marketing_subheadline=NULL WHERE tenant_id='urban-cowboy' AND id='6abd42e30b7e2cc95b520591';
UPDATE amenities_features SET full_name='Dogs Welcome', marketing_headline='Four-Legged Cowboys Welcome.', marketing_subheadline='Paws welcome across most room categories.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9ca5f47abed271d0f7';
UPDATE amenities_features SET full_name='Reserved for Guest 21+', marketing_headline='Quiet Adult Refuges.', marketing_subheadline='Walden House and Alpine House reserved strictly for 21+.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9c09f60a24832b181d';
UPDATE amenities_features SET full_name='Proximity to Belleayre & Hunter Skiing', marketing_headline='Minutes to Catskill Ski Peaks.', marketing_subheadline='Easy access to Belleayre, Hunter, and Plattekill mountains.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9ac276b0bf8312e42a';
UPDATE amenities_features SET full_name='Direct Hiking Trailhead Access', marketing_headline='Step Straight Onto the Trail.', marketing_subheadline='Private trailhead connecting to Slide Mountain wilderness.' WHERE tenant_id='urban-cowboy' AND id='6abc8c995b7d7b245be4b1f8';
UPDATE amenities_features SET full_name='Dry Stone Patio & Nightly Firepits', marketing_headline='Gazer Fires & S''mores Under the Stars.', marketing_subheadline='Bluestone patio with communal fire pits.' WHERE tenant_id='urban-cowboy' AND id='6abc8c99c8b60eb21542460b';
UPDATE amenities_features SET full_name='Ralph''s Bar & Vintage Bowling Alley', marketing_headline='Cocktails & 2-Lane Vintage Bowling.', marketing_subheadline='A 150-year-old tavern across the lane.' WHERE tenant_id='urban-cowboy' AND id='6abc8c98b9d3967b917e7967';
UPDATE amenities_features SET full_name='Creekside Swimming Hole & Bluestone Beach', marketing_headline='Wild Waters & Bluestone Shores.', marketing_subheadline='Private access to Esopus Creek swimming spots.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9822d8581ea1f1fadd';
UPDATE amenities_features SET full_name='40-Foot Suspended Forest Treenet', marketing_headline='Lounge Among the Tree Tops.', marketing_subheadline='A hand-woven canopy net suspended 40 feet in the air.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9738c0193aae53bbd3';
UPDATE amenities_features SET full_name='Estonian Wood-Burning Iglu Sauna', marketing_headline='Forest Sauna & Cold Plunge.', marketing_subheadline='Authentic wood-fired sauna nestled in the woods.' WHERE tenant_id='urban-cowboy' AND id='6abc8c96f2f76d4903c35a0a';
UPDATE amenities_features SET full_name='Hand-Printed Wallpaper by Printsburgh', marketing_headline='Artisan Block-Printed Walls.', marketing_subheadline='Custom wallpaper designed specifically for Urban Cowboy.' WHERE tenant_id='urban-cowboy' AND id='6abc8c95a900d21d00ba9628';
UPDATE amenities_features SET full_name='Private Outdoor Deck & Porch', marketing_headline='Your Front-Row Seat to Nature.', marketing_subheadline='Furnished outdoor decks overlooking Esopus Creek and Panther Mountain.' WHERE tenant_id='urban-cowboy' AND id='6abc8c94b92ea32dd650409e';
UPDATE amenities_features SET full_name='Full Kitchen & Dining Area', marketing_headline='Cook & Gather at Home.', marketing_subheadline='Full-size appliances and dining space for group chalets.' WHERE tenant_id='urban-cowboy' AND id='6abc8c937ea0623643df2f2f';
UPDATE amenities_features SET full_name='River Stone Hearth Fireplace', marketing_headline='Historic Bluestone Grandeur.', marketing_subheadline='Massive river stone hearths in private chalets.' WHERE tenant_id='urban-cowboy' AND id='6abc8c93eb90b8f4d6d90a14';
UPDATE amenities_features SET full_name='Enameled Gas Fireplace', marketing_headline='Instant Mountain Hearth.', marketing_subheadline='Fireside comfort at the flick of a switch.' WHERE tenant_id='urban-cowboy' AND id='6abc8c92eb90b8f4d6d909f6';
UPDATE amenities_features SET full_name='Cast Iron Wood Stove', marketing_headline='Crackling Fireplace Warmth.', marketing_subheadline='Classic potbelly stove in your bedroom.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9236cbcba74b8e290c';
UPDATE amenities_features SET full_name='Radiant Heated Bathroom Floors', marketing_headline='Warmth From Below.', marketing_subheadline='Step out of the tub onto heated stone and tile.' WHERE tenant_id='urban-cowboy' AND id='6abc8c915b7d7b245be4b109';
UPDATE amenities_features SET full_name='Copper Clawfoot Soaking Tub', marketing_headline='Hand-Hammered Indulgence.', marketing_subheadline='Framed directly by picture windows overlooking Panther Mountain.' WHERE tenant_id='urban-cowboy' AND id='6abc8c9161f3d6555e08dce3';
UPDATE amenities_features SET full_name='Outdoor Cedar Soaking Tub', marketing_headline='Soak Under the Forest Canopy.', marketing_subheadline='A private outdoor sanctuary on your own deck.' WHERE tenant_id='urban-cowboy' AND id='6abc8c906f99dc64d9a68e84';
UPDATE amenities_features SET full_name='Pendleton Robes', marketing_headline='Pendleton Robes', marketing_subheadline='Stay In The Robe.' WHERE tenant_id='urban-cowboy' AND id='6abc87c8d5dccb4f1a842fc5';
UPDATE amenities_features SET full_name='Pendleton Blankets', marketing_headline='The Kind You Pull Up To Your Chin.', marketing_subheadline='A little extra warmth, and a lot of character.' WHERE tenant_id='urban-cowboy' AND id='6abc8795d98b325b281ee39c';
UPDATE events SET slug='ranch-54---new-years-eve', short_description='Cowboy goes full surreal for New Year’s Eve.', long_description='Cowboy goes full surreal for New Year’s Eve. Dress strange, dance late, and step into a night of disco, drinks, costumes, and beautiful nonsense inspired by Studio 54 and dreams gone slightly sideways.', read_more_url=NULL, adults_only_21=1 WHERE tenant_id='urban-cowboy' AND id='6abe646235f0a4e4952b2971';
UPDATE events SET slug='fresh-classics', short_description='Old cars, live music, and a proper afternoon hang at Ralph’s.', long_description='Old cars, live music, and a proper afternoon hang at Ralph’s. Pull up with something worth looking at, grab a drink, and stay for acoustic sets as the sun starts to drop.', read_more_url=NULL, adults_only_21=0 WHERE tenant_id='urban-cowboy' AND id='6abe63c112dd81af179bee8e';
UPDATE events SET slug='all-vinyl-all-night', short_description='No playlists. No skips. Just records.', long_description='No playlists. No skips. Just records. Join us at Urban Cowboy Lodge for an all-vinyl night of deep cuts, familiar favorites, and whatever the needle finds next.', read_more_url=NULL, adults_only_21=0 WHERE tenant_id='urban-cowboy' AND id='6abe636f7cce3058cc2b10c4';
UPDATE events SET slug='fondue-at-ralphs', short_description='Après-ski energy without the lift ticket.', long_description='Après-ski energy without the lift ticket. Settle into Ralph’s for bubbling fondue, drinks, and a slow afternoon built for dipping, sharing, and staying longer than ', read_more_url=NULL, adults_only_21=0 WHERE tenant_id='urban-cowboy' AND id='6abe630cb8d821676cbd1b55';
UPDATE events SET slug='line-dancing', short_description='Learn the steps, find the rhythm, and stay for another round. ', long_description='Learn the steps, find the rhythm, and stay for another round. Join us Thursdays at Ralph’s for line dancing, whether you know your way around the floor or are starting from square one.', read_more_url=NULL, adults_only_21=0 WHERE tenant_id='urban-cowboy' AND id='6abe622badfbe31876583843';
UPDATE events SET slug='karoke', short_description='Take the mic at Parlor Bar for Tuesday-night karaoke and cold drinks,', long_description='Take the mic at Parlor Bar for Tuesday-night karaoke, cold drinks, and questionable song choices made with complete confidence. Sing one, sing five, or just cheer from the bar.', read_more_url=NULL, adults_only_21=0 WHERE tenant_id='urban-cowboy' AND id='6abe61d712dd81af179a5a5f';
UPDATE events SET slug='bowling-at-ralphs', short_description='Two lanes, a full bar, and plenty of reasons not to call it an early night.', long_description='Two lanes, a full bar, and plenty of reasons not to call it an early night. Ralph’s is open nightly for bowling, drinks, music, and whatever the evening turns into.', read_more_url=NULL, adults_only_21=0 WHERE tenant_id='urban-cowboy' AND id='6abe612efe455d71023a33fe';
UPDATE events SET slug='bingo', short_description='Tuesday nights at Parlor Bar,', long_description='Tuesday nights at Parlor Bar, where a little luck could pay off. Grab a drink, claim a card, and play for cash prizes and bragging rights.', read_more_url=NULL, adults_only_21=1 WHERE tenant_id='urban-cowboy' AND id='6abe5ae09f4b5dbb49c5cb39';
UPDATE rates SET slug='fall-for-the-mountains' WHERE tenant_id='urban-cowboy' AND id='6ac3eb48c98499c5e7c9570a';
UPDATE rates SET slug='mornings-in-the-mountains' WHERE tenant_id='urban-cowboy' AND id='6ac1d01b2807389b900a621c';
UPDATE rates SET slug='catskills-escape' WHERE tenant_id='urban-cowboy' AND id='6ac1cfde96879b353ac42046';
UPDATE rates SET slug='welcome-to-the-outfit' WHERE tenant_id='urban-cowboy' AND id='6ac1cf91f851c777cc3c9b68';
UPDATE rates SET slug='stay-a-while-unlinch' WHERE tenant_id='urban-cowboy' AND id='6ac1c54fda4745a95bf94b1a';
UPDATE rates SET slug='plan-ahead-and-save' WHERE tenant_id='urban-cowboy' AND id='6ac1c5171029948848eb8c38';
UPDATE rates SET slug='sunup-before-the-trail' WHERE tenant_id='urban-cowboy' AND id='6ac1c4ef140b412901967cd8';
UPDATE rates SET slug='ride-easy' WHERE tenant_id='urban-cowboy' AND id='6ac1c479ba0bd3fffaec54df';
