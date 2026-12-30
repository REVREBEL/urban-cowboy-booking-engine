import type { Context, Next } from "hono";
import type { WorkerEnv } from "../types/env.ts";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function apiHeadersMiddleware(c: Context<WorkerEnv>, next: Next): Promise<void> {
  await next();
  if (!c.res.headers.has("Cache-Control")) {
    c.res.headers.set("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
  }
}

export function jsonError(
  c: Context<WorkerEnv>,
  error: string,
  status: 400 | 401 | 403 | 404 | 405 | 500 | 502 | 503,
) {
  return c.json({ error }, status, NO_STORE_HEADERS);
}
