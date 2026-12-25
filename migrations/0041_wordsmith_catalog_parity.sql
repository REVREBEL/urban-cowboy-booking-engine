-- d1-migration: apply-once
-- d1-migration: transaction-required
-- COW-218 Canonicalize Wordsmith catalog metadata.
--
-- A pre-merge migration run on production wrote provisional slot names
-- ("paragraph" instead of "body"), a legacy 75-character Policy Language
-- limit and older tooltip descriptions. Normalize those values without
-- touching copy keys, overrides, editorial links or table rows.
-- The paired schema column-name repair (subgroup_name -> group_name) is
-- applied to the drifted production database through the parity repair in
-- scripts/verify-wordsmith-catalog-parity.mjs; fresh/local databases already
-- created by 0021/0039/0040 use the canonical column name.
UPDATE sys_app_copy
SET description = CASE copy_key
  WHEN 'policy_language.refundable_language' THEN 'Sets the main guest-facing heading shown on the policy/payment timeline for refundable bookings (e.g., "Full refund").'
  WHEN 'policy_language.refundable_language_subtitle' THEN 'Sets the supporting subtitle beneath the refundable policy heading on the payment timeline (e.g., "Cancel and get your deposit back").'
  WHEN 'policy_language.partially_refundable_language' THEN 'Sets the main guest-facing heading shown on the policy/payment timeline for partially refundable bookings (e.g., "Deposit kept").'
  WHEN 'policy_language.partially_refundable_language_subtitle' THEN 'Sets the supporting subtitle shown beneath the partially refundable policy heading on the payment timeline (e.g., "Cancellation fee applies").'
  WHEN 'policy_language.non_refundable_language' THEN 'Sets the main guest-facing heading shown on the policy/payment timeline for non-refundable bookings (e.g., "Nothing back").'
  WHEN 'policy_language.non_refundable_language_subtitle' THEN 'Sets the supporting subtitle shown beneath the non-refundable policy heading on the payment timeline (e.g., "Stay is fully paid and locked").'
  WHEN 'policy_language.at_time_of_booking' THEN 'Sets the guest-facing label for the initial payment step at checkout in the policy/payment timeline (e.g., "Due today").'
  WHEN 'policy_language.at_time_of_booking_subtitle' THEN 'Sets the supporting subtitle beneath the "At Time of Booking" label explaining when the initial charge occurs (e.g., "Amount charged once confirmed").'
  WHEN 'policy_language.next_due_date' THEN 'Sets the guest-facing label for the upcoming balance payment milestone on the policy/payment timeline (e.g., "Final payment").'
  WHEN 'policy_language.next_due_date_subtitle' THEN 'Sets the supporting subtitle beneath the "Next Due Date" label describing the remaining balance (e.g., "Remaining amount due").'
  WHEN 'feature_section.headline_1' THEN 'Sets the headline displayed on the first feature card in the date selection step (e.g., "Disappear for a While").'
  WHEN 'feature_section.paragraph_1' THEN 'Sets the descriptive body copy displayed below the headline on the first date selection feature card.'
  WHEN 'feature_section.icon_1' THEN 'Selects or defines the icon displayed on the first feature card in the date selection step.'
  WHEN 'feature_section.headline_2' THEN 'Sets the headline displayed on the second feature card in the date selection step (e.g., "Soak It All In").'
  WHEN 'feature_section.paragraph_2' THEN 'Sets the descriptive body copy displayed below the headline on the second date selection feature card.'
  WHEN 'feature_section.icon_2' THEN 'Selects or defines the icon displayed on the second feature card in the date selection step.'
  WHEN 'feature_section.headline_3' THEN 'Sets the headline displayed on the third feature card in the date selection step (e.g., "Better Together").'
  WHEN 'feature_section.paragraph_3' THEN 'Sets the descriptive body copy displayed below the headline on the third date selection feature card.'
  WHEN 'feature_section.icon_3' THEN 'Selects or defines the icon displayed on the third feature card in the date selection step.'
  ELSE description
END
WHERE copy_key IN (
  'policy_language.refundable_language', 'policy_language.refundable_language_subtitle',
  'policy_language.partially_refundable_language', 'policy_language.partially_refundable_language_subtitle',
  'policy_language.non_refundable_language', 'policy_language.non_refundable_language_subtitle',
  'policy_language.at_time_of_booking', 'policy_language.at_time_of_booking_subtitle',
  'policy_language.next_due_date', 'policy_language.next_due_date_subtitle',
  'feature_section.headline_1', 'feature_section.paragraph_1', 'feature_section.icon_1',
  'feature_section.headline_2', 'feature_section.paragraph_2', 'feature_section.icon_2',
  'feature_section.headline_3', 'feature_section.paragraph_3', 'feature_section.icon_3'
);

-- Canonical content slots (body, not the provisional "paragraph").
UPDATE sys_app_copy
SET content_slot = CASE
  WHEN copy_key LIKE 'feature_section.headline_%' THEN 'headline'
  WHEN copy_key LIKE 'feature_section.paragraph_%' THEN 'body'
  WHEN copy_key LIKE 'feature_section.icon_%' THEN 'icon'
  ELSE content_slot
END
WHERE group_id = 'feature-section';

UPDATE sys_app_copy
SET content_slot = CASE
  WHEN copy_key LIKE '%_subtitle' THEN 'subheadline'
  ELSE 'headline'
END
WHERE group_id = 'policy-language';

-- Restore the database-driven Policy Language limit set by migration 0039.
UPDATE sys_app_copy
SET max_characters = 100
WHERE group_id = 'policy-language' AND value_type = 'text';

UPDATE sys_app_copy
SET max_characters = NULL
WHERE group_id = 'feature-section' AND value_type = 'icon';
