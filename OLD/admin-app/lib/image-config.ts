import { headers } from "next/headers";
import { DEFAULT_IMAGE_CONFIG, type ImageConfig } from "@/lib/imageConfig";
import { assertionFromHeaders, type AdminSession } from "./auth.ts";
import { proxyDashboardRequest } from "./api-proxy.ts";
import { isLocalPreviewEnabled } from "./preview-auth.ts";

/** Resolve the verified tenant's configuration on the server before rendering images. */
export async function getAdminImageConfig(session: AdminSession): Promise<ImageConfig> {
  const preview = isLocalPreviewEnabled();
  const fallback = { ...DEFAULT_IMAGE_CONFIG, isLocalDev: preview };
  try {
    const assertion = preview ? "" : assertionFromHeaders(await headers());
    if (assertion === null) return fallback;
    const url = new URL("https://admin.invalid/api/engine-options/flags");
    url.search = new URLSearchParams({ include: "image-config", scope: "admin", tenant: session.tenantId }).toString();
    const response = await proxyDashboardRequest(new Request(url), assertion);
    if (!response.ok) return fallback;
    const payload = await response.json() as { imageConfig?: ImageConfig };
    return payload.imageConfig ? { ...payload.imageConfig, isLocalDev: preview } : fallback;
  } catch {
    return fallback;
  }
}
