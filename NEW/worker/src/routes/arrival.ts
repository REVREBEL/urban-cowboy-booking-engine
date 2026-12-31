import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import { serveGuestAppCopy } from "../lib/app-copy.ts";
import { calendarBodySchema, serveMewsCalendar } from "../lib/mews-calendar.ts";
import { serveMewsVoucher, voucherBodySchema } from "../lib/mews-voucher.ts";
import type { WorkerEnv } from "../types/env.ts";

type ArrivalContext = Context<WorkerEnv>;

const errorSchema = z.object({ error: z.string() });
const response = (schema: z.ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

const safeWaitUntil = (c: ArrivalContext): ((p: Promise<unknown>) => void) | undefined => {
  try {
    const ctx = c.executionCtx;
    return typeof ctx?.waitUntil === "function" ? (p) => ctx.waitUntil(p) : undefined;
  } catch {
    return undefined;
  }
};

class MewsCalendarRoute extends OpenAPIRoute {
  schema = {
    summary: "Read advisory nightly calendar rates and restrictions",
    security: [],
    request: {
      body: {
        content: { "application/json": { schema: calendarBodySchema } },
      },
    },
    responses: {
      200: response(
        z.object({
          dates: z.record(z.string(), z.unknown()),
          generatedAt: z.string().nullable(),
          stale: z.boolean(),
          refreshing: z.boolean(),
        }),
        "Calendar snapshot",
      ),
      400: response(errorSchema, "Invalid dates, range, or property"),
      403: response(errorSchema, "Studio referer blocked"),
      503: response(errorSchema, "Mews binding unavailable"),
    },
  };
  handle(c: ArrivalContext) {
    return serveMewsCalendar(c.req.raw, c.env, safeWaitUntil(c));
  }
}

class GuestAppCopyRoute extends OpenAPIRoute {
  schema = {
    summary: "Read published guest app copy with system/tenant/property inheritance",
    security: [],
    request: {
      query: z.object({
        location: z.string().optional(),
        location_id: z.string().optional(),
        locationId: z.string().optional(),
        property: z.string().optional(),
      }),
    },
    responses: {
      200: response(
        z.object({
          items: z.array(
            z.object({
              copyKey: z.string(),
              groupName: z.string(),
              portalName: z.string(),
              valueType: z.enum(["text", "icon"]),
              text: z.string().nullable(),
              iconPath: z.string().nullable(),
            }),
          ),
        }),
        "Effective guest copy",
      ),
      400: response(errorSchema, "Invalid location or property selector"),
      404: response(errorSchema, "Property not found"),
      503: response(errorSchema, "D1 binding unavailable"),
    },
  };
  handle(c: ArrivalContext) {
    return serveGuestAppCopy(c.req.raw, c.env);
  }
}

class MewsVoucherRoute extends OpenAPIRoute {
  schema = {
    summary: "Validate a Mews promo/voucher code",
    security: [],
    request: {
      body: {
        content: { "application/json": { schema: voucherBodySchema } },
      },
    },
    responses: {
      200: response(z.record(z.string(), z.unknown()), "Voucher validation result"),
      400: response(errorSchema, "Missing or invalid voucher code"),
      403: response(errorSchema, "Studio referer blocked"),
      502: response(errorSchema, "Mews upstream error"),
      503: response(errorSchema, "Mews binding unavailable"),
    },
  };
  handle(c: ArrivalContext) {
    return serveMewsVoucher(c.req.raw, c.env);
  }
}

const app = new Hono<WorkerEnv>({ strict: false });

export const arrivalOpenApi = fromHono(app, {
  openapiVersion: "3.1",
  docs_url: null,
  redoc_url: null,
  openapi_url: null,
  schema: { info: { title: "Urban Cowboy Booking Engine API (Slice 02 Arrival)", version: "0.1.0" } },
});

arrivalOpenApi.post("/api/mews/calendar", MewsCalendarRoute);
arrivalOpenApi.get("/api/content/app-copy", GuestAppCopyRoute);
arrivalOpenApi.post("/api/mews/voucher", MewsVoucherRoute);

export const arrivalRouter = app;
