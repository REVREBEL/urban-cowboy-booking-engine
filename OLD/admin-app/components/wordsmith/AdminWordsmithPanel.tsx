"use client";

import { WordsmithPanel } from "../../../src/dashboard/WordsmithPanel.tsx";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { mapAppCopyCatalog } from "../../lib/app-copy-mapper.ts";

/**
 * Active Admin Portal Wordsmith route consumer. The shared panel owns the
 * editor behavior; the Admin Portal supplies its app-copy mapper explicitly.
 */
export function AdminWordsmithPanel({ api }: { api: DashboardApi }) {
  return <WordsmithPanel api={api} mapCatalog={mapAppCopyCatalog} />;
}
