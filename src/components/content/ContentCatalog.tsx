// Domain-agnostic reusable catalog: renders a group-card index -> selected
// group's subgroup cards -> slot-bound fields from metadata/props only. It
// never inspects copy keys or Wordsmith group names; callers supply the write
// handler and optional icon selector.
import { useEffect, useState, type ReactNode } from "react";
import type {
  ContentCatalogCard,
  ContentCatalogField,
  ContentCatalogGroup,
  ContentCatalogScope,
  ContentCatalogWrite,
} from "../../types/content-catalog.ts";

const sourceLabel = {
  system: "System default",
  tenant: "Tenant override",
  property: "Property override",
} as const;

const SLOT_CLASS: Record<string, string> = {
  icon: "rounded-md border border-dashed border-border p-2",
  headline: "rounded-md border border-border/60 p-2",
  subheadline: "rounded-md border border-border/60 p-2",
  body: "rounded-md border border-border/60 p-2",
};

function displayText(value: string | null): string {
  return value === null ? "—" : value === "" ? "(empty override)" : value;
}

export interface ContentCatalogIconSelectorProps {
  field: ContentCatalogField;
  scope: ContentCatalogScope;
  value: string;
  label: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

export interface ContentCatalogProps {
  groups: ContentCatalogGroup[];
  /** Active property, or null when editing tenant scope only. */
  locationId: string | null;
  locationName: string | null;
  onWrite: (input: ContentCatalogWrite) => Promise<string | void>;
  renderIconSelector?: (props: ContentCatalogIconSelectorProps) => ReactNode;
  /** Disable writes while a property selection/data load is in flight. */
  disabled?: boolean;
}

function FieldEditor({
  field,
  locationId,
  locationName,
  onWrite,
  renderIconSelector,
  disabled = false,
}: {
  field: ContentCatalogField;
  locationId: string | null;
  locationName: string | null;
  onWrite: ContentCatalogProps["onWrite"];
  renderIconSelector?: ContentCatalogProps["renderIconSelector"];
  disabled?: boolean;
}) {
  const isText = field.valueType === "text";
  const [tenantValue, setTenantValue] = useState(field.savedOverride.tenant.value);
  const [propertyValue, setPropertyValue] = useState(field.savedOverride.property.value);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const locked = busy || disabled;

  // Reset drafts on identity, location or saved-value changes so a property
  // switch cannot retain unsaved input from the previous property.
  useEffect(() => {
    setTenantValue(field.savedOverride.tenant.value);
    setPropertyValue(field.savedOverride.property.value);
    setStatus("");
  }, [
    field.id,
    locationId,
    field.savedOverride.tenant.value,
    field.savedOverride.property.value,
  ]);

  async function write(scope: ContentCatalogScope, kind: "save" | "inherit") {
    if (disabled) return;
    const value = scope === "tenant" ? tenantValue : propertyValue;
    if (kind === "save" && !isText && !value) {
      setStatus("Select an icon first.");
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      const message = await onWrite({ field, scope, kind, value });
      setStatus(message ?? (kind === "inherit" ? "Override cleared; value inherits." : "Saved."));
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function textControl(
    scope: ContentCatalogScope,
    value: string,
    onChange: (next: string) => void,
  ) {
    const label = `${field.label} ${scope} override`;
    const counter = field.maxCharacters != null ? (
      <p className={`text-right text-xs ${value.length > field.maxCharacters ? "text-destructive" : "text-muted-foreground"}`}>
        {value.length}/{field.maxCharacters}
      </p>
    ) : null;
    if (field.singleLine) {
      return (
        <div className="space-y-1">
          <input
            className="oc-input w-full"
            aria-label={label}
            type="text"
            placeholder={field.placeholder}
            maxLength={field.maxCharacters ?? undefined}
            value={value}
            disabled={locked}
            onChange={(event) => onChange(event.target.value.replace(/[\r\n]/g, " "))}
          />
          {counter}
        </div>
      );
    }
    return (
      <div className="space-y-1">
        <textarea
          className="oc-input w-full"
          aria-label={label}
          rows={3}
          placeholder={field.placeholder}
          maxLength={field.maxCharacters ?? undefined}
          value={value}
          disabled={locked}
          onChange={(event) => onChange(event.target.value)}
        />
        {counter}
      </div>
    );
  }

  function iconControl(
    scope: ContentCatalogScope,
    value: string,
    onChange: (next: string) => void,
  ) {
    const label = `${field.label} ${scope} icon`;
    if (renderIconSelector) {
      return renderIconSelector({ field, scope, value, label, disabled: locked, onChange });
    }
    return (
      <input
        className="oc-input w-full"
        aria-label={label}
        type="text"
        placeholder={field.defaultIconPath ?? field.placeholder}
        value={value}
        disabled={locked}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <div className="space-y-2 rounded-md border border-border p-3" data-content-field-id={field.id} data-content-slot={field.slot ?? ""}>
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-sm font-semibold" title={field.tooltip ?? undefined}>{field.label}</h5>
          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            {field.valueType}
          </span>
        </div>
        {field.tooltip && <p className="text-xs text-muted-foreground">{field.tooltip}</p>}
        <p className="text-[11px] text-muted-foreground">
          <code>{field.id}</code>
          {field.slot ? ` · ${field.slot}` : ""}
        </p>
      </header>

      <div className="rounded-md border border-border bg-muted/20 p-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Effective</span>
          <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
            {sourceLabel[field.effective.source]}
          </span>
        </div>
        {isText ? (
          <p className="mt-1 break-words">{displayText(field.effective.text)}</p>
        ) : field.effective.iconPath ? (
          <div className="mt-1 flex items-center gap-2">
            <img alt="" src={field.effective.iconPath} className="h-7 w-7 object-contain" />
            <code className="text-[11px]">{field.effective.iconPath}</code>
          </div>
        ) : <p className="mt-1">No icon</p>}
      </div>

      <section className="space-y-2 rounded-md border border-border p-2">
        <h6 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tenant override</h6>
        {isText
          ? textControl("tenant", tenantValue, setTenantValue)
          : iconControl("tenant", tenantValue, setTenantValue)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="oc-input" disabled={locked} onClick={() => void write("tenant", "save")}>Save tenant</button>
          <button type="button" className="oc-input" disabled={locked} onClick={() => void write("tenant", "inherit")}>Clear tenant</button>
        </div>
      </section>

      <section className="space-y-2 rounded-md border border-border p-2">
        <h6 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Property override{locationName ? ` · ${locationName}` : ""}
        </h6>
        {locationId && field.scope.propertyEditable ? (
          <>
            {isText
              ? textControl("property", propertyValue, setPropertyValue)
              : iconControl("property", propertyValue, setPropertyValue)}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="oc-input" disabled={locked} onClick={() => void write("property", "save")}>Save property</button>
              <button type="button" className="oc-input" disabled={locked} onClick={() => void write("property", "inherit")}>Clear property</button>
            </div>
          </>
        ) : locationId ? (
          <p className="text-xs text-muted-foreground">This global definition has no property override.</p>
        ) : (
          <p className="text-xs text-muted-foreground">Select a property to edit property overrides.</p>
        )}
      </section>

      {status && <p role="status" className="text-xs">{status}</p>}
    </div>
  );
}

function slotBindings(card: ContentCatalogCard): Array<{ placement: string; field: ContentCatalogField }> {
  // Read the named slot props explicitly. A slot token change therefore moves
  // the field into a different placement branch, not merely a label change.
  const { headline, subheadline, body, icon, ...rest } = card.slotProps;
  const known: Array<{ placement: string; field: ContentCatalogField | undefined }> = [
    { placement: "headline", field: headline },
    { placement: "subheadline", field: subheadline },
    { placement: "body", field: body },
    { placement: "icon", field: icon },
  ];
  const entries: Array<{ placement: string; field: ContentCatalogField }> = known.flatMap(({ placement, field }) =>
    field ? [{ placement, field }] : []);
  for (const [key, field] of Object.entries(rest)) {
    entries.push({ placement: field.slot ?? (key === field.id ? "unbound" : key), field });
  }
  return entries.sort((a, b) => a.field.sortOrder - b.field.sortOrder || a.placement.localeCompare(b.placement));
}

function SlotPlacement({
  placement,
  field,
  locationId,
  locationName,
  onWrite,
  renderIconSelector,
  disabled,
}: {
  placement: string;
  field: ContentCatalogField;
  locationId: string | null;
  locationName: string | null;
  onWrite: ContentCatalogProps["onWrite"];
  renderIconSelector?: ContentCatalogProps["renderIconSelector"];
  disabled: boolean;
}) {
  return (
    <div
      data-slot-placement={placement}
      data-slot-bound={field.slot === placement ? "true" : "false"}
      className={SLOT_CLASS[placement] ?? "rounded-md border border-border/60 p-2"}
    >
      <FieldEditor
        key={`${locationId ?? "tenant"}:${field.id}:${field.savedOverride.tenant.value}:${field.savedOverride.property.value}:${field.effective.source}:${field.effective.text ?? ""}:${field.effective.iconPath ?? ""}`}
        field={field}
        locationId={locationId}
        locationName={locationName}
        onWrite={onWrite}
        renderIconSelector={renderIconSelector}
        disabled={disabled}
      />
    </div>
  );
}

function GroupDetail({
  group,
  hidden,
  locationId,
  locationName,
  onWrite,
  renderIconSelector,
  disabled,
}: {
  group: ContentCatalogGroup;
  hidden: boolean;
  locationId: string | null;
  locationName: string | null;
  onWrite: ContentCatalogProps["onWrite"];
  renderIconSelector?: ContentCatalogProps["renderIconSelector"];
  disabled: boolean;
}) {
  const fields = group.cards.flatMap((card) => card.fields);
  const textFields = fields.filter((field) => field.valueType === "text");
  const limits = new Set(
    textFields.flatMap((field) => typeof field.maxCharacters === "number" ? [field.maxCharacters] : []),
  );
  const limit =
    textFields.length > 0
    && textFields.every((field) => field.singleLine)
    && limits.size === 1
      ? [...limits][0]
      : null;
  return (
    <section
      data-group-id={group.id}
      aria-label={`${group.title} content`}
      hidden={hidden}
      aria-hidden={hidden || undefined}
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        <h3 className="font-heading text-lg" title={group.description ?? undefined}>{group.title}</h3>
        <span className="text-xs text-muted-foreground">{fields.length} field{fields.length === 1 ? "" : "s"}</span>
        {limit != null && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            Single line · {limit} character limit
          </span>
        )}
      </div>
      {group.description && (
        <p className="text-xs text-muted-foreground">{group.description}</p>
      )}
      {group.cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No content cards are registered in this group.</p>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {group.cards.map((card) => (
            <article key={card.id} className="card space-y-3 p-4" data-subgroup={card.title}>
              <header className="space-y-1">
                <h4 className="font-heading text-base" title={card.description ?? undefined}>{card.title}</h4>
                {card.description && <p className="text-xs text-muted-foreground">{card.description}</p>}
              </header>
              <div className="space-y-3">
                {slotBindings(card).map(({ placement, field }) => (
                  <SlotPlacement
                    key={`${placement}:${field.id}`}
                    placement={placement}
                    field={field}
                    locationId={locationId}
                    locationName={locationName}
                    onWrite={onWrite}
                    renderIconSelector={renderIconSelector}
                    disabled={disabled}
                  />
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function ContentCatalog({
  groups,
  locationId,
  locationName,
  onWrite,
  renderIconSelector,
  disabled = false,
}: ContentCatalogProps) {
  const firstSelectableId = groups.find((group) => group.cards.length > 0)?.id ?? groups[0]?.id ?? null;
  const [selectedGroupId, setSelectedGroupId] = useState(() => firstSelectableId);
  const [visitedGroupIds, setVisitedGroupIds] = useState<ReadonlySet<string>>(
    () => new Set(firstSelectableId ? [firstSelectableId] : []),
  );
  useEffect(() => {
    if (selectedGroupId && groups.some((group) => group.id === selectedGroupId)) return;
    setSelectedGroupId(firstSelectableId);
  }, [groups, selectedGroupId, firstSelectableId]);

  const selectedGroup = groups.find((group) => group.id === selectedGroupId)
    ?? groups.find((group) => group.cards.length > 0)
    ?? groups[0]
    ?? null;
  useEffect(() => {
    if (!selectedGroup) return;
    setVisitedGroupIds((current) =>
      current.has(selectedGroup.id) ? current : new Set([...current, selectedGroup.id]));
  }, [selectedGroup]);

  const detailGroups = groups.filter((group) =>
    group.id === selectedGroup?.id || visitedGroupIds.has(group.id));

  return (
    <div className="space-y-5" data-content-catalog>
      {groups.length > 0 && (
        <nav aria-label="Content groups" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => {
            const active = group.id === selectedGroup?.id;
            const fields = group.cards.flatMap((card) => card.fields);
            return (
              <button
                key={group.id}
                type="button"
                aria-pressed={active}
                data-group-card={group.id}
                onClick={() => setSelectedGroupId(group.id)}
                className={`card min-h-24 space-y-1 p-4 text-left transition ${active ? "border-primary ring-2 ring-primary/30" : "hover:border-primary/50"}`}
              >
                <span className="block font-heading text-base">{group.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {group.cards.length} card{group.cards.length === 1 ? "" : "s"} · {fields.length} field{fields.length === 1 ? "" : "s"}
                </span>
                {group.description && (
                  <span className="block text-xs text-muted-foreground">{group.description}</span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Visited group details stay mounted but hidden so unsaved field drafts survive group switches. */}
      {detailGroups.map((group) => (
        <GroupDetail
          key={group.id}
          group={group}
          hidden={group.id !== selectedGroup?.id}
          locationId={locationId}
          locationName={locationName}
          onWrite={onWrite}
          renderIconSelector={renderIconSelector}
          disabled={disabled}
        />
      ))}
    </div>
  );
}
