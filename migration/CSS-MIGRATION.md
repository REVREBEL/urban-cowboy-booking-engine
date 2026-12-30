# Component and CSS Migration

Temporary reconstruction reference. Use only during assigned reconstruction work. Archive outside the active documentation tree after final acceptance. Permanent standards are in NEW/booking-app/docs/AGENT-COMPONENT-AUTHORING.md and STYLING-STANDARDS.md.

## Component migration

Identify actual component responsibility and usage, trace confirmed dependencies, check for equivalent implementations in NEW, and copy only required code from OLD. Classify by the approved component architecture, consolidate duplicates without losing functionality, correct aliases and barrels, preserve tokens and accessibility, validate within the owning page, record source/destination mappings, and obtain approval. Do not automatically delete code or remove exports.

## CSS ownership mapping

The supplied consolidated components.css is a migration reference, not a runtime stylesheet. Proposed component names below must be reconciled with actual source ownership.

| Source selectors | Proposed owner |
|---|---|
| .photo-journey | Canonical theme reconciliation |
| .j-photo-filter-* | PhotoFilters |
| .j-price-sort-* | PriceSortToggle |
| .j-room-stage, .j-room-spreads | PhotoRoomStage |
| .j-room-tour | PhotoRoomTour |
| .j-photo-viewport, .j-photo-track, .j-photo-slide, .j-photo-image, .j-photo-neighbor, .j-photo-peek | PhotoGallery |
| .j-photo-prev, .j-photo-next, .j-photo-pagination | PhotoGallery |
| .j-fx-*, .fx-backlight, .fx-grain | PhotoGallery |
| .j-hotspot*, .j-pin-* | PhotoHotspots |
| .j-tour-details, .j-tour-amenities, .j-amenity-list, .j-feature-cycle | PhotoRoomDetails |
| .j-highlight-* | PhotoMobileHighlights |
| .j-tour-footer, .j-tour-actions, .j-roomnav-* | PhotoRoomFooter |
| .j-journey-header, .j-journey-back* | PhotoJourneyHeader |
| .j-tour-control, .j-tour-arrow, .j-tour-chevron | Owning navigation controls |
| .j-cms-icon | Owning amenity icon component |
| .no-scrollbar | Approved shared utility |
| .manage-editorial, .manage-* | Owning Manage Reservation components |

## Procedure

1. Trace actual selectors, markup, state references, media queries, keyframes, variables and cascade dependencies.
2. Classify declarations as standard styling or specialized rendering. Use approved primitives, variants and utilities for standard styling.
3. Embed required specialized CSS directly in owning TSX files; rename selectors, animations and local variables consistently with markup and state references.
4. Preserve cascade behavior and coordinated interactions. Use explicit parent state/props rather than unrelated component overrides. Obtain approval for document scroll-snap ownership.
5. Reconcile hardcoded colors and standard design values against canonical tokens; resolve duplicate palette declarations, repeated header styles and primitive overrides. Review each !important individually. Preserve intentional geometry, effects and motion.
6. Retain compatibility selectors until usage is established; remove only after confirmed reconciliation. Do not import the consolidated stylesheet into NEW.
7. Validate desktop/mobile behavior, breakpoints (640, 1024, 1440 and 1600px boundaries), interaction states, focus, reduced motion and visual parity. Run the drift detector and obtain approval.

## Photo Engine acceptance

Preserve uncropped active photography, dynamic aspect ratios, adjacent editorial previews, full-screen room stages, independent horizontal carousel and vertical room scrolling, filter strip paging, navigation controls, hotspot coordinates and detail placement, desktop and mobile amenity interactions, mobile highlight cards and sheets, header/footer gradients, ambient backlight, film grain, vignette, and coordinated entrance/exit animations.

Verify Manage Reservation editorial styling and shared reservation behavior. Confirm canonical theme mappings preserve intentional photo palette isolation without redefining tokens inside components.

Record each selector family's destination, token substitutions, retained specialized behavior, approved exceptions and visual verification. Archive this reference after reconstruction acceptance; do not link it from permanent development standards.
