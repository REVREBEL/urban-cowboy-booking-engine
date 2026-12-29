/**
 * COW-190 (M3) — typed browser client for the M1 custom theme API.
 *
 * Every call stays on the admin origin; `app/api/[...path]/route.ts` attaches
 * the verified Access assertion and forwards to the booking Worker.
 */
import type {
  ThemeDetail,
  ThemePayload,
  ThemeRevisionSummary,
  ThemeSummary,
} from "../../src/shared/theme-api.ts";

export class ThemeApiError extends Error {
  readonly status: number;
  readonly field: string;

  constructor(status: number, field: string, message: string) {
    super(message);
    this.name = "ThemeApiError";
    this.status = status;
    this.field = field;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // A non-JSON upstream error is still reported with its status.
  }
  if (!response.ok) {
    const body = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const error = body.error;
    const detail = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
    throw new ThemeApiError(
      response.status,
      typeof detail.field === "string" ? detail.field : "request",
      typeof detail.message === "string" ? detail.message : `Theme request failed (${response.status}).`,
    );
  }
  return data as T;
}

function body(value: unknown): string {
  return JSON.stringify(value);
}

export async function listThemes(): Promise<ThemeSummary[]> {
  const result = await request<{ themes: ThemeSummary[] }>("/api/themes");
  return result.themes ?? [];
}

export async function getTheme(id: string): Promise<ThemeDetail> {
  const result = await request<{ theme: ThemeDetail }>(`/api/themes/${encodeURIComponent(id)}`);
  return result.theme;
}

export async function saveThemeDraft(
  id: string,
  payload: ThemePayload,
  note: string,
): Promise<{ theme: ThemeSummary; version: number }> {
  return request(`/api/themes/${encodeURIComponent(id)}/draft`, {
    method: "PUT",
    body: body({ ...payload, note }),
  });
}

export async function discardThemeDraft(id: string): Promise<ThemeSummary> {
  const result = await request<{ theme: ThemeSummary }>(`/api/themes/${encodeURIComponent(id)}/draft`, {
    method: "DELETE",
  });
  return result.theme;
}

export async function publishTheme(id: string): Promise<ThemeSummary> {
  const result = await request<{ theme: ThemeSummary }>(`/api/themes/${encodeURIComponent(id)}/publish`, {
    method: "POST",
  });
  return result.theme;
}

export async function revalidateThemeCss(id: string): Promise<void> {
  await request(`/api/themes/${encodeURIComponent(id)}/revalidate`, { method: "POST" });
}

export interface ThemeRevision extends ThemeRevisionSummary {
  tokens?: ThemePayload;
}

export async function listThemeRevisions(id: string, includeTokens = true): Promise<ThemeRevision[]> {
  const query = includeTokens ? "?include=tokens" : "";
  const result = await request<{ revisions: ThemeRevision[] }>(
    `/api/themes/${encodeURIComponent(id)}/revisions${query}`,
  );
  return result.revisions ?? [];
}

export async function restoreThemeRevision(
  id: string,
  version: number,
  note: string,
): Promise<ThemeSummary & { version: number }> {
  const result = await request<{ theme: ThemeSummary & { version: number } }>(
    `/api/themes/${encodeURIComponent(id)}/rollback`,
    { method: "POST", body: body({ version, note }) },
  );
  return result.theme;
}
