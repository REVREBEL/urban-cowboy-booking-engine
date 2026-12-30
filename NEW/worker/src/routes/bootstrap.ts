import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import {
  serveEngineOptionFlags,
  serveIconSvg,
  serveLocations,
  serveSiteSettings,
  serveStudioConfig,
} from "../lib/content-reads.ts";
import { serveMewsHotel } from "../lib/mews-hotel.ts";
import { serveThemeCss } from "../lib/theme-css.ts";
import type { WorkerEnv } from "../types/env.ts";

type BootstrapContext = Context<WorkerEnv>;

const errorSchema = z.object({ error: z.string() });
const response = (schema: z.ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

/** Explicit list of routes implemented in the migrated Worker (Slice 01). */
export const MIGRATED_BOOTSTRAP_ROUTES = [
  { method: "GET", path: "/api/theme.css", openapiPath: "/api/theme.css" },
  { method: "GET", path: "/api/icons/:id.svg", openapiPath: "/api/icons/{iconId}.svg" },
  { method: "GET", path: "/api/engine-options/flags", openapiPath: "/api/engine-options/flags" },
  { method: "GET", path: "/api/content/site-settings", openapiPath: "/api/content/site-settings" },
  { method: "GET", path: "/api/content/locations", openapiPath: "/api/content/locations" },
  { method: "GET", path: "/api/studio/config", openapiPath: "/api/studio/config" },
  { method: "GET", path: "/api/mews/hotel", openapiPath: "/api/mews/hotel" },
] as const;

class ThemeCssRoute extends OpenAPIRoute {
  schema = {
    summary: "Serve published tenant theme CSS",
    security: [],
    responses: {
      200: { description: "CSS stylesheet", content: { "text/css": { schema: z.string() } } },
      304: { description: "Not modified" },
      400: response(errorSchema, "Invalid request hostname"),
      404: response(errorSchema, "Hostname or theme not found"),
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    return serveThemeCss(c.req.raw, c.env);
  }
}

class IconSvgRoute extends OpenAPIRoute {
  schema = {
    summary: "Serve sanitized SVG icon from D1 registry",
    security: [],
    request: {
      params: z.object({ id: z.string().regex(/^[0-9a-f-]+$/i) }),
      query: z.object({
        v: z.string().optional(),
        location: z.string().optional(),
        adminPreview: z.string().optional(),
      }),
    },
    responses: {
      200: { description: "SVG asset", content: { "image/svg+xml": { schema: z.string() } } },
      304: { description: "Not modified" },
      404: { description: "Icon not found or out of scope" },
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    const match = new URL(c.req.raw.url).pathname.match(/^\/api\/icons\/([0-9a-f-]+)\.svg$/i);
    if (!match) return c.json({ error: "not_found" }, 404);
    return serveIconSvg(c.req.raw, c.env, match[1]);
  }
}

class EngineOptionFlagsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read guest engine option flags and image configuration",
    security: [],
    request: {
      query: z.object({
        include: z.string().optional(),
        scope: z.enum(["guest", "admin"]).optional(),
      }),
    },
    responses: {
      200: response(
        z.object({
          rateCardsEnabled: z.boolean(),
          rateCardsConfigured: z.boolean(),
          rateCardsState: z.enum(["enabled", "disabled", "unconfigured"]),
          imageConfig: z.record(z.string(), z.unknown()).optional(),
        }),
        "Resolved flags",
      ),
      401: response(errorSchema, "Admin scope requires Cloudflare Access"),
      503: response(errorSchema, "D1 binding or image configuration unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    return serveEngineOptionFlags(c.req.raw, c.env);
  }
}

class SiteSettingsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published guest site settings",
    security: [],
    responses: {
      200: response(
        z.object({
          source: z.literal("d1"),
          itemId: z.string(),
          settings: z.record(z.string(), z.unknown()),
        }),
        "Published site settings",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 binding unavailable or content incomplete"),
    },
  };
  handle(c: BootstrapContext) {
    return serveSiteSettings(c.req.raw, c.env);
  }
}

class LocationsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published guest location content",
    security: [],
    request: {
      query: z.object({
        property: z.string().optional(),
        cmsVersion: z.string().optional(),
      }),
    },
    responses: {
      200: response(
        z.object({
          locations: z.record(z.string(), z.unknown()),
          generatedAt: z.string(),
          stale: z.boolean(),
        }),
        "Published locations",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 binding unavailable or content incomplete"),
    },
  };
  handle(c: BootstrapContext) {
    return serveLocations(c.req.raw, c.env);
  }
}

class StudioConfigRoute extends OpenAPIRoute {
  schema = {
    summary: "Read Booking Studio feature configuration",
    security: [],
    request: {
      query: z.object({ property: z.string().optional() }),
    },
    responses: {
      200: response(
        z.object({
          enabled: z.boolean(),
          property: z.string(),
          demoLayout: z.enum(["card", "photo"]),
        }),
        "Studio config",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 binding unavailable or content incomplete"),
    },
  };
  handle(c: BootstrapContext) {
    return serveStudioConfig(c.req.raw, c.env);
  }
}

class MewsHotelRoute extends OpenAPIRoute {
  schema = {
    summary: "Read Mews hotel configuration",
    security: [],
    request: {
      query: z.object({ lang: z.string().optional() }),
    },
    responses: {
      200: response(z.record(z.string(), z.unknown()), "Hotel configuration"),
      502: response(errorSchema, "Mews upstream error"),
      503: response(errorSchema, "Mews binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    return serveMewsHotel(c.req.raw, c.env);
  }
}

const app = new Hono<WorkerEnv>({ strict: false });

export const bootstrapOpenApi = fromHono(app, {
  openapiVersion: "3.1",
  docs_url: null,
  redoc_url: null,
  openapi_url: null,
  schema: { info: { title: "Urban Cowboy Booking Engine API (Slice 01 Foundation)", version: "0.1.0" } },
});

bootstrapOpenApi.get("/api/theme.css", ThemeCssRoute);
bootstrapOpenApi.get("/api/icons/:id.svg", IconSvgRoute);
bootstrapOpenApi.get("/api/engine-options/flags", EngineOptionFlagsRoute);
bootstrapOpenApi.get("/api/content/site-settings", SiteSettingsRoute);
bootstrapOpenApi.get("/api/content/locations", LocationsRoute);
bootstrapOpenApi.get("/api/studio/config", StudioConfigRoute);
bootstrapOpenApi.get("/api/mews/hotel", MewsHotelRoute);

export const bootstrapRouter = app;
