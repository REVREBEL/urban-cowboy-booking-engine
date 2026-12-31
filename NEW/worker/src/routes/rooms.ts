import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import { availabilityBodySchema, serveMewsAvailability } from "../lib/mews-availability.ts";
import { serveBuildings, serveRoomTypeReviews } from "../lib/room-content-reads.ts";
import type { WorkerEnv } from "../types/env.ts";

type RoomsContext = Context<WorkerEnv>;

const errorSchema = z.object({ error: z.string() });
const response = (schema: z.ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

const scopeQuerySchema = z.object({
  location: z.string().optional(),
  property: z.string().optional(),
});

class MewsAvailabilityRoute extends OpenAPIRoute {
  schema = {
    summary: "Query live Mews room availability and apply COW-157 geo rate filtering",
    security: [],
    request: {
      body: {
        content: { "application/json": { schema: availabilityBodySchema } },
      },
    },
    responses: {
      200: response(
        z.object({
          RateGroups: z.array(z.unknown()),
          Rates: z.array(z.unknown()),
          RoomCategoryAvailabilities: z.array(z.unknown()),
          ViolatedRestrictions: z.array(z.unknown()),
        }),
        "Merged availability payload",
      ),
      400: response(errorSchema, "Invalid dates or date range"),
      403: response(errorSchema, "Studio referer blocked"),
      502: response(errorSchema, "Mews upstream error"),
      503: response(errorSchema, "Mews binding unavailable"),
    },
  };
  handle(c: RoomsContext) {
    return serveMewsAvailability(c.req.raw, c.env);
  }
}

class BuildingsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published D1 building groups, media, and active room-type policies",
    security: [],
    request: {
      query: scopeQuerySchema,
    },
    responses: {
      200: response(
        z.object({
          buildings: z.record(z.string(), z.unknown()),
          buildingGroups: z.record(z.string(), z.unknown()),
          generatedAt: z.string(),
          stale: z.boolean(),
        }),
        "Published buildings",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 unavailable or incomplete"),
    },
  };
  handle(c: RoomsContext) {
    return serveBuildings(c.req.raw, c.env);
  }
}

class RoomTypeReviewsRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published room reviews, descriptions, amenities, galleries, and hotspots",
    security: [],
    request: {
      query: scopeQuerySchema,
    },
    responses: {
      200: response(
        z.object({
          reviews: z.record(z.string(), z.unknown()),
          descriptions: z.record(z.string(), z.unknown()),
          galleries: z.record(z.string(), z.unknown()),
          amenities: z.record(z.string(), z.unknown()),
          hotspots: z.record(z.string(), z.unknown()),
          hotspotsByRoom: z.record(z.string(), z.unknown()),
          hotspotSourceCount: z.number(),
          generatedAt: z.string(),
          stale: z.boolean(),
          amenitySource: z.string(),
        }),
        "Published room content",
      ),
      400: response(errorSchema, "Invalid property scope"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 unavailable or incomplete"),
    },
  };
  handle(c: RoomsContext) {
    return serveRoomTypeReviews(c.req.raw, c.env);
  }
}

const app = new Hono<WorkerEnv>({ strict: false });

export const roomsOpenApi = fromHono(app, {
  openapiVersion: "3.1",
  docs_url: null,
  redoc_url: null,
  openapi_url: null,
  schema: { info: { title: "Urban Cowboy Booking Engine API (Slice 03 Rooms)", version: "0.1.0" } },
});

roomsOpenApi.post("/api/mews/availability", MewsAvailabilityRoute);
roomsOpenApi.get("/api/content/buildings", BuildingsRoute);
roomsOpenApi.get("/api/content/room-type-reviews", RoomTypeReviewsRoute);

export const roomsRouter = app;
