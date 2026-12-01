# Webflow Photo Hotspots and Room Amenities

The Photo booking engine retains Webflow as a legacy fallback. After migration 0030, D1 `amenities_features`, `amenity_feature_locations`, `room_type_amenities` and `icons` own the migrated catalog, scopes, assignments and artwork. A room uses D1 guest amenities only after its own room-amenities document is published; until then the published Webflow list remains the fallback. Mews still controls availability, occupancy and rates.

**Current D1 authoring:** Create and edit features in the admin portal. Feature availability is global or restricted to selected locations; a scoped feature cannot be assigned to an ineligible room, and narrowing scope must not strand existing assignments. Upload SVGs into the tenant registry (strict validation, exact/normalized hash uniqueness, and duplicate review); use an existing icon where appropriate. The Worker serves validated SVGs as images via `/api/icons/<id>.svg` with a location query for scoped access. Legacy editable `image-path` values remain validated local asset paths. No SVG markup is injected into guest pages. Publish the room's amenity document to switch its guest data source. Admin changes are not synchronized back to Webflow.

The Webflow workflow below describes the historical fallback and import baseline, not a requirement to create Webflow records for D1-authored features. `seed.sql` is a historical bootstrap for the pre-0014 schema, not a current-schema import; the canonical field map targets `amenities_features`.

## Existing CMS relationships

- **Room Types** collection `6abc815b36cbcba74b8b01c4`: `mews-room-type-id` connects the collection item to its Mews Room Type. `features-amenities` is a multi-reference to Amenities.
- **Amenities** collection `6abc8175a7bbdc92fa9e6599`: `short-name`, `name`, `short-description`, `long-description`, `image-path`, `image-name` and `active` drive the on-image note, the Little Comforts list and icon artwork. Paths such as `assets/icons/icons-simple/marshall_speaker.svg` resolve to `/assets/icons/icons-simple/marshall_speaker.svg` under `public/`. Raw SVG content from `icon-svg` is never injected into the page.

## New Photo Hotspots collection

Collection ID: `6acfb8250c28159487fb2aaf`. Configure the environment variable `WEBFLOW_PHOTO_HOTSPOT_COLLECTION_ID` (already present in `wrangler.toml`).

Create **one CMS item per marker on a photo**, with:

| Field | Example | Description |
| --- | --- | --- |
| Name | Alpine tub, hero image | Editorial identifier for the CMS record |
| Amenity | Copper Clawfoot Soaking Tub | Reference to the existing Amenity item |
| Photo File ID | `6ac89730346974fa55ed2a44` | Stable Webflow image `fileId`, preferably copied from the Room Type gallery asset; not a room ID |
| Photo URL | `https://cdn.prod.website-files.com/.../photo.jpg` | Alternative when the image does not have a Webflow file ID |
| X Percent | `38` | Horizontal position, 0 = left and 100 = right |
| Y Percent | `58` | Vertical position, 0 = top and 100 = bottom |
| Display Order | `1` | 1-based order for numbered medallions and mobile cards |
| Active | enabled | Only active, published markers are displayed |

Use **Photo File ID or Photo URL**; if both exist, File ID wins. The coordinates are percentages of the displayed source photograph, not browser pixels. Because photos render with their own aspect ratio, the marker stays aligned as the screen resizes.

The marker is displayed **only if** the guest's room type references the same Amenity through `features-amenities`. Reusing a photo in another room therefore never grants that room an unrelated fixture.

## Content lifecycle and behavior

1. Edit the Amenity's short and long descriptions and its local `image-path`.
2. Assign that Amenity to one or more Room Types via their existing `features-amenities` multi-reference field.
3. Add a Photo Hotspot record for each on-image detail, selecting that Amenity, photo and X/Y coordinates.
4. Set Active and **publish** all required CMS items. Draft Amenity, draft Room Type and draft Photo Hotspot records are ignored by the production Worker. Publishing the new collection's schema alone is not enough.
5. Refresh room content. The Worker has a six-hour fresh editorial cache and stale-while-revalidate behavior; a fresh deployment or cache invalidation can make newly published content visible sooner.

When Details opens, the room's published Amenity list populates the Little Comforts panel. Markers are displayed only for photos with published hotspot coordinates. Clicking a marker uses the short name and long description in the editorial detail card; mobile markers reuse the same data with numbered dots. If an icon path is invalid or the SVG file is missing, a built-in icon is used as a fallback.

No automatic coordinate guesses are made, and no Photo Hotspot items are created until their positions have been verified against the exact image.

## Amenity data contract and icon resolution (implementation reference)

**Legacy fallback contract:** For rooms not yet migrated to published D1 amenities, Webflow supplies room membership and editorial content. Figma's `AmenityIcons` component set documents visual appearance; it must not become a second hardcoded amenity catalog. The local asset library supplies the SVG files referenced by the CMS, and is also the fallback source.

1. **Room Types CMS collection:** Read the published `features-amenities` multi-reference for the Mews-matched room type. An amenity must belong to that room type before it can appear in the room's amenity list or as a photo hotspot.
2. **Amenities CMS collection:** Resolve each linked item and use its `short-name`, `name`, `short-description`, `long-description`, `image-path`, `image-name` and `active` fields. The CMS is authoritative for visible names, accessible descriptions, short detail and expanded detail; avoid duplicating these strings in React.
3. **Local icons:** Treat `image-path` as a site-local, public-asset-relative SVG path, not remote executable SVG or arbitrary HTML. An existing example is `assets/icons/icons-simple/marshall-speaker.svg`, served as `/assets/icons/icons-simple/marshall-speaker.svg` (the repository also currently contains a separate underscore-named `marshall_speaker.svg` file). A path supplied as `assets/icons/simple-icons/icon-name.svg` follows the same convention **only if the corresponding public asset actually exists**; do not silently substitute one folder naming convention for another. The runtime URL excludes the `public/` prefix.
4. **Fallback contract (desired behavior):** Prefer a valid, loadable `image-path`. If `image-path` is blank, the Worker currently resolves a validated `image-name` under `assets/icons/icons-simple/`. If an explicitly configured `image-path` fails to load, retrying the validated `image-name` candidate is **desired but not yet implemented**. If no local SVG resolves, render the existing generic `TourIcon` fallback and log/report the missing icon. Reject absolute remote URLs, traversal and untrusted paths. Do not inject `icon-svg` markup.
5. **Presentation and current runtime:** `src/journey/RoomPhotoTour.tsx` now renders `FocusAmenity` for desktop hotspots and retains the separate compact `j-pin-mobile` numbered-dot control on mobile. `FocusAmenityCount` and `FocusAmenityAction` provide the square controls; `AmenityIcons`/`CmsAmenityIcon` render the medallion's CMS-backed artwork. The retired `FeatureFocus` component, story and `.j-focus` CSS were removed. The icon imagery and descriptions still flow from the same CMS amenity record as the details panel. `Photo Hotspots` supplies photo identity and percentage-based coordinates, not a parallel amenity record.

**Current implementation versus target:** `src/lib/cmsPhotoHotspots.ts` exports `cmsIconUrl`, which validates and resolves explicit local `image-path` values. `src/components/rooms/CmsAmenityIcon.tsx` currently falls back directly to `TourIcon` if that URL is missing or fails. `worker/webflow/photo-hotspots.ts` already constructs and validates `assets/icons/icons-simple/<image-name>` when `image-path` is blank. It does not check whether the file exists; `CmsAmenityIcon` falls back to `TourIcon` if loading fails. **Retrying `image-name` after a present but invalid or unloadable `image-path` is not implemented.** `src/components/rooms/AmenityIcons.tsx` is a thin renderer, not a complete Figma-icon variant registry. Retain the existing published-CMS and room-type eligibility rules.

**Before changing this system:** Review `worker/webflow/photo-hotspots.ts`, `src/lib/cmsPhotoHotspots.ts`, `src/components/rooms/CmsAmenityIcon.tsx`, `src/components/rooms/AmenityIcons.tsx`, `src/components/rooms/FocusAmenity.tsx`, `src/journey/RoomPhotoTour.tsx`, and `tests/webflowPhotoHotspots.test.ts`. Check actual filenames under `public/assets/icons/`; do not infer paths from Figma names.
