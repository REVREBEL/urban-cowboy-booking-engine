import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import { serveAddOns } from "../lib/extras-content-reads.ts";
import type { WorkerEnv } from "../types/env.ts";

type ExtrasContext = Context<WorkerEnv>;

const errorSchema = z.object({ error: z.string() });
const response = (schema: z.ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

const scopeQuerySchema = z.object({
  location: z.string().optional(),
  property: z.string().optional(),
});

class AddOnsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published add-ons enriched with canonical D1 extras merchandising",
    security: [],
    request: {
      query: scopeQuerySchema,
    },
    responses: {
      200: response(
        z.object({
          addOns: z.array(z.record(z.string(), z.unknown())),
        }),
        "Published add-ons",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 unavailable or incomplete"),
    },
  };
  handle(c: ExtrasContext) {
    return serveAddOns(c.req.raw, c.env);
  }
}

const app = new Hono<WorkerEnv>({ strict: false });

export const extrasOpenApi = fromHono(app, {
  openapiVersion: "3.1",
  docs_url: null,
  redoc_url: null,
  openapi_url: null,
  schema: { info: { title: "Urban Cowboy Booking Engine API (Slice 05 Extras)", version: "0.1.0" } },
});

extrasOpenApi.get("/api/content/add-ons", AddOnsRoute);

export const extrasRouter = app;
