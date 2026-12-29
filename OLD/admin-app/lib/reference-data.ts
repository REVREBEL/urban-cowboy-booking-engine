import type { DashboardApi } from "../../src/dashboard/api.ts";
import { createScopedReferenceStore, type ScopedReferenceStore } from "./display-resolver.ts";
export async function loadAdminReferences(api: DashboardApi, tenantId: string | null): Promise<ScopedReferenceStore> {
  if (!tenantId) throw new Error("Verified tenant required");
  const data = await api.get<{tenantId: string; domains: Record<string, unknown[]>}>("/api/admin/references");
  if (data.tenantId !== tenantId || !data.domains || typeof data.domains !== "object") throw new Error("Reference scope mismatch");
  const store = createScopedReferenceStore(tenantId);
  // buildings is required for the COW-150 building editor's name-resolved
  // selector. The Worker already returns it scoped like room_types.
  for (const domain of ["locations","room_types","buildings","amenity_feature_categories","amenity_feature_types"]) {
    const rows = data.domains[domain];
    if (!Array.isArray(rows)) continue;
    const verified = rows.flatMap(row => {
      if (!row || typeof row !== "object") return [];
      const r = row as Record<string, unknown>;
      if (r.tenant_id !== tenantId || typeof r.id !== "string" || typeof r.name !== "string" || !r.name.trim()) return [];
      return [{domain,id:r.id,name:r.name,tenantId,metadata:{active:r.active}}];
    });
    store.records[domain] = createScopedReferenceStore(tenantId,verified).records[domain] ?? Object.create(null);
  }
  return store;
}
