// COW-37 centralized dashboard API client contract.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDashboardApi, DashboardApiError } from "../src/dashboard/api.ts";

type Call = { url: string; init?: RequestInit };

function client(calls: Call[], respond?: (call: Call) => Response) {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond?.(call) ?? new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return createDashboardApi({ fetchImpl });
}

test("get builds the URL, carries the Access cookie and sends no Supabase token", async () => {
  const calls: Call[] = [];
  const api = client(calls);
  const result = await api.get<{ items: unknown[] }>("/api/content/items", {
    tenant: "urban-cowboy",
    kind: "instagram",
    location: undefined,
  });

  assert.deepEqual(result, { items: [] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/content/items?tenant=urban-cowboy&kind=instagram");
  const headers = new Headers(calls[0].init?.headers);
  assert.equal(headers.get("accept"), "application/json");
  assert.equal(headers.has("authorization"), false);
  assert.equal(calls[0].init?.credentials, "same-origin");
});

test("post sends JSON with Access cookies and surfaces typed errors", async () => {
  const calls: Call[] = [];
  const api = client(calls, (call) => String(call.init?.body ?? "").includes('"fields"')
    ? new Response(JSON.stringify({ occurrences: ["2027-02-06"] }), { status: 200, headers: { "content-type": "application/json" } })
    : new Response(JSON.stringify({ error: "invalid_input" }), { status: 400, headers: { "content-type": "application/json" } }));

  const result = await api.post<{ occurrences: string[] }>("/api/content/events/preview", { fields: { name: "x" }, from: "2027-02-01", to: "2027-03-31" });
  assert.deepEqual(result.occurrences, ["2027-02-06"]);
  assert.equal(calls[0].init?.method, "POST");
  assert.equal(calls[0].init?.credentials, "same-origin");
  const headers = new Headers(calls[0].init?.headers);
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(JSON.parse(String(calls[0].init?.body)).fields.name, "x");

  await assert.rejects(
    () => api.post("/api/content/events/preview", {}),
    (error: unknown) => error instanceof DashboardApiError && error.code === "invalid_input",
  );
  await assert.rejects(() => api.post("/etc/passwd", {}), /must start with \/api\//);
});

test("media catalog page helper preserves the cursor contract and query parameters", async () => {
  const calls: Call[] = [];
  const api = client(calls, () => new Response(
    JSON.stringify({
      items: [{ id: "asset-1" }],
      nextCursor: "asset-1",
      hasMore: true,
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  ));

  const page = await api.getAdminMediaPage<{ id: string }>({ kind: "image", limit: 1 });
  assert.deepEqual(page, {
    items: [{ id: "asset-1" }],
    nextCursor: "asset-1",
    hasMore: true,
  });
  assert.equal(calls[0].url, "/api/admin/media?kind=image&limit=1");
});

test("get rejects non-API paths", async () => {
  const api = client([]);
  await assert.rejects(() => api.get("/etc/passwd"), /must start with \/api\//);
});

test("failed responses become typed DashboardApiError", async () => {
  const calls: Call[] = [];
  const api = client(calls, () => new Response(
    JSON.stringify({ error: "forbidden", message: "Tenant scope denied" }),
    { status: 403, headers: { "content-type": "application/json" } },
  ));
  await assert.rejects(
    () => api.get("/api/recovery", { tenant: "other" }),
    (error: unknown) => {
      assert.ok(error instanceof DashboardApiError);
      assert.equal(error.status, 403);
      assert.equal(error.code, "forbidden");
      assert.equal(error.message, "Tenant scope denied");
      return true;
    },
  );
});

test("module and content helpers use the centralized client", async () => {
  const calls: Call[] = [];
  const api = client(calls, (call) => new Response(
    JSON.stringify({ items: [{ id: "x", title: call.url }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  ));

  const addOns = await api.getD1Module<{ id: string; title: string }>("add-ons");
  assert.equal(addOns[0].title, "/api/d1/add-ons?tenant=urban-cowboy");

  const events = await api.getD1Module("events", "lodge");
  assert.equal(events[0].title, "/api/content/events?tenant=lodge");

  const offers = await api.getD1Module("offers");
  assert.equal(offers[0].title, "/api/content/offers?tenant=urban-cowboy");

  const policy = await api.getContentItems("policy", "urban-cowboy", "loc-1");
  assert.equal(policy[0].title, "/api/content/items?tenant=urban-cowboy&kind=policy&location=loc-1");
});

test("room gallery helpers call the admin routes without a client tenant scope", async () => {
  const calls: Call[] = [];
  const api = client(calls, (call) => new Response(
    JSON.stringify({ roomId: "room-a", items: [{ placementId: "p1" }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  ));

  const rooms = await api.getAdminRooms<{ id: string }>();
  assert.deepEqual(rooms, [{ placementId: "p1" }]);
  assert.equal(calls[0].url, "/api/admin/rooms");
  assert.equal(calls[0].url.includes("tenant="), false);
  assert.equal(calls[0].init?.credentials, "same-origin");
  assert.ok(calls[0].init?.signal instanceof AbortSignal);

  await api.getRoomGallery<{ placementId: string }>("room/a");
  assert.equal(calls[1].url, "/api/admin/rooms/room%2Fa/photos");
  assert.equal(calls[1].url.includes("tenant="), false);
  assert.ok(calls[1].init?.signal instanceof AbortSignal);
});

test("dashboard requests carry a bounded deadline so stalled calls reach the error state", () => {
  const source = readFileSync(new URL("../src/dashboard/api.ts", import.meta.url), "utf8");
  // The deadline is parameterized (multipart uploads use a longer one), but the
  // default must stay the standard request timeout.
  assert.match(source, /timeoutMs: number = REQUEST_TIMEOUT_MS/);
  assert.match(source, /AbortSignal\.timeout\(timeoutMs\)/);
  assert.match(source, /AbortSignal\.any\(existing \? \[existing, deadline\] : \[deadline\]\)/);
  assert.match(source, /new AbortController\(\)/, "runtimes without any() get a composed fallback");
  assert.match(source, /clearTimeout\(timer\)/, "the fallback timer is released on settle");
  assert.match(source, /timed\.dispose\(\)/);
  assert.match(source, /signal: timed\.signal/);
});

test("caller cancellation composes when timeout() exists but any() does not", async () => {
  const originalAny = AbortSignal.any;
  const calls: Call[] = [];
  let timeoutAvailable = false;
  try {
    Object.defineProperty(AbortSignal, "any", { value: undefined, configurable: true, writable: true });
    timeoutAvailable = typeof AbortSignal.timeout === "function";
    const caller = new AbortController();
    caller.abort();
    const api = client(calls);
    await api.get("/api/admin/rooms", undefined, { signal: caller.signal });
  } finally {
    Object.defineProperty(AbortSignal, "any", { value: originalAny, configurable: true, writable: true });
  }

  assert.equal(timeoutAvailable, true, "test must exercise the timeout-without-any runtime");
  assert.equal(calls.length, 1);
  const signal = calls[0].init?.signal;
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, true, "an already-aborted caller signal must abort the request");
});
