import type { Env } from "../types/env.ts";
import { propertiesForEnv, propertyByConfig } from "./guest-scope.ts";

const MEWS_TIMEOUT_MS = 12_000;

const locStr = (v: unknown): string | null => {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const map = v as Record<string, unknown>;
    const candidate = map["en-US"] ?? map["en-GB"] ?? map["fr-FR"] ?? Object.values(map)[0];
    return typeof candidate === "string" ? candidate : null;
  }
  return null;
};

function mewsLang(raw: string | null): string {
  if (!raw) return "en-US";
  if (raw.toLowerCase().startsWith("fr")) return "fr-FR";
  return "en-US";
}

function orderedCategoryImageIds(
  categoryId: string,
  assignments: Array<{ CategoryId?: string; ImageId?: string; Ordering?: number }>,
  fallbackIds: string[],
): string[] {
  const matched = assignments
    .filter((item) => item?.CategoryId === categoryId && typeof item.ImageId === "string")
    .sort((a, b) => (Number(a.Ordering) || 0) - (Number(b.Ordering) || 0))
    .map((item) => item.ImageId as string);
  if (matched.length > 0) return matched;
  return fallbackIds;
}

export async function serveMewsHotel(request: Request, env: Env): Promise<Response> {
  if (!env.MEWS_BASE_URL || !env.MEWS_CLIENT || !env.MEWS_HOTEL_ID || !env.MEWS_CONFIG_ID) {
    return new Response(JSON.stringify({ error: "mews_not_configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const lang = mewsLang(new URL(request.url).searchParams.get("lang"));
  const properties = propertiesForEnv(env);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MEWS_TIMEOUT_MS);

  let upstream: Response;
  try {
    upstream = await fetch(
      `${env.MEWS_BASE_URL.replace(/\/$/, "")}/api/distributor/v1/configuration/get`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          Client: env.MEWS_CLIENT,
          Ids: properties.map((p) => p.configId),
          PrimaryId: env.MEWS_CONFIG_ID,
          LanguageCode: lang,
        }),
        signal: controller.signal,
      },
    );
  } catch (error) {
    const code = error instanceof DOMException && error.name === "AbortError"
      ? "mews_timeout"
      : "mews_unreachable";
    return new Response(JSON.stringify({ error: code }), {
      status: 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!upstream.ok) {
    return new Response(JSON.stringify({ error: "config_failed", status: upstream.status }), {
      status: 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  let data: Record<string, any>;
  try {
    data = (await upstream.json()) as Record<string, any>;
  } catch {
    return new Response(JSON.stringify({ error: "config_failed", status: 502 }), {
      status: 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const configs: any[] = Array.isArray(data.Configurations) ? data.Configurations : [];
  const primary =
    configs.find((cfg) => cfg.Id === env.MEWS_CONFIG_ID)?.Enterprise ??
    configs[0]?.Enterprise ??
    {};
  const defaultCurrencyCode =
    (typeof data.CurrencyCode === "string" && data.CurrencyCode) ||
    (typeof primary.DefaultCurrencyCode === "string" && primary.DefaultCurrencyCode) ||
    "USD";

  const roomCategories: any[] = [];
  const productMap = new Map<string, any>();

  for (const cfg of configs) {
    const key = propertyByConfig(env, String(cfg.Id ?? ""))?.key ?? null;
    const ent = cfg.Enterprise ?? {};
    const assignments = Array.isArray(ent.CategoryImageAssignments)
      ? ent.CategoryImageAssignments
      : [];

    for (const c of ent.Categories ?? []) {
      roomCategories.push({
        Id: c.Id,
        Name: c.Name,
        Description: c.Description ?? null,
        ImageIds: orderedCategoryImageIds(
          String(c.Id ?? ""),
          assignments,
          Array.isArray(c.ImageIds) ? c.ImageIds : [],
        ),
        NormalBedCount: c.NormalBedCount ?? 0,
        ExtraBedCount: c.ExtraBedCount ?? 0,
        SpaceType: c.SpaceType ?? "Room",
        Property: key,
      });
    }

    for (const p of ent.Products ?? []) {
      if (!productMap.has(p.Id)) {
        const legacyPrice =
          typeof p.Prices?.[defaultCurrencyCode] === "number"
            ? p.Prices[defaultCurrencyCode]
            : null;
        const absolutePrice =
          p.Pricing?.Discriminator === "Absolute"
            ? p.Pricing?.Value?.[defaultCurrencyCode]?.GrossValue
            : null;
        productMap.set(p.Id, {
          Id: p.Id,
          Name: p.Name,
          Description: p.Description ?? null,
          CategoryId: p.CategoryId ?? null,
          ImageId: p.ImageId ?? null,
          AlwaysIncluded: Boolean(p.AlwaysIncluded),
          Prices: {
            [defaultCurrencyCode]:
              typeof absolutePrice === "number" ? absolutePrice : legacyPrice,
          },
          ChargingMode: p.ChargingMode ?? "",
          Property: key,
        });
      }
    }
  }

  return new Response(
    JSON.stringify({
      ImageBaseUrl: data.ImageBaseUrl ?? "",
      Id: primary.Id ?? env.MEWS_HOTEL_ID,
      Name: primary.Name ?? {},
      Description: primary.Description ?? null,
      DefaultCurrencyCode: defaultCurrencyCode,
      RoomCategories: roomCategories,
      Products: [...productMap.values()],
      PaymentGateway: null,
      TermsAndConditionsUrl: locStr(primary.TermsAndConditionsUrl),
      Properties: properties.map(({ key, label }) => ({ key, label })),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300",
      },
    },
  );
}
