// COW-73 room amenity editor. Canonical values come from D1; edits are saved
// through the shared COW-38 revision API and only affect guests on publish.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Lock, LockOpen, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Pill";
import type { DashboardApi } from "./api";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "./states";
import { useDashboardResource } from "./useDashboardResource";
import { FeatureAssetsPanel } from "./IconRegistryPanel";
import {
  appendAssignment,
  splitScopedAssignments,
  swapInScopeAssignments,
  type AssignmentItem,
} from "./amenity-assignments";

interface Room {
  id: string;
  name: string;
  slug: string | null;
  locationId: string | null;
}

interface RevisionSummary {
  id: string;
  revision: number;
  publishedAt: string | null;
  createdAt: string;
}

interface AmenityContentPayload {
  name?: string;
  shortName: string;
  shortDescription: string | null;
  longDescription: string | null;
  imagePath: string | null;
  imageName: string | null;
  active: boolean;
}

interface CatalogAmenity {
  id: string;
  name: string;
  sortOrder: number;
  imageName: string | null;
  imagePath: string | null;
  iconId: string | null;
  isGlobal: boolean;
  locationIds: string[];
  // COW-151 shared-catalog metadata. Optional because older responses may
  // omit them; the editor degrades to the raw codes.
  categoryId?: string | null;
  category_id?: string | null;
  categoryName?: string | null;
  typeId?: string | null;
  typeName?: string | null;
  autoIncludeInRooms?: boolean | null;
  shortName: string;
  shortDescription: string | null;
  longDescription: string | null;
  active: boolean;
  itemId: string | null;
  status: string | null;
  hasUnpublishedDraft: boolean;
  workingRevisionId: string | null;
  revisions: RevisionSummary[];
  draft: AmenityContentPayload | null;
}

interface Assignment extends AssignmentItem {
  // Published assignment rows carry the amenity names from the server join;
  // draft payload items do not, so these stay optional.
  name?: string;
  shortName?: string | null;
}

interface RoomAmenitiesResponse {
  roomId: string;
  roomName: string;
  items: Assignment[];
  itemId: string | null;
  status: string | null;
  hasUnpublishedDraft: boolean;
  workingRevisionId: string | null;
  revisions: RevisionSummary[];
  draft: { items: Assignment[] } | null;
}

type Feedback = { tone: "success" | "error"; message: string } | null;

const ICON_PATH = /^assets\/icons\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.svg$/i;
const ICON_NAME = /^[a-z0-9_-]+\.svg$/i;

function FormFeedback({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
    <p
      className="text-sm"
      role={feedback.tone === "error" ? "alert" : "status"}
      aria-live="polite"
      data-tone={feedback.tone}
    >
      {feedback.message}
    </p>
  );
}

export interface RoomAmenitiesPanelCollectionScope {
  readonly slug: string;
  readonly label: string;
  readonly filterCategories: readonly string[];
}

export interface AmenityCreateFormProps {
  api: DashboardApi;
  collectionScope?: RoomAmenitiesPanelCollectionScope;
  onCreated: (id: string) => void;
}
export type AmenityCreateForm = React.ComponentType<AmenityCreateFormProps>;

export function RoomAmenitiesPanel({
  api,
  collectionScope,
  CreateForm,
}: {
  api: DashboardApi;
  collectionScope?: RoomAmenitiesPanelCollectionScope;
  CreateForm?: AmenityCreateForm;
}) {
  const loadRooms = useCallback(() => api.getAdminRooms<Room>(), [api]);
  const loadCatalog = useCallback(() => api.getAdminAmenities<CatalogAmenity>(), [api]);
  const rooms = useDashboardResource(loadRooms);
  const catalog = useDashboardResource(loadCatalog);
  const isHighlights = collectionScope?.slug === "highlights";
  const [roomId, setRoomId] = useState("");
  const [mode, setMode] = useState<"assignments" | "content">(
    isHighlights ? "content" : "assignments",
  );

  // COW-151: the collection scope is authoritative even if the catalog ever
  // arrives unfiltered — room-only workflows must never offer amenities from
  // another collection's categories. Fail closed on missing category
  // metadata, mirroring the scoped API wrapper.
  const scopedAmenities = useMemo(() => {
    const items = catalog.data ?? [];
    if (!collectionScope) return items;
    const allowed = new Set(
      collectionScope.filterCategories.map((category) => category.trim().toLowerCase()),
    );
    return items.filter((amenity) => {
      const category = amenity.categoryId ?? amenity.category_id;
      return typeof category === "string" && allowed.has(category.trim().toLowerCase());
    });
  }, [catalog.data, collectionScope]);

  useEffect(() => {
    if (isHighlights && mode !== "content") {
      setMode("content");
    }
  }, [isHighlights, mode]);

  useEffect(() => {
    if (!roomId && rooms.data?.length) setRoomId(rooms.data[0].id);
  }, [roomId, rooms.data]);

  if ((rooms.loading && !rooms.data) || (catalog.loading && !catalog.data)) return <LoadingPanel label="Loading room amenities" />;
  if (rooms.error) return <ErrorPanel message={rooms.error} onRetry={rooms.reload} />;
  if (catalog.error) return <ErrorPanel message={catalog.error} onRetry={catalog.reload} />;
  if (!rooms.data?.length) return <EmptyPanel message="No room types are available in D1 yet." />;

  return (
    <div className="space-y-6">
      {isHighlights ? (
        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-medium text-foreground">
            Highlights Catalog Editor
          </div>
          <Pill variant="outline" colorScheme="lake-forest" size="small" textCase="title">
            Property &amp; Estate Scope
          </Pill>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm sm:min-w-64">
            Room type
            <select
              value={roomId}
              onChange={(event) => setRoomId(event.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2"
            >
              {rooms.data.map((room) => (
                <option key={room.id} value={room.id}>{room.name}</option>
              ))}
            </select>
          </label>
          <Pill variant="outline" colorScheme="lake-forest" size="small" textCase="title">
            D1 published source
          </Pill>
        </div>
      )}

      {!isHighlights && (
        <div role="tablist" aria-label="Amenity editor" className="flex flex-wrap gap-2">
          <Button
            role="tab"
            id="tab-assignments"
            aria-selected={mode === "assignments"}
            aria-controls="panel-assignments"
            variant={mode === "assignments" ? "filled" : "outline"}
            colorScheme="lake-forest"
            size="small"
            textCase="title"
            onClick={() => setMode("assignments")}
          >
            Room assignments
          </Button>
          <Button
            role="tab"
            id="tab-content"
            aria-selected={mode === "content"}
            aria-controls="panel-content"
            variant={mode === "content" ? "filled" : "outline"}
            colorScheme="lake-forest"
            size="small"
            textCase="title"
            onClick={() => setMode("content")}
          >
            Amenity content
          </Button>
        </div>
      )}

      {isHighlights || mode === "content" ? (
        <div
          role="tabpanel"
          id="panel-content"
          aria-labelledby={isHighlights ? undefined : "tab-content"}
        >
          <AmenityContentEditor
            api={api}
            amenities={scopedAmenities}
            onSaved={catalog.reload}
            collectionScope={collectionScope}
            CreateForm={CreateForm}
          />
        </div>
      ) : (
        <div role="tabpanel" id="panel-assignments" aria-labelledby="tab-assignments">
          {roomId ? (
            <RoomAssignments
              key={roomId}
              api={api}
              roomId={roomId}
              locationId={rooms.data.find((room) => room.id === roomId)?.locationId ?? null}
              amenities={scopedAmenities}
              onPublished={catalog.reload}
              collectionScoped={!!collectionScope}
            />
          ) : (
            <EmptyPanel message="Select a room type to edit its amenities." />
          )}
        </div>
      )}
    </div>
  );
}

function RoomAssignments({
  api, roomId, locationId, amenities, onPublished, collectionScoped = false,
}: {
  api: DashboardApi;
  roomId: string;
  locationId: string | null;
  amenities: CatalogAmenity[];
  onPublished: () => void;
  collectionScoped?: boolean;
}) {
  const load = useCallback(
    () => api.getRoomAmenities<RoomAmenitiesResponse>(roomId),
    [api, roomId],
  );
  const room = useDashboardResource(load);
  const [items, setItems] = useState<Assignment[]>([]);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  const [rollbackId, setRollbackId] = useState("");

  useEffect(() => {
    if (!room.data) return;
    let next = room.data.draft?.items ?? room.data.items;
    let reconciled = false;
    if (collectionScoped && room.data.draft) {
      // COW-151: a scoped draft must not silently drop published assignments
      // owned by another collection. Re-add published out-of-scope items the
      // draft omits; an in-scope omission is still an intentional edit.
      const draftIds = new Set(next.map((item) => item.amenityId));
      const allowed = new Set(amenities.map((amenity) => amenity.id));
      const restored = room.data.items.filter(
        (item) => !draftIds.has(item.amenityId) && !allowed.has(item.amenityId),
      );
      if (restored.length) { next = [...next, ...restored]; reconciled = true; }
    }
    // Preserve the server's displayOrder until an explicit reorder; change()
    // then normalizes the sequence for the draft payload.
    setItems([...next]);
    setRollbackId(room.data.revisions[0]?.id ?? "");
    // COW-151: a reconciled draft differs from the stored revision, and the
    // worker publishes exactly the stored revision. Keep the form dirty so
    // Publish cannot commit the incomplete revision before the merged payload
    // is persisted by a CAS-guarded Save draft. Only announce the reconciliation
    // here; never clear feedback this effect did not set (a reload after
    // Save/Publish must keep that confirmation visible).
    setDirty(reconciled);
    if (reconciled) {
      setFeedback({
        tone: "success",
        message: "Restored assignments from other collections that this draft omitted. Save the draft before publishing.",
      });
    }
  }, [room.data]);

  const allowedIds = useMemo(() => new Set(amenities.map((amenity) => amenity.id)), [amenities]);
  const { editable, preserved } = useMemo(
    () => splitScopedAssignments(items, allowedIds),
    [items, allowedIds],
  );
  // COW-151: scoped collections reconcile mixed revisions instead of blocking
  // them. Assignments whose amenity belongs to another collection (or is no
  // longer in the catalog) are preserved unchanged through drafts and
  // publishes; everything this collection owns stays fully editable.
  const preserving = collectionScoped && preserved.length > 0;
  const managed = preserving ? editable : items;

  const nameFor = (id: string) =>
    amenities.find((amenity) => amenity.id === id)?.name ??
    room.data?.items.find((item) => item.amenityId === id)?.shortName ??
    room.data?.items.find((item) => item.amenityId === id)?.name ??
    id;
  const assigned = useMemo(() => new Set(items.map((item) => item.amenityId)), [items]);
  const available = amenities.filter((amenity) =>
    !assigned.has(amenity.id) &&
    (amenity.isGlobal || (locationId !== null && amenity.locationIds.includes(locationId))));

  const change = (next: Assignment[], message: string) => {
    // Keep the server's display_order values; only an explicit move swaps them.
    setItems(next);
    setDirty(true);
    setFeedback({ tone: "success", message });
  };

  const move = (index: number, direction: -1 | 1) => {
    const destination = index + direction;
    if (destination < 0 || destination >= managed.length) return;
    const moved = managed[index];
    const displaced = managed[destination];
    // Swap the entries and their stored order values so intentional gaps and
    // preserved assignments survive an in-scope reorder.
    change(swapInScopeAssignments(items, moved.amenityId, displaced.amenityId),
      `Moved ${nameFor(moved.amenityId)}.`);
  };

  const toggleRestricted = (index: number) => {
    const target = managed[index];
    if (!target) return;
    const next = items.map((item) =>
      item.amenityId === target.amenityId ? { ...item, excluded: !item.excluded } : item);
    // The feedback must describe the state just applied, not the previous one.
    const nowExcluded = !target.excluded;
    change(next, nowExcluded
      ? `Restricted ${nameFor(target.amenityId)} to photo tags.`
      : `${nameFor(target.amenityId)} is visible in the general list again.`);
  };

  const add = (amenityId: string) => {
    if (assigned.has(amenityId)) return;
    // Append after the highest existing order so intentional gaps survive.
    change(appendAssignment(items, amenityId), `Added ${nameFor(amenityId)}.`);
  };

  const remove = (amenityId: string) => {
    // COW-151 defense in depth: a scoped collection can never drop an
    // assignment that belongs to another collection, even if called
    // programmatically. Preserved items are read-only by design.
    if (preserving && !allowedIds.has(amenityId)) return;
    change(items.filter((item) => item.amenityId !== amenityId), `Removed ${nameFor(amenityId)}.`);
  };

  const saveDraft = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const payload = { items };
      if (room.data?.itemId && room.data.workingRevisionId) {
        await api.saveEditorDraft(room.data.itemId, {
          payload, expectedRevisionId: room.data.workingRevisionId,
        });
      } else {
        await api.createEditorItem({ kind: "room_amenities", slug: roomId, payload });
      }
      setDirty(false);
      setFeedback({ tone: "success", message: "Draft saved. Publish to update the guest experience." });
      room.reload();
    } catch (cause) {
      setFeedback({ tone: "error", message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!room.data?.itemId) {
      setFeedback({ tone: "error", message: "Save a draft before publishing." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const result = await api.publishEditorItem<{
        snapshotRefreshed?: boolean; amenitySnapshotsRefreshed?: boolean;
      }>(room.data.itemId);
      const refreshed = result.amenitySnapshotsRefreshed !== false && result.snapshotRefreshed !== false;
      setFeedback(refreshed
        ? { tone: "success", message: "Published. Room cards and details now use these values." }
        : { tone: "error", message: "Published, but the published snapshot refresh failed. Guest values may be stale; please retry." });
      room.reload();
      onPublished();
    } catch (cause) {
      setFeedback({ tone: "error", message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  const rollback = async () => {
    if (!room.data?.itemId || !rollbackId) {
      setFeedback({ tone: "error", message: "Choose a revision to roll back to." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const result = await api.rollbackEditorItem<{
        snapshotRefreshed?: boolean; amenitySnapshotsRefreshed?: boolean;
      }>(room.data.itemId, rollbackId);
      const refreshed = result.amenitySnapshotsRefreshed !== false && result.snapshotRefreshed !== false;
      setFeedback(refreshed
        ? { tone: "success", message: "Rolled back to the selected revision." }
        : { tone: "error", message: "Rolled back, but the published snapshot refresh failed. Please retry." });
      room.reload();
      onPublished();
    } catch (cause) {
      setFeedback({ tone: "error", message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  if (room.loading) return <LoadingPanel label="Loading room assignments" />;
  if (room.error) return <ErrorPanel message={room.error} onRetry={room.reload} />;
  if (!room.data) return <EmptyPanel message="No assignment data for this room." />;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {dirty
          ? "You have unsaved edits. Save the draft before publishing."
          : room.data.hasUnpublishedDraft
            ? "This room has unpublished changes. Published values are still shown to guests."
            : "Published assignments are shown below. Edit and publish to change the guest experience."}
      </p>
      <FormFeedback feedback={feedback} />

      <section aria-labelledby="assigned-heading" className="space-y-3">
        <h3 id="assigned-heading" className="font-heading text-lg">
          Assigned amenities <Pill size="xsmall">{managed.length}</Pill>
        </h3>
        {managed.length === 0 ? (
          <EmptyPanel message="No amenities are assigned to this room yet." />
        ) : (
          <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {managed.map((item, index) => (
              <li key={item.amenityId} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{nameFor(item.amenityId)}</span>
                  <Pill size="xsmall" variant="outline">#{index}</Pill>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    iconOnly
                    icon={<ArrowLeft />}
                    aria-label={`Move ${nameFor(item.amenityId)} earlier`}
                    variant="outline"
                    colorScheme="light"
                    size="xsmall"
                    textCase="title"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  />
                  <Button
                    iconOnly
                    icon={<ArrowRight />}
                    aria-label={`Move ${nameFor(item.amenityId)} later`}
                    variant="outline"
                    colorScheme="light"
                    size="xsmall"
                    textCase="title"
                    disabled={index === managed.length - 1}
                    onClick={() => move(index, 1)}
                  />
                  <Button
                    iconOnly
                    icon={item.excluded ? <Lock /> : <LockOpen />}
                    aria-label={`${item.excluded ? "Unrestrict" : "Restrict"} ${nameFor(item.amenityId)}`}
                    aria-pressed={item.excluded}
                    variant={item.excluded ? "filled" : "outline"}
                    colorScheme="copper"
                    size="xsmall"
                    textCase="title"
                    onClick={() => toggleRestricted(index)}
                  />
                  <Button
                    iconOnly
                    icon={<X />}
                    aria-label={`Remove ${nameFor(item.amenityId)} from this room`}
                    variant="outline"
                    colorScheme="light"
                    size="xsmall"
                    textCase="title"
                    onClick={() => remove(item.amenityId)}
                  />
                </div>
                {item.excluded && (
                  <p className="text-xs text-muted-foreground">
                    Hidden from the general list unless tagged on a room photo.
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {preserving && (
        <section aria-labelledby="preserved-heading" className="space-y-3">
          <h3 id="preserved-heading" className="font-heading text-lg">
            Preserved from other collections <Pill size="xsmall" variant="outline">{preserved.length}</Pill>
          </h3>
          <p className="text-sm text-muted-foreground" role="status">
            These assignments belong to categories outside this collection. They are kept
            unchanged in every draft and publish; manage them from the collection that owns them.
          </p>
          <ul aria-label="Preserved assignments" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {preserved.map((item) => (
              <li key={item.amenityId} className="rounded-lg border border-border p-3 text-sm">
                <span className="font-medium">{nameFor(item.amenityId)}</span>
                {item.excluded && (
                  <p className="text-xs text-muted-foreground">
                    Restricted to photo tags.
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="available-heading" className="space-y-3">
        <h3 id="available-heading" className="font-heading text-lg">Available amenities</h3>
        {available.length === 0 ? (
          <EmptyPanel message={collectionScoped
            ? "Every amenity in this collection is assigned to this room."
            : "Every amenity in this tenant is assigned to this room."} />
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {available.map((amenity) => (
              <li key={amenity.id}>
                <Button
                  icon={<Plus />}
                  aria-label={`Add ${amenity.name} to this room`}
                  variant="outline"
                  colorScheme="light"
                  size="small"
                  textCase="title"
                  className="w-full"
                  onClick={() => add(amenity.id)}
                >
                  {amenity.name}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="publish-heading" className="card space-y-3 p-4">
        <h3 id="publish-heading" className="font-heading text-lg">Save and publish</h3>
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" colorScheme="lake-forest" size="small" textCase="title"
            isLoading={saving} onClick={() => void saveDraft()}>
            Save draft
          </Button>
          <Button variant="filled" colorScheme="lake-forest" size="small" textCase="title"
            isLoading={saving} disabled={!room.data.itemId || dirty} onClick={() => void publish()}>
            Publish
          </Button>
        </div>
        {room.data.revisions.length > 0 && preserving && (
          <p className="text-xs text-muted-foreground">
            Rollback is unavailable while this room has preserved assignments from
            other collections: it restores a complete historical revision and could
            change those assignments.
          </p>
        )}
        {room.data.revisions.length > 0 && !preserving && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              Revision
              <select value={rollbackId} onChange={(event) => setRollbackId(event.target.value)}
                className="rounded-md border border-border bg-background px-3 py-2">
                {room.data.revisions.map((revision) => (
                  <option key={revision.id} value={revision.id}>
                    r{revision.revision}{revision.publishedAt ? " (published)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="outline" colorScheme="copper" size="small" textCase="title"
              isLoading={saving} onClick={() => void rollback()}>
              Roll back
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

function AmenityContentEditor({
  api,
  amenities,
  onSaved,
  collectionScope,
  CreateForm,
}: {
  api: DashboardApi;
  amenities: CatalogAmenity[];
  onSaved: () => void;
  collectionScope?: RoomAmenitiesPanelCollectionScope;
  CreateForm?: AmenityCreateForm;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState<AmenityContentPayload | null>(null);
  const [editorItemId, setEditorItemId] = useState<string | null>(null);
  const [expectedRevisionId, setExpectedRevisionId] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<RevisionSummary[]>([]);
  const [rollbackId, setRollbackId] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  const [contentDirty, setContentDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState("feature");

  // COW-151: the fallback creation form offers the tenant's active lookup
  // records for category and type. The admin portal injects a dedicated
  // lookup-driven CreateForm; this form keeps the seeded defaults only when
  // references cannot be loaded, and the server validates every code against
  // the tenant lookup tables regardless.
  const [categoryLookups, setCategoryLookups] = useState<readonly (readonly [string, string])[]>([]);
  const [typeLookups, setTypeLookups] = useState<readonly (readonly [string, string])[]>([]);
  useEffect(() => {
    let active = true;
    api.get<{ domains?: Record<string, unknown> }>("/api/admin/references")
      .then((data) => {
        if (!active) return;
        const pick = (domain: string): (readonly [string, string])[] => {
          const rows = data.domains?.[domain];
          if (!Array.isArray(rows)) return [];
          return rows
            .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
            .filter((row) => row.active === 1 && typeof row.id === "string" && typeof row.name === "string")
            .map((row) => [row.id as string, row.name as string] as const);
        };
        setCategoryLookups(pick("amenity_feature_categories"));
        setTypeLookups(pick("amenity_feature_types"));
      })
      .catch(() => { /* keep the seeded defaults below */ });
    return () => { active = false; };
  }, [api]);

  const categoryOptions = useMemo(() => {
    const defaults: readonly (readonly [string, string])[] = [
      ["rooms", "Rooms"],
      ["property", "Property"],
      ["outlet", "Outlet"],
      ["location", "Location"],
      ["other", "Other"],
    ];
    const source = categoryLookups.length ? categoryLookups : defaults;
    if (!collectionScope) return source;
    const allowed = new Set(
      collectionScope.filterCategories.map((c) => c.trim().toLowerCase()),
    );
    return source.filter(([id]) => allowed.has(id.trim().toLowerCase()));
  }, [collectionScope, categoryLookups]);

  const typeOptions = useMemo(() => {
    const defaults: readonly (readonly [string, string])[] = [
      ["feature", "Feature"],
      ["amenity", "Amenity"],
      ["accessibility", "Accessibility"],
      ["wellness", "Wellness"],
      ["nature_environment", "Nature / Environment"],
    ];
    return typeLookups.length ? typeLookups : defaults;
  }, [typeLookups]);

  const [newCategory, setNewCategory] = useState<string>(() => categoryOptions[0]?.[0] ?? "rooms");

  useEffect(() => {
    if (categoryOptions.length > 0) {
      if (!categoryOptions.some(([id]) => id === newCategory)) {
        setNewCategory(categoryOptions[0][0]);
      }
    }
  }, [categoryOptions, newCategory]);

  useEffect(() => {
    if (typeOptions.length > 0 && !typeOptions.some(([id]) => id === newType)) {
      setNewType(typeOptions[0][0]);
    }
  }, [typeOptions, newType]);

  const [createBusy, setCreateBusy] = useState(false);
  const [createFeedback, setCreateFeedback] = useState("");

  const selected = amenities.find((amenity) => amenity.id === selectedId) ?? null;

  async function createFeature() {
    const name = newName.trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!name || !slug) {
      setCreateFeedback("Enter a valid feature name.");
      return;
    }
    const cat = newCategory.trim().toLowerCase();
    const allowed = collectionScope
      ? collectionScope.filterCategories.map((c) => c.trim().toLowerCase())
      : ["rooms", "property", "outlet", "location", "other"];
    if (!allowed.includes(cat)) {
      setCreateFeedback(
        `Invalid category "${newCategory}". Permitted: [${allowed.join(", ")}]`,
      );
      return;
    }
    setCreateBusy(true);
    setCreateFeedback("");
    try {
      const created = await api.post<{ id: string }>("/api/admin/amenities-features", {
        name,
        slug,
        typeId: newType,
        categoryId: cat,
        isGlobal: true,
        locationIds: [],
      });
      setAdding(false);
      setNewName("");
      setSelectedId(created.id);
      onSaved();
    } catch (e) {
      setCreateFeedback(e instanceof Error ? e.message : String(e));
    } finally {
      setCreateBusy(false);
    }
  }


  useEffect(() => {
    if (!selected) {
      setForm(null);
      setEditorItemId(null);
      setExpectedRevisionId(null);
      setRevisions([]);
      return;
    }
    const source = selected.draft ?? {
      name: selected.name,
      shortName: selected.shortName,
      shortDescription: selected.shortDescription,
      longDescription: selected.longDescription,
      imagePath: selected.imagePath,
      imageName: selected.imageName,
      active: selected.active,
    };
    setForm({
      shortName: source.shortName || selected.name,
      shortDescription: source.shortDescription ?? null,
      longDescription: source.longDescription ?? null,
      imagePath: source.imagePath ?? null,
      imageName: source.imageName ?? null,
      active: source.active ?? true,
    });
    setEditorItemId(selected.itemId);
    setExpectedRevisionId(selected.workingRevisionId);
    setRevisions(selected.revisions);
    setRollbackId(selected.revisions[0]?.id ?? "");
    setContentDirty(false);
    setFeedback(null);
  }, [selected]);

  const set = <K extends keyof AmenityContentPayload>(key: K, value: AmenityContentPayload[K]) => {
    setContentDirty(true);
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  const validate = (): string | null => {
    if (!form) return "Select an amenity first.";
    if (!form.shortName.trim()) return "Short name is required.";
    if (form.imagePath && !ICON_PATH.test(form.imagePath)) {
      return "Icon path must be a site-local assets/icons/*.svg path.";
    }
    if (form.imageName && !ICON_NAME.test(form.imageName)) {
      return "Icon name must be a *.svg filename.";
    }
    return null;
  };

  const saveDraft = async () => {
    const invalid = validate();
    if (invalid || !form) {
      setFeedback({ tone: "error", message: invalid ?? "Invalid form." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      // Keep raw text while typing; normalize only when the draft is saved.
      const payload = {
        ...form,
        shortName: form.shortName.trim(),
        shortDescription: form.shortDescription?.trim() || null,
        longDescription: form.longDescription?.trim() || null,
        imagePath: form.imagePath?.trim() || null,
        imageName: form.imageName?.trim() || null,
      };
      let itemId = editorItemId;
      if (itemId && expectedRevisionId) {
        const result = await api.saveEditorDraft<{ id: string; revisionId: string }>(itemId, {
          payload, expectedRevisionId,
        });
        itemId = result.id;
        setExpectedRevisionId(result.revisionId);
        setRevisions((current) => [
          ...current,
          { id: result.revisionId, revision: current.length + 1, publishedAt: null, createdAt: "" },
        ]);
      } else {
        const result = await api.createEditorItem<{ id: string; revisionId: string }>({
          kind: "amenity_content", slug: selectedId, payload,
        });
        itemId = result.id;
        setEditorItemId(result.id);
        setExpectedRevisionId(result.revisionId);
        setRevisions((current) => [
          ...current,
          { id: result.revisionId, revision: current.length + 1, publishedAt: null, createdAt: "" },
        ]);
      }
      setContentDirty(false);
      setFeedback({ tone: "success", message: "Draft saved. Publish to update guest content." });
      onSaved();
    } catch (cause) {
      setFeedback({ tone: "error", message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (contentDirty) {
      setFeedback({ tone: "error", message: "Save your content changes before publishing." });
      return;
    }
    if (!editorItemId) {
      setFeedback({ tone: "error", message: "Save a draft before publishing." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const result = await api.publishEditorItem<{
        snapshotRefreshed?: boolean; amenitySnapshotsRefreshed?: boolean;
      }>(editorItemId);
      const refreshed = result.amenitySnapshotsRefreshed !== false && result.snapshotRefreshed !== false;
      setFeedback(refreshed
        ? { tone: "success", message: "Published. Descriptions and icons now use these values." }
        : { tone: "error", message: "Published, but the published snapshot refresh failed. Guest values may be stale; please retry." });
      onSaved();
    } catch (cause) {
      setFeedback({ tone: "error", message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  const rollback = async () => {
    if (!editorItemId || !rollbackId) {
      setFeedback({ tone: "error", message: "Choose a revision to roll back to." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const result = await api.rollbackEditorItem<{
        snapshotRefreshed?: boolean; amenitySnapshotsRefreshed?: boolean;
      }>(editorItemId, rollbackId);
      const refreshed = result.amenitySnapshotsRefreshed !== false && result.snapshotRefreshed !== false;
      setFeedback(refreshed
        ? { tone: "success", message: "Rolled back to the selected revision." }
        : { tone: "error", message: "Rolled back, but the published snapshot refresh failed. Please retry." });
      onSaved();
    } catch (cause) {
      setFeedback({ tone: "error", message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(14rem,1fr)_2fr]">
      <section aria-labelledby="amenity-list-heading" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="amenity-list-heading" className="font-heading text-lg">Amenities & Features</h3>
          <button type="button" className="oc-input" onClick={()=>setAdding(x=>!x)}>{adding?"Cancel":"Add"}</button>
        </div>
        {adding && CreateForm && <CreateForm api={api} collectionScope={collectionScope} onCreated={id => {setAdding(false);setSelectedId(id);onSaved();}} />}
        {adding && !CreateForm && <form className="space-y-2 rounded-md border border-border p-3" onSubmit={e=>{e.preventDefault();void createFeature();}}>
          <label className="flex flex-col gap-1 text-sm">Feature name<input className="oc-input" required value={newName} onChange={e=>setNewName(e.target.value)}/></label>
          <label className="flex flex-col gap-1 text-sm">Type<select className="oc-input" value={newType} onChange={e=>setNewType(e.target.value)}>
            {typeOptions.map(([id,name])=><option value={id} key={id}>{name}</option>)}
          </select></label>
          <label className="flex flex-col gap-1 text-sm">
            Category
            {categoryOptions.length === 1 ? (
              <input
                className="oc-input bg-muted cursor-not-allowed"
                readOnly
                value={categoryOptions[0][1]}
              />
            ) : (
              <select
                className="oc-input"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
              >
                {categoryOptions.map(([id, name]) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </label>
          <p className="text-xs text-muted-foreground">New features start global. Change location scope after creating them.</p>
          <button type="submit" className="oc-input" disabled={createBusy}>Create feature</button>
          {createFeedback && <p role="alert" className="text-sm">{createFeedback}</p>}
        </form>}
        <ul className="flex max-h-125 flex-col gap-1 overflow-y-auto rounded-md border border-border p-2">
          {amenities.map((amenity) => (
            <li key={amenity.id}>
              <Button
                aria-pressed={selectedId === amenity.id}
                variant={selectedId === amenity.id ? "filled" : "outline"}
                colorScheme="light"
                size="small"
                textCase="title"
                className="w-full"
                onClick={() => setSelectedId(amenity.id)}
              >
                {amenity.shortName || amenity.name}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="amenity-form-heading" className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="amenity-form-heading" className="font-heading text-lg">
            {selected ? selected.name : "Select an amenity"}
          </h3>
          {selected?.hasUnpublishedDraft && <Pill size="xsmall" colorScheme="copper">Unpublished draft</Pill>}
        </div>
        {selected && (
          // COW-151: the shared catalog's lookup metadata. Category decides
          // which collection (Highlights vs The Benefits) owns the record;
          // auto-include is imported Webflow source metadata and never
          // overrides the explicit per-room assignments edited in Room
          // assignments. Availability scope is edited below.
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
            <div className="flex gap-1">
              <dt className="font-medium text-foreground">Category</dt>
              <dd>{selected.categoryName ?? selected.categoryId ?? "Unclassified"}</dd>
            </div>
            <div className="flex gap-1">
              <dt className="font-medium text-foreground">Type</dt>
              <dd>{selected.typeName ?? selected.typeId ?? "—"}</dd>
            </div>
            <div className="flex gap-1" title="Imported Webflow source flag. Room membership is managed explicitly per room in Room assignments.">
              <dt className="font-medium text-foreground">Auto-include in rooms (source)</dt>
              <dd>{selected.autoIncludeInRooms == null
                ? "Unknown"
                : selected.autoIncludeInRooms ? "On" : "Off"}</dd>
            </div>
          </dl>
        )}
        <FormFeedback feedback={feedback} />
        {!selected || !form ? (
          <EmptyPanel message="Choose an amenity on the left to edit its published content." />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                Short name
                <input className="rounded-md border border-border bg-background px-3 py-2"
                  value={form.shortName} onChange={(event) => set("shortName", event.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Icon path
                <input className="rounded-md border border-border bg-background px-3 py-2"
                  placeholder="assets/icons/icons-simple/name.svg"
                  value={form.imagePath ?? ""}
                  onChange={(event) => set("imagePath", event.target.value || null)} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Icon name (used when path is blank)
                <input className="rounded-md border border-border bg-background px-3 py-2"
                  placeholder="name.svg"
                  value={form.imageName ?? ""}
                  onChange={(event) => set("imageName", event.target.value || null)} />
              </label>
              <label className="flex items-center gap-2 self-end text-sm">
                <input type="checkbox" checked={form.active}
                  onChange={(event) => set("active", event.target.checked)} />
                Active (visible on the live site)
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              Short description
              <textarea className="rounded-md border border-border bg-background px-3 py-2" rows={2}
                value={form.shortDescription ?? ""}
                onChange={(event) => set("shortDescription", event.target.value || null)} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Long description
              <textarea className="rounded-md border border-border bg-background px-3 py-2" rows={4}
                value={form.longDescription ?? ""}
                onChange={(event) => set("longDescription", event.target.value || null)} />
            </label>
            <FeatureAssetsPanel key={selected.id} api={api} feature={{
              id:selected.id,isGlobal:selected.isGlobal,locationIds:selected.locationIds,iconId:selected.iconId,
            }} onSaved={onSaved}/>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" colorScheme="lake-forest" size="small" textCase="title"
                isLoading={saving} onClick={() => void saveDraft()}>
                Save draft
              </Button>
              <Button variant="filled" colorScheme="lake-forest" size="small" textCase="title"
                isLoading={saving} disabled={!editorItemId || contentDirty} onClick={() => void publish()}>
                Publish
              </Button>
            </div>
            {revisions.length > 0 && (
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  Revision
                  <select value={rollbackId} onChange={(event) => setRollbackId(event.target.value)}
                    className="rounded-md border border-border bg-background px-3 py-2">
                    {revisions.map((revision) => (
                      <option key={revision.id} value={revision.id}>
                        r{revision.revision}{revision.publishedAt ? " (published)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <Button variant="outline" colorScheme="copper" size="small" textCase="title"
                  isLoading={saving} onClick={() => void rollback()}>
                  Roll back
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
