"use client";

import * as React from "react";
import { createAdminDashboardApi } from "../../lib/dashboard-api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { Button } from "../ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card.tsx";
import { MediaAssetPicker, type MediaPickerAsset, type PlacementOverrides } from "../media/media-asset-picker.tsx";

type EntityKind = "locations" | "buildings";
type PlacementType = "hero" | "gallery" | "icon";

interface PropertyOption {
  id: string;
  name: string;
  slug?: string | null;
}

interface EditorItem {
  id: string;
  kind: string;
  slug: string;
  status: string;
  currentRevisionId: string | null;
  workingRevisionId: string | null;
}

interface FeatureStory {
  slug: string;
  itemId: string | null;
  revisionId: string | null;
  status: string | null;
  headline: string;
  paragraph: string;
}

interface MediaPlacement {
  mediaAssetId: string;
  placementType: PlacementType;
  displayOrder: number;
  altTextOverride?: string | null;
  captionOverride?: string | null;
  descriptionOverride?: string | null;
  sourceUrl?: string | null;
  filename?: string | null;
  sourceAliases?: Array<{ type: string; value: string }>;
  assetStatus?: string;
}

interface PropertyRecord {
  id: string;
  name: string;
  slug?: string | null;
  locationId?: string | null;
  [key: string]: unknown;
}

interface FieldDefinition {
  key: string;
  label: string;
  type?: "url" | "email" | "tel" | "number";
  multiline?: boolean;
  wide?: boolean;
}

const LOCATION_FIELDS: FieldDefinition[] = [
  { key: "fullName", label: "Full location name" },
  { key: "shortName", label: "Short location name" },
  { key: "addressLine1", label: "Address line 1" },
  { key: "addressLine2", label: "Address line 2" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "postalCode", label: "Postal code" },
  { key: "primaryPhone", label: "Primary phone", type: "tel" },
  { key: "frontDeskOperationsEmails", label: "Front desk operations email", type: "email" },
  { key: "reservationsEmail", label: "Reservations email", type: "email" },
  { key: "salesEmail", label: "Sales email", type: "email" },
  { key: "generalEmail", label: "General email", type: "email" },
  { key: "website", label: "Website", type: "url" },
  { key: "instagram", label: "Instagram URL", type: "url" },
  { key: "instagramHandle", label: "Instagram handle" },
  { key: "facebook", label: "Facebook URL", type: "url" },
  { key: "tripadvisorUrl", label: "TripAdvisor URL", type: "url" },
  { key: "youtube", label: "YouTube URL", type: "url" },
  { key: "googleMapsUrl", label: "Google Maps URL", type: "url" },
  { key: "privacyPolicy", label: "Privacy policy URL", type: "url" },
  { key: "termsConditions", label: "Terms and conditions URL", type: "url" },
  { key: "accessibility", label: "Accessibility URL", type: "url" },
  { key: "shortDescription", label: "Short description", multiline: true, wide: true },
  { key: "longDescription", label: "Long description", multiline: true, wide: true },
  { key: "locationDetails", label: "Location details", multiline: true, wide: true },
];

const BUILDING_FIELDS: FieldDefinition[] = [
  { key: "name", label: "Building name" },
  { key: "slug", label: "Slug" },
  { key: "subheadline", label: "Subheadline" },
  { key: "shortDescription", label: "Short description", multiline: true, wide: true },
  { key: "longDescription", label: "Long description", multiline: true, wide: true },
  { key: "featureBenefits", label: "Feature benefits", multiline: true, wide: true },
  { key: "sortOrder", label: "Display order", type: "number" },
];

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";

function asText(value: unknown): string {
  return value == null ? "" : String(value);
}

function toPayloadMedia(placements: MediaPlacement[]) {
  return placements.map((placement) => ({
    mediaAssetId: placement.mediaAssetId,
    placementType: placement.placementType,
    displayOrder: placement.displayOrder,
    altTextOverride: placement.altTextOverride ?? null,
    captionOverride: placement.captionOverride ?? null,
    descriptionOverride: placement.descriptionOverride ?? null,
  }));
}

function Field({
  definition,
  value,
  onChange,
}: {
  definition: FieldDefinition;
  value: unknown;
  onChange: (value: string | number | null) => void;
}) {
  return (
    <label className={"flex min-w-0 flex-col gap-1.5 " + (definition.wide ? "sm:col-span-2" : "")}>
      <span className="text-sm font-medium">{definition.label}</span>
      {definition.multiline ? (
        <textarea
          className={INPUT_CLASS + " min-h-28 resize-y"}
          value={asText(value)}
          onChange={(event) => onChange(event.target.value || null)}
        />
      ) : (
        <input
          className={INPUT_CLASS}
          type={definition.type ?? "text"}
          value={asText(value)}
          onChange={(event) => onChange(
            definition.type === "number"
              ? (event.target.value === "" ? null : Number(event.target.value))
              : (event.target.value || null)
          )}
        />
      )}
    </label>
  );
}

function PlacementGroup({
  api,
  locationId,
  placementType,
  title,
  placements,
  maxCount,
  onChange,
}: {
  api: ReturnType<typeof createAdminDashboardApi>;
  locationId: string;
  placementType: PlacementType;
  title: string;
  placements: MediaPlacement[];
  maxCount: number;
  onChange: (next: MediaPlacement[]) => void;
}) {
  const ordered = [...placements].sort((a, b) => a.displayOrder - b.displayOrder);
  const [selectionError, setSelectionError] = React.useState<string | null>(null);
  const add = (asset: MediaPickerAsset, overrides?: PlacementOverrides) => {
    if (ordered.some((placement) => placement.mediaAssetId === asset.id)) {
      setSelectionError("This asset is already assigned to this placement role.");
      return;
    }
    setSelectionError(null);
    const next = [...ordered, {
      mediaAssetId: asset.id,
      placementType,
      displayOrder: ordered.length,
      altTextOverride: overrides?.altTextOverride ?? null,
      captionOverride: overrides?.captionOverride ?? null,
      descriptionOverride: overrides?.descriptionOverride ?? null,
      sourceUrl: asset.sourceUrl,
      filename: asset.filename,
      assetStatus: asset.status,
    }];
    onChange(next.map((item, index) => ({ ...item, displayOrder: index })));
  };
  const update = (index: number, asset: MediaPickerAsset, overrides?: PlacementOverrides) => {
    if (ordered.some((placement, current) => current !== index && placement.mediaAssetId === asset.id)) {
      setSelectionError("This asset is already assigned to this placement role.");
      return;
    }
    setSelectionError(null);
    const overrideValue = (key: keyof PlacementOverrides, current: string | null | undefined) =>
      overrides && Object.prototype.hasOwnProperty.call(overrides, key)
        ? (overrides[key] as string | null | undefined) ?? null
        : current ?? null;
    onChange(ordered.map((item, current) => current === index ? {
      ...item,
      mediaAssetId: asset.id,
      sourceUrl: asset.sourceUrl,
      filename: asset.filename,
      assetStatus: asset.status,
      altTextOverride: overrideValue("altTextOverride", item.altTextOverride),
      captionOverride: overrideValue("captionOverride", item.captionOverride),
      descriptionOverride: overrideValue("descriptionOverride", item.descriptionOverride),
      displayOrder: index,
    } : item));
  };
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= ordered.length) return;
    const next = [...ordered];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next.map((item, order) => ({ ...item, displayOrder: order })));
  };

  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            {ordered.length} selected · original source URL and aliases stay in the Media Library.
          </p>
        </div>
        {ordered.length < maxCount && (
          <MediaAssetPicker
            api={api}
            locationId={locationId}
            kind="image"
            title={"Select " + title}
            showPlacementOverrides
            onSelect={add}
            trigger={<Button type="button" size="sm" variant="outline">Add media</Button>}
          />
        )}
      </div>
      {selectionError && <p role="alert" className="text-xs text-destructive">{selectionError}</p>}
      {ordered.length === 0 ? (
        <p className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">No media assigned.</p>
      ) : (
        <div className="space-y-2">
          {ordered.map((placement, index) => (
            <div key={placement.mediaAssetId} className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3">
              <div className="h-16 w-20 shrink-0 overflow-hidden rounded bg-muted">
                {placement.sourceUrl ? (
                  <img src={placement.sourceUrl} alt={placement.altTextOverride ?? placement.filename ?? title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-[10px] text-muted-foreground">Preview unavailable</div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{placement.filename ?? placement.mediaAssetId}</p>
                <p className="truncate text-xs text-muted-foreground">{placement.sourceUrl ?? "Source URL unavailable"}</p>
                {placement.assetStatus === "retired" && (
                  <p className="text-xs text-destructive">This asset is retired and cannot be republished.</p>
                )}
                <div className="mt-1 flex flex-wrap gap-2">
                  <MediaAssetPicker
                    api={api}
                    value={placement.mediaAssetId}
                    locationId={locationId}
                    kind="image"
                    showPlacementOverrides
                    initialOverrides={{
                      altTextOverride: placement.altTextOverride,
                      captionOverride: placement.captionOverride,
                      descriptionOverride: placement.descriptionOverride,
                      displayOrder: placement.displayOrder,
                    }}
                    onSelect={(asset, overrides) => update(index, asset, overrides)}
                    trigger={<Button type="button" size="sm" variant="outline">Replace</Button>}
                  />
                  <Button type="button" size="sm" variant="ghost" disabled={index === 0} onClick={() => move(index, -1)}>Move up</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={index === ordered.length - 1} onClick={() => move(index, 1)}>Move down</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => onChange(ordered.filter((_, current) => current !== index).map((item, order) => ({ ...item, displayOrder: order })))}>Remove</Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function PropertyEditorialPanel({ entity }: { entity: EntityKind }) {
  const property = useAdminProperty();
  const api = React.useMemo(
    () => createAdminDashboardApi(property.currentProperty.isPortfolio ? {} : { locationId: property.currentPropertyId }),
    [property.currentProperty.id, property.currentPropertyId, property.currentProperty.isPortfolio],
  );
  const [locations, setLocations] = React.useState<PropertyOption[]>([]);
  const [buildings, setBuildings] = React.useState<PropertyOption[]>([]);
  const [selectedLocationId, setSelectedLocationId] = React.useState(
    property.currentProperty.isPortfolio ? "" : property.currentPropertyId,
  );
  const [selectedBuildingId, setSelectedBuildingId] = React.useState("");
  const [payload, setPayload] = React.useState<Record<string, unknown>>({});
  const [placements, setPlacements] = React.useState<MediaPlacement[]>([]);
  const [item, setItem] = React.useState<EditorItem | null>(null);
  const [revisionId, setRevisionId] = React.useState<string | null>(null);
  const [features, setFeatures] = React.useState<FeatureStory[]>([1, 2, 3].map((n) => ({
    slug: "feature-" + n, itemId: null, revisionId: null, status: null, headline: "", paragraph: "",
  })));
  const [featuresDirty, setFeaturesDirty] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const loadSequence = React.useRef(0);

  React.useEffect(() => {
    const nextLocationId = property.currentProperty.isPortfolio ? "" : property.currentPropertyId;
    setSelectedLocationId((current) => current === nextLocationId ? current : nextLocationId);
    setSelectedBuildingId("");
    setPayload({});
    setPlacements([]);
    setItem(null);
    setRevisionId(null);
    setFeatures([1, 2, 3].map((n) => ({
      slug: "feature-" + n, itemId: null, revisionId: null, status: null, headline: "", paragraph: "",
    })));
    setDirty(false);
    setFeaturesDirty(false);
  }, [property.currentPropertyId, property.currentProperty.isPortfolio]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const loadReferences = async () => {
      try {
        if (property.currentProperty.isPortfolio) {
          const all = await api.get<{ domains?: { locations?: PropertyOption[]; buildings?: PropertyOption[] } }>(
            "/api/admin/references", {},
          );
          const scoped = selectedLocationId
            ? await api.get<{ domains?: { locations?: PropertyOption[]; buildings?: PropertyOption[] } }>(
                "/api/admin/references", { location: selectedLocationId },
              )
            : all;
          if (!active) return;
          setLocations(all.domains?.locations ?? []);
          setBuildings(scoped.domains?.buildings ?? []);
          if (!selectedLocationId && all.domains?.locations?.length) {
            setSelectedLocationId(all.domains.locations[0].id);
          }
          setSelectedBuildingId((current) => {
            const available = scoped.domains?.buildings ?? [];
            return available.some((building) => building.id === current) ? current : available[0]?.id ?? "";
          });
        } else {
          const response = await api.get<{ domains?: { locations?: PropertyOption[]; buildings?: PropertyOption[] } }>(
            "/api/admin/references", selectedLocationId ? { location: selectedLocationId } : {},
          );
          if (!active) return;
          const nextBuildings = response.domains?.buildings ?? [];
          setLocations(response.domains?.locations ?? []);
          setBuildings(nextBuildings);
          setSelectedBuildingId((current) =>
            nextBuildings.some((building) => building.id === current) ? current : nextBuildings[0]?.id ?? "",
          );
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load property references.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadReferences();
    return () => { active = false; };
  }, [api, entity, selectedLocationId, property.currentProperty.isPortfolio]);

  const selectedTargetId = entity === "locations" ? selectedLocationId : selectedBuildingId;

  const loadRecord = React.useCallback(async () => {
    const requestId = ++loadSequence.current;
    if (!selectedTargetId || !selectedLocationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const endpoint = "/api/admin/property-editor/" + entity + "/" + encodeURIComponent(selectedTargetId);
      const detail = await api.get<{
        record: PropertyRecord;
        mediaPlacements: MediaPlacement[];
        linkedFeatureItemIds?: string[];
      }>(endpoint);
      if (requestId !== loadSequence.current) return;
      const list = await api.get<{ items: EditorItem[] }>("/api/content/editor/items", { location: selectedLocationId });
      if (requestId !== loadSequence.current) return;
      const expectedKind = entity === "locations" ? "location_profile" : "building_content";
      const existing = (list.items ?? []).find((candidate) => candidate.kind === expectedKind && candidate.slug === selectedTargetId) ?? null;
      let nextPayload: Record<string, unknown> = detail.record;
      let nextPlacements = Array.isArray(detail.mediaPlacements) ? detail.mediaPlacements : [];
      let nextItem: EditorItem | null = existing;
      let nextRevisionId: string | null = null;
      if (existing) {
        const editor = await api.get<{ item: EditorItem; preview: Record<string, unknown> | null }>(
          "/api/content/editor/items/" + encodeURIComponent(existing.id),
        );
        if (requestId !== loadSequence.current) return;
        nextItem = editor.item;
        nextRevisionId = editor.item.workingRevisionId ?? editor.item.currentRevisionId;
        if (editor.preview) nextPayload = { ...detail.record, ...editor.preview };
        const byAsset = new Map(nextPlacements.map((placement) => [placement.mediaAssetId, placement]));
        const payloadPlacements = Array.isArray(editor.preview?.mediaPlacements)
          ? editor.preview.mediaPlacements as MediaPlacement[]
          : nextPlacements;
        nextPlacements = payloadPlacements.map((placement) => ({
          ...byAsset.get(placement.mediaAssetId),
          ...placement,
          sourceUrl: byAsset.get(placement.mediaAssetId)?.sourceUrl ?? placement.sourceUrl ?? null,
          filename: byAsset.get(placement.mediaAssetId)?.filename ?? placement.filename ?? null,
          sourceAliases: byAsset.get(placement.mediaAssetId)?.sourceAliases ?? [],
        }));
      }
      if (entity === "locations") {
        const linkedFeatureIds = new Set(detail.linkedFeatureItemIds ?? []);
        const featureItems = (list.items ?? []).filter((candidate) =>
          candidate.kind === "location_feature" && (
            linkedFeatureIds.has(candidate.id) || candidate.status === "draft" ||
            candidate.workingRevisionId !== candidate.currentRevisionId
          ),
        );
        const nextFeatures = await Promise.all([1, 2, 3].map(async (position): Promise<FeatureStory> => {
          const slug = "feature-" + position;
          const summary = featureItems.find((candidate) => candidate.slug === slug);
          if (!summary) {
            return { slug, itemId: null, revisionId: null, status: null, headline: "", paragraph: "" };
          }
          const featureEditor = await api.get<{ item: EditorItem; preview: Record<string, unknown> | null }>(
            "/api/content/editor/items/" + encodeURIComponent(summary.id),
          );
          if (requestId !== loadSequence.current) return {
            slug, itemId: null, revisionId: null, status: null, headline: "", paragraph: "",
          };
          return {
            slug,
            itemId: summary.id,
            revisionId: featureEditor.item.workingRevisionId ?? featureEditor.item.currentRevisionId,
            status: featureEditor.item.status,
            headline: asText(featureEditor.preview?.headline),
            paragraph: asText(featureEditor.preview?.paragraph),
          };
        }));
        setFeatures(nextFeatures);
      } else {
        setFeatures([1, 2, 3].map((n) => ({
          slug: "feature-" + n, itemId: null, revisionId: null, status: null, headline: "", paragraph: "",
        })));
      }
      if (requestId !== loadSequence.current) return;
      setFeaturesDirty(false);
      setPayload(nextPayload);
      setPlacements(nextPlacements);
      setItem(nextItem);
      setRevisionId(nextRevisionId);
      setDirty(false);
    } catch (cause) {
      if (requestId === loadSequence.current) {
        setError(cause instanceof Error ? cause.message : "Unable to load the selected record.");
      }
    } finally {
      if (requestId === loadSequence.current) setLoading(false);
    }
  }, [api, entity, selectedLocationId, selectedTargetId]);

  React.useEffect(() => {
    void loadRecord();
    return () => { loadSequence.current += 1; };
  }, [loadRecord]);

  const updateField = (key: string, value: string | number | null) => {
    setPayload((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const updateFeature = (index: number, field: "headline" | "paragraph", value: string) => {
    setFeatures((current) => current.map((feature, currentIndex) =>
      currentIndex === index ? { ...feature, [field]: value } : feature,
    ));
    setFeaturesDirty(true);
  };

  const persistFeatureDrafts = async (): Promise<FeatureStory[]> => {
    if (entity !== "locations") return [];
    const nextFeatures = [...features];
    for (let index = 0; index < nextFeatures.length; index += 1) {
      const feature = nextFeatures[index];
      const hasContent = Boolean(feature.headline.trim() || feature.paragraph.trim());
      if (!hasContent && !feature.itemId) continue;
      const document = { headline: feature.headline, paragraph: feature.paragraph, displayOrder: index + 1 };
      if (feature.itemId) {
        if (!feature.revisionId) throw new Error(`Feature ${index + 1} has no working revision and must be repaired before it can be saved.`);
        if (featuresDirty) {
          const saved = await api.saveEditorDraft<{ id: string; revisionId: string }>(
            feature.itemId,
            { payload: document, expectedRevisionId: feature.revisionId },
          );
          nextFeatures[index] = { ...feature, revisionId: saved.revisionId, status: "draft" };
          setFeatures([...nextFeatures]);
        }
      } else if (hasContent) {
        const created = await api.createEditorItem<{ id: string; revisionId: string }>({
          kind: "location_feature",
          slug: feature.slug,
          locationId: selectedLocationId,
          groupName: "Locations",
          portalName: "Feature " + (index + 1),
          payload: document,
        });
        nextFeatures[index] = {
          ...feature,
          itemId: created.id,
          revisionId: created.revisionId,
          status: "draft",
        };
        setFeatures([...nextFeatures]);
      }
    }
    setFeatures(nextFeatures);
    setFeaturesDirty(false);
    return nextFeatures;
  };

  const updatePlacements = (type: PlacementType, next: MediaPlacement[]) => {
    setPlacements((current) => [
      ...current.filter((placement) => placement.placementType !== type),
      ...next,
    ]);
    setDirty(true);
  };

  const buildPayload = () => {
    const fields = entity === "locations" ? LOCATION_FIELDS : BUILDING_FIELDS;
    const result: Record<string, unknown> = {};
    for (const field of fields) result[field.key] = payload[field.key] ?? null;
    if (entity === "buildings") {
      result.status = "draft";
      if (result.sortOrder === null) delete result.sortOrder;
    }
    result.mediaPlacements = toPayloadMedia(placements);
    return result;
  };

  const confirmSelectionChange = () => {
    if ((dirty || featuresDirty) && !window.confirm("Discard unsaved changes before switching records?")) return false;
    setPayload({});
    setPlacements([]);
    setItem(null);
    setRevisionId(null);
    setFeatures([1, 2, 3].map((n) => ({
      slug: "feature-" + n, itemId: null, revisionId: null, status: null, headline: "", paragraph: "",
    })));
    setDirty(false);
    setFeaturesDirty(false);
    return true;
  };

  const persistDraft = async (): Promise<{ itemId: string; revisionId: string }> => {
    const document = buildPayload();
    if (item) {
      if (!revisionId) throw new Error("This editorial item has no working revision and must be repaired before it can be saved.");
      const saved = await api.saveEditorDraft<{ id: string; revisionId: string }>(
        item.id,
        { payload: document, expectedRevisionId: revisionId },
      );
      setRevisionId(saved.revisionId);
      setItem({ ...item, workingRevisionId: saved.revisionId });
      setDirty(false);
      return { itemId: item.id, revisionId: saved.revisionId };
    }
    const kind = entity === "locations" ? "location_profile" : "building_content";
    const created = await api.createEditorItem<{ id: string; revisionId: string }>({
      kind,
      slug: selectedTargetId,
      locationId: selectedLocationId,
      entityLink: entity === "locations"
        ? { locationId: selectedLocationId }
        : { buildingId: selectedBuildingId },
      groupName: entity === "locations" ? "Locations" : "Buildings",
      portalName: entity === "locations"
        ? (locations.find((location) => location.id === selectedLocationId)?.name ?? "Location")
        : (buildings.find((building) => building.id === selectedBuildingId)?.name ?? "Building"),
      payload: document,
    });
    const nextItem: EditorItem = {
      id: created.id,
      kind,
      slug: selectedTargetId,
      status: "draft",
      currentRevisionId: null,
      workingRevisionId: created.revisionId,
    };
    setItem(nextItem);
    setRevisionId(created.revisionId);
    setDirty(false);
    return { itemId: created.id, revisionId: created.revisionId };
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (!item || dirty || !revisionId) await persistDraft();
      if (entity === "locations") await persistFeatureDrafts();
      setMessage("Draft saved. Guest-facing content is unchanged until publication.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the draft.");
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      let itemId = item?.id;
      if (!itemId || dirty || !revisionId) itemId = (await persistDraft()).itemId;
      if (!itemId) throw new Error("The editorial item could not be created.");
      if (entity === "locations") {
        const savedFeatures = featuresDirty ? await persistFeatureDrafts() : features;
        const featureItemIds = savedFeatures
          .filter((feature) => feature.itemId && (feature.headline.trim() || feature.paragraph.trim()))
          .map((feature) => feature.itemId as string);
        await api.post(
          "/api/admin/property-editor/locations/" + encodeURIComponent(selectedLocationId) + "/publish",
          { parentItemId: itemId, featureItemIds },
        );
      } else {
        await api.publishEditorItem(itemId);
      }
      setMessage("Published. The canonical record, feature stories and guest snapshot have been refreshed.");
      await loadRecord();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to publish the selected record.");
    } finally {
      setSaving(false);
    }
  };


  const fields = entity === "locations" ? LOCATION_FIELDS : BUILDING_FIELDS;
  const hero = placements.filter((placement) => placement.placementType === "hero");
  const gallery = placements.filter((placement) => placement.placementType === "gallery");
  const icons = placements.filter((placement) => placement.placementType === "icon");
  const locationName = locations.find((location) => location.id === selectedLocationId)?.name ?? selectedLocationId;
  const targetName = entity === "locations"
    ? locationName
    : buildings.find((building) => building.id === selectedBuildingId)?.name ?? selectedBuildingId;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">{entity === "locations" ? "Locations" : "Buildings"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {entity === "locations"
            ? "Property profiles, feature stories, and canonical location media."
            : "Property-scoped building details and canonical building media."}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{entity === "locations" ? "Location profile" : "Building editor"}</CardTitle>
          <CardDescription>
            Structured records are property-scoped. Changes remain drafts until explicitly published.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Property</span>
            <select
              className={INPUT_CLASS}
              value={selectedLocationId}
              disabled={!property.currentProperty.isPortfolio || locations.length <= 1}
              onChange={(event) => {
                if (!confirmSelectionChange()) return;
                setSelectedLocationId(event.target.value);
                setSelectedBuildingId("");
              }}
            >
              {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
          </label>
          {entity === "buildings" && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Building</span>
              <select className={INPUT_CLASS} value={selectedBuildingId} onChange={(event) => {
                if (confirmSelectionChange()) setSelectedBuildingId(event.target.value);
              }}>
                {buildings.map((building) => <option key={building.id} value={building.id}>{building.name}</option>)}
              </select>
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <span className="text-sm font-medium">{targetName || "Select a record"}</span>
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
              {item?.status ?? "Not yet created"}
            </span>
            {item && <span className="text-xs text-muted-foreground">Revision {revisionId ?? "unavailable"}</span>}
          </div>
        </CardContent>
      </Card>

      {error && <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
      {message && <div role="status" className="rounded-md border border-border bg-muted/30 p-3 text-sm">{message}</div>}

      {loading ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Loading property record…</CardContent></Card>
      ) : !selectedTargetId ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No authorized record is available for this property.</CardContent></Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{entity === "locations" ? "Property details" : "Building details"}</CardTitle>
              <CardDescription>Canonical fields are written through only when the editorial revision is published.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {fields.map((field) => (
                <Field
                  key={field.key}
                  definition={field}
                  value={payload[field.key]}
                  onChange={(value) => updateField(field.key, value)}
                />
              ))}
            </CardContent>
          </Card>

          {entity === "locations" && (
            <Card>
              <CardHeader>
                <CardTitle>Location feature stories</CardTitle>
                <CardDescription>
                  Three property-specific headline and paragraph pairs. Each revision is linked to this location's site-settings feature section; the existing enable switch remains owned by Site Settings.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {features.map((feature, index) => (
                  <div key={feature.slug} className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 sm:col-span-2">
                      <h3 className="text-sm font-semibold">Feature {index + 1}</h3>
                      <span className="text-xs text-muted-foreground">{feature.status ?? "Not created"}</span>
                    </div>
                    <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                      <span className="text-sm font-medium">Headline</span>
                      <input
                        className={INPUT_CLASS}
                        value={feature.headline}
                        maxLength={200}
                        onChange={(event) => updateFeature(index, "headline", event.target.value)}
                      />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                      <span className="text-sm font-medium">Paragraph</span>
                      <textarea
                        className={INPUT_CLASS + " min-h-24 resize-y"}
                        value={feature.paragraph}
                        maxLength={2000}
                        onChange={(event) => updateFeature(index, "paragraph", event.target.value)}
                      />
                    </label>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Media placements</CardTitle>
              <CardDescription>
                Select existing Media Library assets or register their original Webflow URLs. No image bytes are uploaded or rehosted.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <PlacementGroup
                api={api}
                locationId={selectedLocationId}
                placementType="hero"
                title={entity === "locations" ? "Location hero image" : "Building exterior / hero"}
                placements={hero}
                maxCount={1}
                onChange={(next) => updatePlacements("hero", next)}
              />
              {entity === "buildings" && (
                <PlacementGroup
                  api={api}
                  locationId={selectedLocationId}
                  placementType="gallery"
                  title="Building gallery"
                  placements={gallery}
                  maxCount={50}
                  onChange={(next) => updatePlacements("gallery", next)}
                />
              )}
              <PlacementGroup
                api={api}
                locationId={selectedLocationId}
                placementType="icon"
                title={entity === "locations" ? "Location feature icons" : "Building icon"}
                placements={icons}
                maxCount={entity === "locations" ? 3 : 1}
                onChange={(next) => updatePlacements("icon", next)}
              />
            </CardContent>
          </Card>

          <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
            <p className="text-xs text-muted-foreground">
              {dirty || featuresDirty ? "Unsaved changes" : "All changes saved"} · {placements.length} media placement(s)
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={saving || (!dirty && !featuresDirty)} onClick={handleSave}>
                {saving ? "Saving…" : "Save draft"}
              </Button>
              <Button type="button" disabled={saving} onClick={handlePublish}>
                {saving ? "Publishing…" : "Publish"}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
