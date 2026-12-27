# D1 Photo Hotspots and Room Amenities

**Runtime source of truth:** the Worker reads published guest content from D1 only. Webflow API handlers, credentials, fallback reads and shadow requests have been retired. Missing or incomplete D1 content returns an explicit error; it never falls back to Webflow. Webflow names and IDs below are retained only to explain historical imports and provenance. Mews still controls availability, occupancy and rates.

**Current D1 authoring:** Create and edit features in the admin portal. Feature availability is global or restricted to selected locations; a scoped feature cannot be assigned to an ineligible room, and narrowing scope must not strand existing assignments. Upload SVGs into the tenant registry (strict validation, exact/normalized hash uniqueness, and duplicate review); use an existing icon where appropriate. The Worker serves validated SVGs as images via `/api/icons/<id>.svg` with a location query for scoped access. Legacy editable `image-path` values remain validated local asset paths. No SVG markup is injected into guest pages. Published D1 room-amenity and hotspot content is read by the Worker; publication state is enforced in D1.

The Webflow collection workflow below is historical import/provenance reference only; it is not an active runtime fallback or an instruction to create Webflow records. `seed.sql` is a historical bootstrap for the pre-0014 schema, not a current-schema import; the canonical field map targets `amenities_features`.

## Existing CMS relationships

- **Room Types** collection `6abc815b36cbcba74b8b01c4`: `mews-room-type-id` connects the collection item to its Mews Room Type. `features-amenities` is a multi-reference to Amenities.
- **Amenities** collection `6abc8175a7bbdc92fa9e6599`: `short-name`, `name`, `short-description`, `long-description`, `image-path`, `image-name` and `active` drive the on-image note, the Little Comforts list and icon artwork. Paths such as `assets/icons/icons-simple/marshall_speaker.svg` resolve to `/assets/icons/icons-simple/marshall_speaker.svg` under `public/`. Raw SVG content from `icon-svg` is never injected into the page.

## New Photo Hotspots collection

Historical Webflow collection ID: `6acfb8250c28159487fb2aaf`. No runtime environment variable is required or read.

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
4. Historical Webflow publication is retained for source provenance only. Current guest visibility depends on the corresponding D1 content and publication state.
5. Refresh room content through the D1-backed guest read path. Missing/incomplete published D1 data fails explicitly.

When Details opens, the room's published Amenity list populates the Little Comforts panel. Markers are displayed only for photos with published hotspot coordinates. Clicking a marker uses the short name and long description in the editorial detail card; mobile markers reuse the same data with numbered dots. If an icon path is invalid or the SVG file is missing, a built-in icon is used as a fallback.

No automatic coordinate guesses are made, and no Photo Hotspot items are created until their positions have been verified against the exact image.

## Amenity data contract and icon resolution (implementation reference)

**Historical import contract:** The following describes the former Webflow source shape, not current runtime behavior. Figma's `AmenityIcons` component set documents visual appearance; it must not become a second hardcoded amenity catalog. The local asset library supplies validated SVG files.

1. **Imported room membership:** The former Room Types export used `features-amenities` references. Current eligibility is derived from published D1 room-amenity assignments and hotspot records.
2. **Imported amenity fields:** Historical exports contain `short-name`, `name`, descriptions, `image-path`, `image-name` and `active`. Current guest copy and assignments come from published D1 content.
3. **Local icons:** Treat `image-path` as a site-local, public-asset-relative SVG path, not remote executable SVG or arbitrary HTML. An existing example is `assets/icons/icons-simple/marshall-speaker.svg`, served as `/assets/icons/icons-simple/marshall-speaker.svg` (the repository also currently contains a separate underscore-named `marshall_speaker.svg` file). A path supplied as `assets/icons/simple-icons/icon-name.svg` follows the same convention **only if the corresponding public asset actually exists**; do not silently substitute one folder naming convention for another. The runtime URL excludes the `public/` prefix.
4. **Icon safety:** Prefer validated local `image-path` values and existing local fallbacks. Reject absolute remote URLs, traversal and untrusted paths. Do not inject `icon-svg` markup.
5. **Presentation:** `src/journey/RoomPhotoTour.tsx` renders `FocusAmenity` for desktop hotspots and retains the compact numbered-dot control on mobile. `AmenityIcons`/`CmsAmenityIcon` render local artwork. D1 records supply the guest-visible copy, room eligibility and photo coordinates.

**Current implementation:** `src/lib/cmsPhotoHotspots.ts` validates local icon URLs, and `src/components/rooms/CmsAmenityIcon.tsx` falls back to `TourIcon` if an icon is missing or fails to load. No Worker Webflow photo-hotspot handler remains. Keep published-D1 and room-type eligibility rules.

**Before changing this system:** Review the published D1 adapters (`worker/published-amenities.ts`, `worker/published-hotspots.ts`), `src/lib/cmsPhotoHotspots.ts`, `src/components/rooms/CmsAmenityIcon.tsx`, `src/components/rooms/AmenityIcons.tsx`, `src/components/rooms/FocusAmenity.tsx`, `src/journey/RoomPhotoTour.tsx`, and the corresponding published-content tests. Check actual filenames under `public/assets/icons/`; do not infer paths from Figma names.
