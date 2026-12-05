"use client";

import {
  AdminResourcePanel,
  RESOURCE_SECTIONS,
  type ResourceRecord,
} from "./AdminResourcePanel";

const PANEL_DESCRIPTIONS: Readonly<Record<string, string>> = {
  rooms: "Room photography, galleries and selling points.",
  hotspots: "Interactive hotspot placement on room photography.",
  amenities: "Amenities and their icon assignments.",
  events: "One-time and recurring property events.",
  settings: "Booking engine configuration and integrations.",
};

/** Self-contained preview host using typed fixture data only. */
export function DashboardPanelHost({
  route,
  records = [],
}: {
  route: string;
  records?: ResourceRecord[];
}) {
  if (RESOURCE_SECTIONS[route]) {
    return <AdminResourcePanel section={route} records={records} />;
  }

  return (
    <section className="flex flex-col gap-2 rounded-ap-md border border-(--ap-border-subtle) p-4">
      <h2 className="text-lg font-semibold text-(--ap-text-primary)">
        {route}
      </h2>
      <p className="text-sm text-(--ap-text-muted)">
        {PANEL_DESCRIPTIONS[route] ?? "Administrative preview panel."}
      </p>
    </section>
  );
}
