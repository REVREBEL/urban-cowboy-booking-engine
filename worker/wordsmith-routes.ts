import { Hono, type Context } from "hono";
import { fromHono, OpenAPIRoute } from "chanfana";
import { z } from "zod";
import { appCopyOverrideInput, guestAppCopy, listAppCopy, saveAppCopyOverride } from "./app-copy.ts";
import type { Env } from "./mews/_lib.ts";

type WordsmithEnv = { Bindings: Env };
type WordsmithContext = Context<WordsmithEnv>;
const nullableText = z.string().nullable();
const overrideView = z.object({ text: nullableText, iconId: nullableText }).nullable();
const group = z.object({
  id: z.string(), name: z.string(), description: z.string(), sortOrder: z.int(),
  settingKey: nullableText.optional(), isEnabled: z.boolean().optional(),
});
const definition = z.object({
  copyKey: z.string(), groupName: z.string(), groupId: nullableText,
  subgroup: nullableText, subgroupDescription: nullableText, maxCharacters: z.int().nullable(),
  contentSlot: nullableText, portalName: z.string(), description: nullableText,
  valueType: z.enum(["text", "icon"]), defaultText: z.string(), defaultIconPath: nullableText,
  isGlobal: z.boolean(), sortOrder: z.int(), tenantOverride: overrideView,
  propertyOverride: overrideView, effectiveText: nullableText, effectiveIconId: nullableText,
  effectiveIconPath: nullableText, source: z.enum(["system", "tenant", "property"]),
});
const adminResponse = z.object({
  definitions: z.array(definition), groups: z.array(group),
  locations: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string() })),
  selectedLocationId: nullableText,
});
const guestResponse = z.object({ items: z.array(z.object({
  copyKey: z.string(), groupName: z.string(), portalName: z.string(),
  valueType: z.enum(["text", "icon"]), text: nullableText, iconPath: nullableText,
})) });
const mutationResponse = z.object({
  ok: z.literal(true), copyKey: z.string(), scope: z.enum(["tenant", "property"]),
  inherited: z.boolean().optional(), locationId: nullableText.optional(),
});
const adminQuery = z.object({
  location: z.string().optional(), location_id: z.string().optional(), locationId: z.string().optional(),
});
const guestQuery = adminQuery.extend({ property: z.string().optional() });
const cloudflareAccess = [{ cloudflareAccessAssertion: [] }];
const response = (schema: z.ZodType, description: string) => ({
  description, content: { "application/json": { schema } },
});

// The existing domain handlers own authorization, error shape, request validation,
// and inheritance. Do not call getValidatedData before authorization or consume
// the request body twice; the shared input schema is parsed by the handler.
class AdminList extends OpenAPIRoute {
  schema = {
    summary: "List Wordsmith catalog groups and effective copy definitions",
    security: cloudflareAccess, request: { query: adminQuery },
    responses: { 200: response(adminResponse, "Effective scoped catalog") },
  };
  handle(c: WordsmithContext) { return listAppCopy({ request: c.req.raw, env: c.env }); }
}
class GuestList extends OpenAPIRoute {
  schema = {
    summary: "Read published guest copy", security: [],
    request: { query: guestQuery },
    responses: { 200: response(guestResponse, "Effective guest copy") },
  };
  handle(c: WordsmithContext) { return guestAppCopy({ request: c.req.raw, env: c.env }); }
}
class WriteOverride extends OpenAPIRoute {
  schema = {
    summary: "Write or clear a Wordsmith override", security: cloudflareAccess,
    request: {
      params: z.object({ copyKey: z.string().min(1) }), query: adminQuery,
      body: { required: true, content: { "application/json": { schema: appCopyOverrideInput } } },
    },
    responses: { 200: response(mutationResponse, "Override written or inheritance restored") },
  };
  handle(c: WordsmithContext) {
    // Decode exactly once, using the raw URL to preserve legacy malformed-key behavior.
    const match = new URL(c.req.raw.url).pathname.match(/\/api\/admin\/app-copy\/([^/]+)\/?$/);
    let copyKey: string;
    try { copyKey = decodeURIComponent(match![1]); }
    catch { return c.json({ error: "invalid_copy_key" }, 400, { "Cache-Control": "no-store" }); }
    return saveAppCopyOverride({ request: c.req.raw, env: c.env }, copyKey);
  }
}

const app = new Hono<WordsmithEnv>({ strict: false });
export const wordsmithOpenApi = fromHono(app, {
  openapiVersion: "3.1", docs_url: null, redoc_url: null, openapi_url: null,
  schema: { info: { title: "Wordsmith", version: "1" } },
});
wordsmithOpenApi.get("/api/admin/app-copy", AdminList);
wordsmithOpenApi.get("/api/content/app-copy", GuestList);
wordsmithOpenApi.put("/api/admin/app-copy/:copyKey", WriteOverride);
wordsmithOpenApi.patch("/api/admin/app-copy/:copyKey", WriteOverride);
app.notFound(c => c.json({ error: "not_found" }, 404, { "Cache-Control": "no-store" }));
export const wordsmithRouter = app;
