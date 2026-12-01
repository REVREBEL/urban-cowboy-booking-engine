-- d1-migration: apply-once
-- Enforce the Boolean domain without rebuilding referenced tables.
-- Imported nullable flags retain NULL (unknown); required flags remain NOT NULL.
INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS(SELECT 1 FROM events WHERE display_flag NOT IN (0,1));
INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS(SELECT 1 FROM media_placement_flags WHERE excluded NOT IN (0,1));
INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS(SELECT 1 FROM rates WHERE member_only NOT IN (0,1));
INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS(SELECT 1 FROM room_type_amenities WHERE excluded NOT IN (0,1));
INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS(SELECT 1 FROM room_types WHERE is_suite NOT IN (0,1) OR is_room NOT IN (0,1) OR component_room NOT IN (0,1) OR active NOT IN (0,1));
DELETE FROM amenity_registry_assertions;

CREATE TRIGGER bool_events_insert BEFORE INSERT ON events
WHEN NEW.display_flag NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_events_update BEFORE UPDATE OF display_flag ON events
WHEN NEW.display_flag NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_media_placement_flags_insert BEFORE INSERT ON media_placement_flags
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_media_placement_flags_update BEFORE UPDATE OF excluded ON media_placement_flags
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_rates_insert BEFORE INSERT ON rates
WHEN NEW.member_only NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_rates_update BEFORE UPDATE OF member_only ON rates
WHEN NEW.member_only NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_type_amenities_insert BEFORE INSERT ON room_type_amenities
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_type_amenities_update BEFORE UPDATE OF excluded ON room_type_amenities
WHEN NEW.excluded NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_types_insert BEFORE INSERT ON room_types
WHEN NEW.is_suite NOT IN (0,1) OR NEW.is_room NOT IN (0,1) OR NEW.component_room NOT IN (0,1) OR NEW.active NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;

CREATE TRIGGER bool_room_types_update BEFORE UPDATE OF is_suite,is_room,component_room,active ON room_types
WHEN NEW.is_suite NOT IN (0,1) OR NEW.is_room NOT IN (0,1) OR NEW.component_room NOT IN (0,1) OR NEW.active NOT IN (0,1)
BEGIN SELECT RAISE(ABORT,'invalid_boolean_value'); END;
