import { z } from "zod";
import type { Env } from "../types/env.ts";
import { hasMewsConfig, mews } from "./mews-client.ts";

export const voucherBodySchema = z.object({
  voucherCode: z.string().trim().min(1),
});

export async function serveMewsVoucher(request: Request, env: Env): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "missing_voucher_code" }), {
      status: 400,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  const parsed = voucherBodySchema.safeParse(raw);
  if (!parsed.success) {
    return new Response(JSON.stringify({ error: "missing_voucher_code" }), {
      status: 400,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  if (!hasMewsConfig(env)) {
    return new Response(JSON.stringify({ error: "mews_not_configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  return mews(env, "vouchers/validate", {
    HotelId: env.MEWS_HOTEL_ID,
    VoucherCode: parsed.data.voucherCode,
  });
}
