-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-154 Room matching configuration.
-- Reference lookups for matching signals and their amenity-backed sources.
-- Eligibility (dog/age policy) stays on room_match_profiles; the scoring tables
-- carry only party and interest preferences. The M4 catalog later renames these
-- lookups to ref_match_features/ref_match_interests.
--
-- The feature vocabulary stays fixed to the ten signals the guest matcher can
-- evaluate. The lookup owns each signal's name and evaluation mode; adding a
-- feature is an application change, so the key CHECK is kept in the database.

CREATE TABLE match_feature_definitions (
 tenant_id TEXT NOT NULL,
 feature_key TEXT NOT NULL CHECK(feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom')),
 name TEXT NOT NULL,
 evaluation_mode TEXT NOT NULL CHECK(evaluation_mode IN ('amenity','curated','derived')),
 PRIMARY KEY(tenant_id,feature_key),
 FOREIGN KEY(tenant_id) REFERENCES tenants(id)
);

CREATE TABLE match_feature_amenities (
 tenant_id TEXT NOT NULL,
 feature_key TEXT NOT NULL,
 amenity_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_key,amenity_id),
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,amenity_id) REFERENCES amenities_features(tenant_id,id) ON DELETE CASCADE
);

CREATE INDEX idx_match_feature_amenities_amenity ON match_feature_amenities(tenant_id,amenity_id);

-- Only amenity-backed signals own amenity sources. The composite FK alone would
-- also allow a mapping on a curated or derived feature.
CREATE TRIGGER match_feature_amenities_require_amenity_insert BEFORE INSERT ON match_feature_amenities
WHEN (SELECT evaluation_mode FROM match_feature_definitions WHERE tenant_id=NEW.tenant_id AND feature_key=NEW.feature_key)<>'amenity'
BEGIN SELECT RAISE(ABORT,'match_feature_not_amenity'); END;
CREATE TRIGGER match_feature_amenities_require_amenity_update BEFORE UPDATE ON match_feature_amenities
WHEN (SELECT evaluation_mode FROM match_feature_definitions WHERE tenant_id=NEW.tenant_id AND feature_key=NEW.feature_key)<>'amenity'
BEGIN SELECT RAISE(ABORT,'match_feature_not_amenity'); END;
CREATE TRIGGER match_feature_definitions_keep_amenity_mode BEFORE UPDATE OF evaluation_mode ON match_feature_definitions
WHEN NEW.evaluation_mode<>'amenity' AND EXISTS(SELECT 1 FROM match_feature_amenities WHERE tenant_id=OLD.tenant_id AND feature_key=OLD.feature_key)
BEGIN SELECT RAISE(ABORT,'match_feature_has_amenity_mappings'); END;

-- Existing feature rows must keep a valid definition before the FK replaces the
-- closed CHECK list. Names match the canonical seed below; other tenants keep
-- only the keys they already use.
INSERT OR IGNORE INTO match_feature_definitions(tenant_id,feature_key,name,evaluation_mode)
SELECT DISTINCT tenant_id,feature_key,
 CASE feature_key
  WHEN 'indoorTub' THEN 'Indoor soaking tub'
  WHEN 'outdoorSoak' THEN 'Outdoor soaking tub'
  WHEN 'privateDeck' THEN 'Private deck or balcony'
  WHEN 'scenicView' THEN 'Scenic mountain view'
  WHEN 'ownPlace' THEN 'Independent own place'
  WHEN 'simpleCozy' THEN 'Simple cozy room'
  WHEN 'heatedFloors' THEN 'Heated floors'
  WHEN 'fireplace' THEN 'Fireplace or wood stove'
  WHEN 'fullKitchen' THEN 'Full kitchen'
  WHEN 'separateLivingRoom' THEN 'Separate living room'
  ELSE feature_key END,
 CASE feature_key WHEN 'ownPlace' THEN 'curated' WHEN 'simpleCozy' THEN 'curated' ELSE 'amenity' END
FROM room_match_features
WHERE feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom');

-- Canonical Catskills vocabulary. The keys match room_match_features and
-- src/data/roomMatchFeatures.ts.
INSERT OR IGNORE INTO match_feature_definitions(tenant_id,feature_key,name,evaluation_mode)
SELECT 'urban-cowboy','indoorTub','Indoor soaking tub','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','outdoorSoak','Outdoor soaking tub','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','privateDeck','Private deck or balcony','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','scenicView','Scenic mountain view','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','ownPlace','Independent own place','curated'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','simpleCozy','Simple cozy room','curated'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','heatedFloors','Heated floors','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','fireplace','Fireplace or wood stove','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','fullKitchen','Full kitchen','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy')
UNION ALL SELECT 'urban-cowboy','separateLivingRoom','Separate living room','amenity'
WHERE EXISTS(SELECT 1 FROM tenants WHERE id='urban-cowboy');

-- Amenity-backed signals resolve through the canonical amenity registry.
-- Rows insert only when the registry already contains the source amenity and
-- that tenant has the matching definition; the configuration audit flags
-- amenity-mode features without a mapping.
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'indoorTub',a.id FROM amenities_features a
WHERE (a.id='6abc8c9161f3d6555e08dce3' OR lower(trim(a.name))='copper clawfoot soaking tub')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='indoorTub');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'outdoorSoak',a.id FROM amenities_features a
WHERE (a.id='6abc8c906f99dc64d9a68e84' OR lower(trim(a.name))='outdoor cedar soaking tub')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='outdoorSoak');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'privateDeck',a.id FROM amenities_features a
WHERE (a.id='6abc8c94b92ea32dd650409e' OR lower(trim(a.name))='private outdoor deck & porch')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='privateDeck');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'privateDeck',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312d8' OR lower(trim(a.name))='walden private balcony')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='privateDeck');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'scenicView',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312d6' OR lower(trim(a.name))='mountain views')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='scenicView');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'heatedFloors',a.id FROM amenities_features a
WHERE (a.id='6abc8c915b7d7b245be4b109' OR lower(trim(a.name))='radiant heated bathroom floors')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='heatedFloors');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fireplace',a.id FROM amenities_features a
WHERE (a.id='6abc8c92eb90b8f4d6d909f6' OR lower(trim(a.name))='enameled gas fireplace')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='fireplace');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fireplace',a.id FROM amenities_features a
WHERE (a.id='6abc8c93eb90b8f4d6d90a14' OR lower(trim(a.name))='river stone hearth fireplace')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='fireplace');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fireplace',a.id FROM amenities_features a
WHERE (a.id='6abc8c9236cbcba74b8e290c' OR lower(trim(a.name))='cast iron wood stove')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='fireplace');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fullKitchen',a.id FROM amenities_features a
WHERE (a.id='6abc8c937ea0623643df2f2f' OR lower(trim(a.name))='full kitchen & dining area')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='fullKitchen');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fullKitchen',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312b6' OR lower(trim(a.name))='chalet full kitchen')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='fullKitchen');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'fullKitchen',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312bc' OR lower(trim(a.name))='chalet kitchen with breakfast bar')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='fullKitchen');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312ce' OR lower(trim(a.name))='separate living room')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='separateLivingRoom');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312b8' OR lower(trim(a.name))='chalet living room')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='separateLivingRoom');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE (a.id='6acfaa2ef94e6428a3ad2661' OR lower(trim(a.name))='lodge penthouse living room')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='separateLivingRoom');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312d2' OR lower(trim(a.name))='slide mountain downstairs living room')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='separateLivingRoom');
INSERT OR IGNORE INTO match_feature_amenities(tenant_id,feature_key,amenity_id)
SELECT a.tenant_id,'separateLivingRoom',a.id FROM amenities_features a
WHERE (a.id='6acfadbc62dec1d97b6312d4' OR lower(trim(a.name))='slide mountain haus upstairs living room')
 AND EXISTS(SELECT 1 FROM match_feature_definitions d WHERE d.tenant_id=a.tenant_id AND d.feature_key='separateLivingRoom');

-- The lookup names each signal, but the key vocabulary stays limited to what the
-- application matcher can evaluate.
CREATE TABLE room_match_features_next (
 tenant_id TEXT NOT NULL,
 room_type_id TEXT NOT NULL,
 feature_key TEXT NOT NULL CHECK(feature_key IN ('indoorTub','outdoorSoak','privateDeck','scenicView','ownPlace','simpleCozy','heatedFloors','fireplace','fullKitchen','separateLivingRoom')),
 verified INTEGER NOT NULL CHECK(verified IN (0,1)),
 PRIMARY KEY(tenant_id,room_type_id,feature_key),
 FOREIGN KEY(tenant_id,room_type_id) REFERENCES room_match_profiles(tenant_id,room_type_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,feature_key) REFERENCES match_feature_definitions(tenant_id,feature_key) ON DELETE RESTRICT
);
INSERT INTO room_match_features_next(tenant_id,room_type_id,feature_key,verified)
SELECT tenant_id,room_type_id,feature_key,verified FROM room_match_features;
DROP TABLE room_match_features;
ALTER TABLE room_match_features_next RENAME TO room_match_features;

CREATE INDEX idx_room_match_features_feature ON room_match_features(tenant_id,feature_key);
CREATE INDEX idx_room_match_interest_scores_interest_id ON room_match_interest_scores(tenant_id,interest_id);

-- Scoring rows belong only to configured interests. Feature- and group-driven
-- interests are computed from room_match_features or the Room Type Group.
CREATE TRIGGER room_match_interest_scores_configured_insert BEFORE INSERT ON room_match_interest_scores
WHEN (SELECT scoring_basis FROM match_interests WHERE tenant_id=NEW.tenant_id AND id=NEW.interest_id)<>'configured'
BEGIN SELECT RAISE(ABORT,'interest_not_configured'); END;
CREATE TRIGGER room_match_interest_scores_configured_update BEFORE UPDATE ON room_match_interest_scores
WHEN (SELECT scoring_basis FROM match_interests WHERE tenant_id=NEW.tenant_id AND id=NEW.interest_id)<>'configured'
BEGIN SELECT RAISE(ABORT,'interest_not_configured'); END;
CREATE TRIGGER match_interests_keep_configured_basis BEFORE UPDATE OF scoring_basis ON match_interests
WHEN NEW.scoring_basis<>'configured' AND EXISTS(SELECT 1 FROM room_match_interest_scores WHERE tenant_id=OLD.tenant_id AND interest_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'interest_has_scores'); END;
