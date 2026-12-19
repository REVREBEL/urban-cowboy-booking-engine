# Design QA

## Scope
Rooms, Locations, and Buildings admin flows aligned to the approved collection-to-record wireframe pattern.

## Rooms collection
- PASS: Breadcrumb, heading, and description lead the screen.
- PASS: Search, status, sort, card/list toggle, and add control appear before the collection.
- PASS: 22 room cards render with the room type name only.
- PASS: Removed redundant "Room type · Name unavailable" metadata.
- PASS: Removed publication state from collection cards.

## Room detail
- PASS: Detail header contains Rooms breadcrumb, room type name, and configuration description.
- PASS: Six tabs remain left-aligned and compact rather than stretching across the page.
- PASS: Room Details fields expose info-icon tooltips with descriptions.
- PASS: Property and Building use selection controls.
- PASS: Beds and Bedrooms use decrement/value/increment steppers.
- PASS: Suite, Room, and Component Room use switches.
- PASS: Mews Room Category provides search plus selection from the imported Mews reference catalog.
- PASS: Mews relink is source-validated and cannot accept arbitrary IDs.
- PASS: Property reassignment moves the room category and physical room units atomically with deferred foreign-key enforcement.
- PASS: Cross-property moves are authorization-checked.
- PASS: Rooms with immutable component relationships fail closed instead of partially moving.
- PASS: Save Details remains left-aligned.
- PASS: Stepper and tooltip controls expose valid accessible names.

## Amenities
- PASS: Assigned amenities render as cards.
- PASS: Assigned amenities can be sequenced with up/down controls.
- PASS: Available Amenities is a separate searchable card below the assigned set.
- PASS: Guest Visibility Rules appears alongside Available Amenities.
- PASS: Excluded amenities and visible counts reflect current room assignments.

## Locations collection
- PASS: Uses the global shell property scope only; redundant internal property selector removed.
- PASS: Search, Status, Cards/List, and Add location controls lead the collection.
- PASS: Collection opens a record only after a location is selected.
- PASS: No Location Policy Assignments console is appended to collection or detail.
- PASS: Detail retains breadcrumb, record title, configuration description, form, media context, and save/publish actions.
- PASS: Stale Site Settings copy was removed from feature-story guidance.

## Buildings collection
- PASS: Uses the global shell property scope only; redundant internal property selector removed.
- PASS: Search, Status, Cards/List, and Add building controls lead the collection.
- PASS: Collection opens a record only after a building is selected.
- PASS: Detail retains breadcrumb, record title, configuration description, form, media context, and save/publish actions.

## Automated validation
- PASS: `pnpm typecheck`
- PASS: `pnpm exec node --test tests/roomsEditorLifecycle.test.ts tests/cow150LocationsBuildings.test.ts`
- PASS: 84 tests passed, 0 failed.
- PASS: `git diff --check`
- PASS: Final Playwright checks confirmed:
  - 22 room cards with zero secondary metadata lines.
  - Beds/Bedrooms stepper accessible controls present.
  - Suite/Room/Component switches present.
  - Mews search present.
  - 20 room-detail info tooltip triggers present.
  - 14 assigned amenity reorder controls present.
  - Locations: search/status/card-list/add/open-detail flow present with no duplicate scope UI.
  - Buildings: search/status/card-list/add/open-detail flow present with no duplicate scope UI.
  - No Location Policy Assignments console remains.

## Final captures
- /tmp/final-rooms-list.png
- /tmp/final-room-detail.png
- /tmp/final-room-amenities.png
- /tmp/final-locations-collection.png
- /tmp/final-locations-detail.png
- /tmp/final-buildings-collection.png
- /tmp/final-buildings-detail.png

final result: passed

## Correction pass
Previous final result superseded: design fidelity failed; correction validation pending.
