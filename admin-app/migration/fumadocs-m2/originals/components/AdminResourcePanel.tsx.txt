"use client";

export type ResourceField = {
  key: string;
  label: string;
};

export type ResourceRecord = Record<string, string | number | undefined>;

export type ResourceSection = {
  path: string;
  label: string;
  fields: ResourceField[];
};

export const RESOURCE_SECTIONS: Readonly<Record<string, ResourceSection>> = {
  rooms: {
    path: "/rooms",
    label: "rooms",
    fields: [
      { key: "id", label: "ID" },
      { key: "name", label: "Room" },
      { key: "property", label: "Property" },
      { key: "status", label: "Status" },
    ],
  },
  amenities: {
    path: "/amenities",
    label: "amenities",
    fields: [
      { key: "id", label: "ID" },
      { key: "name", label: "Amenity" },
      { key: "category", label: "Category" },
    ],
  },
  events: {
    path: "/events",
    label: "events",
    fields: [
      { key: "id", label: "ID" },
      { key: "name", label: "Event" },
      { key: "date", label: "Date" },
    ],
  },
};

export function displayFields(
  record: ResourceRecord,
  section: ResourceSection,
) {
  return section.fields.map((field) => ({
    label: field.label,
    value: record[field.key] ?? "—",
  }));
}

export function recordLabel(
  record: ResourceRecord,
  section: ResourceSection,
): string {
  const name = record.name;
  return typeof name === "string" && name.length > 0
    ? name
    : `Untitled ${section.label}`;
}

export function recordsFromResponse(
  value: unknown,
  section: ResourceSection,
): ResourceRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is ResourceRecord => typeof item === "object" && item !== null,
  );
}

/** Self-contained preview: no production API or service dependency. */
export function AdminResourcePanel({
  section,
  records = [],
  loading = false,
  error,
}: {
  section: string;
  records?: ResourceRecord[];
  loading?: boolean;
  error?: string;
}) {
  const config = RESOURCE_SECTIONS[section];
  const label = config?.label ?? section;

  if (loading)
    return <p className="text-sm text-(--ap-text-muted)">Loading {label}…</p>;
  if (error)
    return (
      <p role="alert" className="text-sm text-(--ap-text-primary)">
        {error}
      </p>
    );
  if (!config || records.length === 0) {
    return (
      <p className="text-sm text-(--ap-text-muted)">
        No {label} records to preview.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {records.map((record, index) => {
        const fields = displayFields(record, config);
        return (
          <li
            key={String(record.id ?? index)}
            className="rounded-ap-md border border-(--ap-border-subtle) p-3"
          >
            <p className="font-medium text-(--ap-text-primary)">
              {recordLabel(record, config)}
            </p>
            <dl className="grid gap-1 text-xs text-(--ap-text-muted) sm:grid-cols-2">
              {fields.slice(1).map((field) => (
                <div key={field.label} className="flex min-w-0 gap-2">
                  <dt className="shrink-0 font-medium">{field.label}:</dt>
                  <dd className="min-w-0 break-all">{field.value}</dd>
                </div>
              ))}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
