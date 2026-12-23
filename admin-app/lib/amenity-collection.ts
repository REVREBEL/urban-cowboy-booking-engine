import type { DashboardApi } from "../../src/dashboard/api.ts";

export interface CollectionScope {
  readonly slug: string;
  readonly label: string;
  readonly filterCategories: readonly string[];
}

/** Scope catalog reads and creation without changing the legacy API for other panels. */
export function scopeAmenityApi(rawApi: DashboardApi, collectionScope: CollectionScope): DashboardApi {
  const allowedCategories = collectionScope.filterCategories.map((c) =>
    c.trim().toLowerCase(),
  );

  return {
    ...rawApi,
    async getAdminAmenities<T>() {
      const items = await rawApi.getAdminAmenities<T>();
      // Strict category filtering: fail closed if category metadata is missing or unclassified
      return items.filter((item: unknown) => {
        const record = item as Record<string, unknown>;
        const category = record?.categoryId ?? record?.category_id;
        if (typeof category !== "string" || !category.trim()) return false;
        return allowedCategories.includes(category.trim().toLowerCase());
      });
    },
    async post<R>(path: string, body: unknown): Promise<R> {
      let payload = body;
      // Enforce permitted category on feature creation within collection scope without silent conversion
      if (path.startsWith("/api/admin/amenities-features") && path.split("?")[0] === "/api/admin/amenities-features") {
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid category: feature payload must be an object");
        const record = payload as Record<string, unknown>;
        const rawCat =
          typeof record.categoryId === "string"
            ? record.categoryId.trim().toLowerCase()
            : "";
        if (!rawCat || !allowedCategories.includes(rawCat)) {
          throw new Error(
            `Invalid category "${record.categoryId}". Permitted categories for ${collectionScope.label}: [${collectionScope.filterCategories.join(", ")}]`,
          );
        }
        payload = { ...record, categoryId: rawCat };
      }
      return rawApi.post<R>(path, payload);
    },
  };
}
