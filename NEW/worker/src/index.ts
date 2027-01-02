import { Hono } from "hono";
import { isStudioReferer } from "./lib/mews-client.ts";
import { apiHeadersMiddleware, jsonError } from "./middleware/cors.ts";
import { arrivalOpenApi, arrivalRouter } from "./routes/arrival.ts";
import { bootstrapOpenApi, bootstrapRouter } from "./routes/bootstrap.ts";
import { extrasOpenApi, extrasRouter } from "./routes/extras.ts";
import { ratesOpenApi, ratesRouter } from "./routes/rates.ts";
import { roomsOpenApi, roomsRouter } from "./routes/rooms.ts";
import type { Env, WorkerEnv } from "./types/env.ts";

const app = new Hono<WorkerEnv>({ strict: false });

app.use("/api/*", apiHeadersMiddleware);

// Studio-originating requests must never reach live Mews handlers.
app.use("/api/mews/*", async (c, next) => {
  if (isStudioReferer(c.req.raw)) {
    return jsonError(c, "studio_live_api_disabled", 403);
  }
  await next();
});

app.route("/", bootstrapRouter);
app.route("/", arrivalRouter);
app.route("/", roomsRouter);
app.route("/", ratesRouter);
app.route("/", extrasRouter);

// Unknown /api/* routes fail explicitly; never fabricate successful responses.
app.all("/api/*", (c) => jsonError(c, "not_found", 404));

app.notFound((c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return jsonError(c, "not_found", 404);
});

export { app, arrivalOpenApi, bootstrapOpenApi, extrasOpenApi, ratesOpenApi, roomsOpenApi };

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
};
