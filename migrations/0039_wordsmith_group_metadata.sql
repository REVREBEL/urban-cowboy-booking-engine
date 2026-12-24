-- d1-migration: apply-once
-- d1-migration: transaction-required
-- Extend the system copy catalog without changing existing copy keys or overrides.
CREATE TABLE sys_app_copy_groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE CHECK(length(trim(name)) > 0),
  description TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order >= 0)
);

INSERT INTO sys_app_copy_groups (id, name, description, sort_order) VALUES
  ('feature-section', 'Feature Section', 'Customize the feature cards displayed on the booking engine home page.', 10),
  ('policy-language', 'Policy Language', 'Customize guest-facing labels for payment schedules, refunds and cancellation policies.', 20),
  ('general', 'General', 'General application copy.', 100);

-- Preserve any additional catalog groups instead of silently reclassifying them.
INSERT INTO sys_app_copy_groups (id, name, description, sort_order)
SELECT 'legacy:' || group_name, group_name, '', 100
FROM sys_app_copy
WHERE group_name NOT IN (SELECT name FROM sys_app_copy_groups)
GROUP BY group_name;

-- Keep group_name as a compatibility field until existing consumers are migrated.
ALTER TABLE sys_app_copy ADD COLUMN group_id TEXT REFERENCES sys_app_copy_groups(id);
ALTER TABLE sys_app_copy ADD COLUMN subgroup TEXT;
ALTER TABLE sys_app_copy ADD COLUMN subgroup_description TEXT;
ALTER TABLE sys_app_copy ADD COLUMN max_characters INTEGER
  CHECK(max_characters IS NULL OR (typeof(max_characters) = 'integer' AND max_characters > 0 AND value_type = 'text'));

UPDATE sys_app_copy SET group_id = (
  SELECT id FROM sys_app_copy_groups WHERE name = sys_app_copy.group_name
);

UPDATE sys_app_copy
SET subgroup = 'Feature ' || substr(copy_key, -1),
    subgroup_description = 'Customize the content displayed on feature card ' || substr(copy_key, -1) || '.',
    max_characters = CASE WHEN value_type = 'icon' THEN NULL ELSE max_characters END
WHERE copy_key IN (
  'feature_section.headline_1', 'feature_section.paragraph_1', 'feature_section.icon_1',
  'feature_section.headline_2', 'feature_section.paragraph_2', 'feature_section.icon_2',
  'feature_section.headline_3', 'feature_section.paragraph_3', 'feature_section.icon_3'
);

UPDATE sys_app_copy
SET subgroup = CASE
  WHEN copy_key LIKE 'policy_language.partially_refundable_language%' THEN 'Partially Refundable'
  WHEN copy_key LIKE 'policy_language.non_refundable_language%' THEN 'Non-Refundable'
  WHEN copy_key LIKE 'policy_language.refundable_language%' THEN 'Refundable'
  WHEN copy_key LIKE 'policy_language.at_time_of_booking%' THEN 'At Time of Booking'
  WHEN copy_key LIKE 'policy_language.next_due_date%' THEN 'Next Due Date'
  ELSE 'Policy Language' END,
  subgroup_description = CASE
  WHEN copy_key LIKE 'policy_language.partially_refundable_language%' THEN 'Labels for cancellation with a partial refund.'
  WHEN copy_key LIKE 'policy_language.non_refundable_language%' THEN 'Labels for non-refundable payments.'
  WHEN copy_key LIKE 'policy_language.refundable_language%' THEN 'Labels for fully refundable payments.'
  WHEN copy_key LIKE 'policy_language.at_time_of_booking%' THEN 'Labels for the initial payment at booking.'
  WHEN copy_key LIKE 'policy_language.next_due_date%' THEN 'Labels for the next scheduled payment.'
  ELSE 'Guest-facing policy labels.' END,
  max_characters = 100
WHERE group_id = 'policy-language' AND value_type = 'text';

CREATE INDEX idx_sys_app_copy_group_order
  ON sys_app_copy(group_id, sort_order, copy_key);

-- Expose metadata without changing the existing effective-copy inheritance views.
CREATE VIEW sys_app_copy_catalog AS
SELECT s.*, g.name AS group_display_name, g.description AS group_description,
       g.sort_order AS group_sort_order
FROM sys_app_copy s JOIN sys_app_copy_groups g ON g.id = s.group_id;
