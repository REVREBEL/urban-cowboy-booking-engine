// COW-73: the React amenity editor uses the centralized client, shared
// controls, accessible sorting/toggles, and the dashboard's loading states.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const panel = read("src/dashboard/RoomAmenitiesPanel.tsx");
const helpers = read("src/dashboard/amenity-assignments.ts");
const app = read("src/dashboard/DashboardApp.tsx");
const api = read("src/dashboard/api.ts");
const nav = read("src/dashboard/navigation.ts");
const adminApi = read("worker/room-amenities.ts");

test("panel loads rooms, catalog and assignments through the centralized client", () => {
  assert.match(panel, /api\.getAdminRooms<Room>\(\)/);
  assert.match(panel, /api\.getAdminAmenities<CatalogAmenity>\(\)/);
  assert.match(panel, /api\.getRoomAmenities<RoomAmenitiesResponse>\(roomId\)/);
  assert.match(panel, /useDashboardResource\(loadRooms\)/);
  assert.match(panel, /useDashboardResource\(loadCatalog\)/);
  assert.match(panel, /useDashboardResource\(load\)/);
  assert.doesNotMatch(panel, /\bfetch\(/);
  assert.doesNotMatch(panel, /tenant=/);
});

test("panel exposes loading, error and empty states", () => {
  assert.match(panel, /LoadingPanel label="Loading room amenities"/);
  assert.match(panel, /LoadingPanel label="Loading room assignments"/);
  assert.match(panel, /ErrorPanel message=\{rooms\.error\} onRetry=\{rooms\.reload\}/);
  assert.match(panel, /ErrorPanel message=\{catalog\.error\} onRetry=\{catalog\.reload\}/);
  assert.match(panel, /No room types are available in D1 yet/);
  assert.match(panel, /No amenities are assigned to this room yet/);
  assert.match(panel, /No assignment data for this room/);
});

test("sortable tiles and restriction toggles are accessible", () => {
  assert.match(panel, /aria-label=\{`Move \$\{nameFor\(item\.amenityId\)\} earlier`\}/);
  assert.match(panel, /aria-label=\{`Move \$\{nameFor\(item\.amenityId\)\} later`\}/);
  assert.match(panel, /aria-label=\{`\$\{item\.excluded \? "Unrestrict" : "Restrict"\}/);
  assert.match(panel, /aria-pressed=\{item\.excluded\}/);
  assert.match(panel, /aria-label=\{`Remove \$\{nameFor\(item\.amenityId\)\} from this room`\}/);
  assert.match(panel, /disabled=\{index === 0\}/);
  assert.match(panel, /disabled=\{index === managed\.length - 1\}/);
  assert.match(panel, /aria-label=\{`Add \$\{amenity\.name\} to this room`\}/);
  assert.doesNotMatch(panel, /draggable/);
});

test("publish, rollback and feedback are explicit", () => {
  assert.match(panel, /Save draft/);
  assert.match(panel, /Publish/);
  assert.match(panel, /Roll back/);
  assert.match(panel, /api\.publishEditorItem<[\s\S]*?>\(room\.data\.itemId\)/);
  assert.match(panel, /api\.rollbackEditorItem<[\s\S]*?>\(room\.data\.itemId, rollbackId\)/);
  assert.match(panel, /amenitySnapshotsRefreshed !== false/);
  assert.match(panel, /snapshot refresh failed/);
  assert.match(panel, /role=\{feedback\.tone === "error" \? "alert" : "status"\}/);
  assert.match(panel, /hasUnpublishedDraft/);
});

test("content tab validates local icon paths before saving", () => {
  assert.match(panel, /ICON_PATH = \/\^assets\\\/icons/);
  assert.match(panel, /ICON_NAME = \/\^\[a-z0-9_-\]\+\\\.svg/);
  assert.match(panel, /kind: "amenity_content", slug: selectedId, payload/);
  assert.match(panel, /role="tablist"/);
  assert.match(panel, /aria-selected=\{mode === "content"\}/);
  assert.match(panel, /contentDirty/);
  assert.match(panel, /disabled=\{!editorItemId \|\| contentDirty\}/);
  assert.match(panel, /Keep raw text while typing; normalize only when the draft is saved/);
  assert.doesNotMatch(panel, /set\("shortDescription", event\.target\.value\.trim\(\)/);
});

test("panel is wired into a protected dashboard route", () => {
  assert.match(app, /route === "amenities" && <RoomAmenitiesPanel api=\{api\} \/>/);
  assert.match(nav, /id: "amenities"/);
  assert.ok(app.indexOf("if (!session)") < app.indexOf("<DashboardShell"));
});

test("reorder swaps entries and order values, preserving gaps and naming the moved amenity", () => {
  assert.match(panel, /setItems\(next\);/);
  assert.match(panel, /swapInScopeAssignments\(items, moved\.amenityId, displaced\.amenityId\)/);
  assert.match(helpers, /next\[first\] = \{ \.\.\.items\[second\], displayOrder: items\[first\]\.displayOrder \};/);
  assert.match(helpers, /next\[second\] = \{ \.\.\.items\[first\], displayOrder: items\[second\]\.displayOrder \};/);
  assert.match(panel, /Moved \$\{nameFor\(moved\.amenityId\)\}\./);
  assert.match(helpers, /Math\.max\(max, item\.displayOrder\)/);
  assert.match(panel, /const payload = \{ items \};/);
  assert.doesNotMatch(panel, /displayOrder: index \}\)\)\);/);
});

test("COW-151 scoped collections reconcile mixed revisions instead of blocking them", () => {
  // The panel splits assignments through the pure helper and keeps the full
  // document (edited in-scope items plus preserved out-of-scope items) as the
  // single save payload.
  assert.match(panel, /splitScopedAssignments\(items, allowedIds\)/);
  assert.match(panel, /const preserving = collectionScoped && preserved\.length > 0;/);
  assert.match(panel, /const managed = preserving \? editable : items;/);
  assert.match(panel, /appendAssignment\(items, amenityId\)/);
  // Out-of-scope assignments render as a preserved, read-only section.
  assert.match(panel, /Preserved from other collections/);
  assert.match(panel, /aria-label="Preserved assignments"/);
  // The old blocking behavior is gone.
  assert.doesNotMatch(panel, /hasOutOfScopeAssignments/);
  assert.doesNotMatch(panel, /until COW-151/);
  // COW-151: the collection scope is derived in the panel itself, so an
  // unfiltered catalog can never leak other categories into room-only
  // workflows; both the assignments and the content editor get the scoped list.
  assert.match(panel, /const scopedAmenities = useMemo/);
  assert.match(panel, /amenities=\{scopedAmenities\}/);
  // A scoped draft never silently drops published assignments owned by
  // another collection; the loader re-adds the omitted ones.
  assert.match(panel, /!draftIds\.has\(item\.amenityId\) && !allowed\.has\(item\.amenityId\)/);
  // The reconciled state stays dirty so Publish cannot commit the incomplete
  // stored revision before the merged payload is saved (PR #565 review).
  assert.match(panel, /setDirty\(reconciled\)/);
  assert.match(panel, /Restored assignments from other collections/);
  // Rollback restores a complete historical revision, so it stays unavailable
  // while preserved (out-of-scope) assignments exist; it is offered otherwise.
  assert.match(panel, /room\.data\.revisions\.length > 0 && preserving/);
  assert.match(panel, /room\.data\.revisions\.length > 0 && !preserving/);
  assert.match(panel, /Rollback is unavailable while this room has preserved assignments/);
  // Save/publish still replace the complete revision.
  assert.match(panel, /const payload = \{ items \};/);
});

test("shared catalog metadata distinguishes category, type and inclusion semantics", () => {
  assert.match(panel, /Category/);
  assert.match(panel, /Auto-include in rooms \(source\)/);
  assert.match(adminApi, /auto_include_in_rooms/);
  assert.match(adminApi, /category_name/);
  assert.match(adminApi, /type_name/);
});

test("admin reads do not assume location-less amenity documents", () => {
  assert.match(adminApi, /ORDER BY \(location_id IS NULL\) DESC, id/);
  assert.match(adminApi, /ORDER BY \(ci\.location_id IS NULL\) DESC, ci\.id/);
  assert.doesNotMatch(adminApi, /kind = \?2 AND slug = \?3 AND location_id IS NULL/);
});

test("admin client exposes editor helpers without a tenant parameter", () => {
  for (const signature of [
    /getAdminAmenities<T>\(\): Promise<T\[\]>/,
    /getRoomAmenities<T>\(roomId: string\): Promise<T>/,
    /createEditorItem<T>\(input: \{[\s\S]*?entityLink\?: EditorialEntityLinkInput;[\s\S]*?\}\): Promise<T>/,
    /saveEditorDraft<T>\(/,
    /publishEditorItem<T>\(itemId: string\): Promise<T>/,
    /rollbackEditorItem<T>\(itemId: string, revisionId: string\): Promise<T>/,
  ]) assert.match(api, signature);
  assert.match(api, /\/api\/admin\/rooms\/\$\{encodeURIComponent\(roomId\)\}\/amenities/);
  assert.match(api, /\/api\/content\/editor\/items\/\$\{encodeURIComponent\(itemId\)\}\/publish/);
});
