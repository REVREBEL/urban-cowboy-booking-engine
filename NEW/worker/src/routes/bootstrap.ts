import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import { jsonError } from "../middleware/cors.ts";
import type { Env, WorkerEnv } from "../types/env.ts";

type BootstrapContext = Context<WorkerEnv>;

const errorSchema = z.object({ error: z.string() });
const response = (schema: z.ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

const missingD1 = (c: BootstrapContext) => jsonError(c, "d1_not_configured", 503);
const missingMews = (c: BootstrapContext) => jsonError(c, "mews_not_configured", 503);

const hasMewsConfig = (env: Env): boolean =>
  Boolean(env.MEWS_BASE_URL && env.MEWS_CLIENT && env.MEWS_HOTEL_ID && env.MEWS_CONFIG_ID);

class ThemeCssRoute extends OpenAPIRoute {
  schema = {
    summary: "Serve published tenant theme CSS",
    security: [],
    responses: {
      200: { description: "CSS stylesheet", content: { "text/css": { schema: z.string() } } },
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!c.env.DB) return missingD1(c);
    return jsonError(c, "route_not_yet_migrated", 503);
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
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!c.env.DB) return missingD1(c);
    return jsonError(c, "route_not_yet_migrated", 503);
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
      200: response(z.object({ imageConfig: z.record(z.string(), z.unknown()).optional() }), "Resolved flags"),
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!c.env.DB) return missingD1(c);
    return jsonError(c, "route_not_yet_migrated", 503);
  }
}

class SiteSettingsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published guest site settings",
    security: [],
    responses: {
      200: response(z.object({ source: z.literal("d1"), settings: z.record(z.string(), z.unknown()) }), "Published site settings"),
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!c.env.DB) return missingD1(c);
    return jsonError(c, "route_not_yet_migrated", 503);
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
      200: response(z.object({ locations: z.record(z.string(), z.unknown()) }), "Published locations"),
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!c.env.DB) return missingD1(c);
    return jsonError(c, "route_not_yet_migrated", 503);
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
      200: response(z.object({ enabled: z.boolean(), demoLayout: z.enum(["card", "photo"]) }), "Studio config"),
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!c.env.DB) return missingD1(c);
    return jsonError(c, "route_not_yet_migrated", 503);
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
      503: response(errorSchema, "Mews binding unavailable"),
    },
  };
  handle(c: BootstrapContext) {
    if (!hasMewsConfig(c.env)) return missingMews(c);
    return jsonError(c, "route_not_yet_migrated", 503);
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
