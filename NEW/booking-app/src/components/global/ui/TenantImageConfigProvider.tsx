"use client";

import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_IMAGE_CONFIG, isLoopbackHostname, type ImageConfig } from "@lib/media/imageConfig";
import { ImageConfigProvider } from "./SmartImage";

/** Resolve once at the application boundary, before any image is requested. */
export function TenantImageConfigProvider({ children, scope = "guest" }: {
  children: ReactNode;
  scope?: "guest" | "admin";
}) {
  const [config, setConfig] = useState<ImageConfig | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let mounted = true;
    const local = isLoopbackHostname(window.location.hostname);
    const fallback = { ...DEFAULT_IMAGE_CONFIG, isLocalDev: local };
    const params = new URLSearchParams({ include: "image-config", scope });
    fetch(`/api/engine-options/flags?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Image configuration unavailable");
        const payload = await response.json() as { imageConfig?: ImageConfig };
        if (!payload.imageConfig) throw new Error("Image configuration unavailable");
        if (mounted) setConfig({ ...payload.imageConfig, isLocalDev: local });
      })
      .catch(() => { if (mounted) setConfig(fallback); })
      .finally(() => clearTimeout(timeout));
    return () => {
      mounted = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [scope]);

  if (!config) return <p role="status">Loading image settings…</p>;
  return <ImageConfigProvider config={config}>{children}</ImageConfigProvider>;
}
