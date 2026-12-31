import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import { servePolicyLanguage, serveRateCards } from "../lib/rate-content-reads.ts";
import type { WorkerEnv } from "../types/env.ts";

type RatesContext = Context<WorkerEnv>;

const errorSchema = z.object({ error: z.string() });
const response = (schema: z.ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

const scopeQuerySchema = z.object({
  location: z.string().optional(),
  property: z.string().optional(),
});

class PolicyLanguageRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published policy language and effective Wordsmith overrides",
    security: [],
    request: {
      query: scopeQuerySchema,
    },
    responses: {
      200: response(
        z.object({
          language: z.record(z.string(), z.string()),
        }),
        "Effective policy language copy",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 unavailable or incomplete"),
    },
  };
  handle(c: RatesContext) {
    return servePolicyLanguage(c.req.raw, c.env);
  }
}

class RateCardsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published rate-card assignments and resolved themes",
    security: [],
    request: {
      query: scopeQuerySchema,
    },
    responses: {
      200: response(
        z.object({
          cards: z.array(z.record(z.string(), z.unknown())),
        }),
        "Published rate cards",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 unavailable or incomplete"),
    },
  };
  handle(c: RatesContext) {
    return serveRateCards(c.req.raw, c.env);
  }
}

const app = new Hono<WorkerEnv>({ strict: false });

export const ratesOpenApi = fromHono(app, {
  openapiVersion: "3.1",
  docs_url: null,
  redoc_url: null,
  openapi_url: null,
  schema: { info: { title: "Urban Cowboy Booking Engine API (Slice 04 Rates)", version: "0.1.0" } },
});

ratesOpenApi.get("/api/content/policy-language", PolicyLanguageRoute);
ratesOpenApi.get("/api/content/rate-cards", RateCardsRoute);

export const ratesRouter = app;
