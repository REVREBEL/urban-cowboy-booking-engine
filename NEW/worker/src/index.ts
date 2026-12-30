import { Hono } from "hono";
import { apiHeadersMiddleware, jsonError } from "./middleware/cors.ts";
import { bootstrapOpenApi, bootstrapRouter } from "./routes/bootstrap.ts";
import type { Env, WorkerEnv } from "./types/env.ts";

const app = new Hono<WorkerEnv>({ strict: false });

app.use("/api/*", apiHeadersMiddleware);
app.route("/", bootstrapRouter);

// Unknown /api/* routes fail explicitly; never fabricate successful responses.
app.all("/api/*", (c) => jsonError(c, "not_found", 404));

app.notFound((c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return jsonError(c, "not_found", 404);
});

export { app, bootstrapOpenApi };

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
};
