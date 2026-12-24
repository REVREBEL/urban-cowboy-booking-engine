-- d1-migration: apply-once
-- d1-migration: transaction-required
-- A content slot selects placement inside a reusable component; value_type selects its editor.
-- A NULL slot indicates that no component binding has been configured yet.
ALTER TABLE sys_app_copy ADD COLUMN content_slot TEXT
  CHECK(content_slot IS NULL OR (length(trim(content_slot)) > 0 AND content_slot = trim(content_slot)));

-- Preserve existing copy keys, values, group assignments and tenant/property overrides.
-- The original feature cards have headline, paragraph/body and icon slots.
UPDATE sys_app_copy
SET content_slot = CASE
  WHEN copy_key LIKE 'feature_section.headline_%' THEN 'headline'
  WHEN copy_key LIKE 'feature_section.paragraph_%' THEN 'body'
  WHEN copy_key LIKE 'feature_section.icon_%' THEN 'icon'
  ELSE NULL
END
WHERE group_id = 'feature-section';

-- Policy fields already distinguish their rendering positions within the policy UI.
UPDATE sys_app_copy
SET content_slot = CASE
  WHEN copy_key LIKE '%_subtitle' THEN 'subheadline'
  ELSE 'headline'
END
WHERE group_id = 'policy-language';
