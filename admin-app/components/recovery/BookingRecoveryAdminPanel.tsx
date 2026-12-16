"use client";

import * as React from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { createAdminDashboardApi } from "../../lib/dashboard-api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { Button } from "../ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card.tsx";

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-xs text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function BookingRecoveryAdminPanel({
  api: externalApi,
}: {
  api?: DashboardApi;
}) {
  const { currentProperty } = useAdminProperty();
  const defaultApi = React.useMemo(
    () =>
      createAdminDashboardApi({
        locationId: currentProperty.isPortfolio ? undefined : currentProperty.id,
      }),
    [currentProperty.id, currentProperty.isPortfolio],
  );
  const api = externalApi ?? defaultApi;

  const [campaigns, setCampaigns] = React.useState<any[]>([]);
  const [carts, setCarts] = React.useState<any[]>([]);
  const [deliveries, setDeliveries] = React.useState<any[]>([]);
  const [revalidationByCart, setRevalidationByCart] = React.useState<
    Record<string, any>
  >({});

  // Campaign form state
  const [templateKey, setTemplateKey] = React.useState("");
  const [purpose, setPurpose] = React.useState<
    "booking_recovery" | "saved_match_email" | "marketing"
  >("booking_recovery");
  const [campaignStatus, setCampaignStatus] = React.useState<
    "draft" | "active" | "paused" | "archived"
  >("active");

  // Delivery queue form state
  const [deliveryContactId, setDeliveryContactId] = React.useState("");
  const [deliveryCampaignId, setDeliveryCampaignId] = React.useState("");
  const [deliveryCartId, setDeliveryCartId] = React.useState("");
  const [idempotencyKey, setIdempotencyKey] = React.useState("");

  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    try {
      const [campRes, cartRes, delRes] = await Promise.all([
        api.get<{ campaigns?: any[] }>("/api/admin/recovery/campaigns"),
        api.get<{ carts?: any[] }>("/api/admin/recovery/carts"),
        api.get<{ deliveries?: any[] }>("/api/admin/recovery/deliveries"),
      ]);
      setCampaigns(campRes?.campaigns ?? []);
      setCarts(cartRes?.carts ?? []);
      setDeliveries(delRes?.deliveries ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await api.post("/api/admin/recovery/campaigns", {
        templateKey,
        purpose,
        status: campaignStatus,
      });
      setTemplateKey("");
      setMessage("Recovery campaign saved.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleQueueDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      const res = await api.post<{ delivery?: any; idempotentReplay?: boolean }>(
        "/api/admin/recovery/deliveries",
        {
          contactId: deliveryContactId,
          campaignId: deliveryCampaignId,
          cartId: deliveryCartId || null,
          idempotencyKey,
        },
      );
      setMessage(
        res?.idempotentReplay
          ? "Idempotent replay: existing delivery returned."
          : "Delivery queued.",
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDispatchDelivery = async (deliveryId: string) => {
    setMessage(null);
    setError(null);
    try {
      const res = await api.post<{ simulated?: boolean; delivery?: any }>(
        `/api/admin/recovery/deliveries/${deliveryId}/dispatch`,
        {},
      );
      setMessage(
        res?.simulated
          ? `Simulated delivery ${deliveryId} (dry-run only; no email sent).`
          : `Dispatched delivery ${deliveryId}.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await loadAll();
    }
  };

  const handleRevalidateCart = async (cartId: string) => {
    setMessage(null);
    setError(null);
    try {
      const res = await api.post<{ revalidation?: any }>(
        `/api/admin/recovery/carts/${cartId}/revalidate`,
        {},
      );
      if (res?.revalidation) {
        setRevalidationByCart((prev) => ({
          ...prev,
          [cartId]: res.revalidation,
        }));
        setMessage(
          `Mews revalidation for ${cartId}: ${res.revalidation.valid ? "Valid" : "Unavailable items detected"}.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">
            Messaging & Recovery Campaigns
          </CardTitle>
          <CardDescription className="text-xs">
            Purpose-specific recovery templates and campaign lifecycle. Encrypted guest contacts, tokens, and reservation links remain restricted.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {currentProperty.isPortfolio && (
            <form
              onSubmit={(e) => void handleSaveCampaign(e)}
              className="grid gap-3 sm:grid-cols-3"
            >
              <label className="grid gap-1 text-xs">
                <span className="font-medium">Template Key</span>
                <input
                  aria-label="Campaign Template Key"
                  className={INPUT_CLASS}
                  value={templateKey}
                  onChange={(e) => setTemplateKey(e.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">Consent Purpose</span>
                <select
                  aria-label="Campaign Purpose"
                  className={INPUT_CLASS}
                  value={purpose}
                  onChange={(e) =>
                    setPurpose(
                      e.target.value as
                        | "booking_recovery"
                        | "saved_match_email"
                        | "marketing",
                    )
                  }
                >
                  <option value="booking_recovery">booking_recovery</option>
                  <option value="saved_match_email">saved_match_email</option>
                  <option value="marketing">marketing</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">Campaign Status</span>
                <select
                  aria-label="Campaign Status"
                  className={INPUT_CLASS}
                  value={campaignStatus}
                  onChange={(e) =>
                    setCampaignStatus(
                      e.target.value as "draft" | "active" | "paused" | "archived",
                    )
                  }
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="archived">Archived</option>
                </select>
              </label>
              <div className="sm:col-span-3 flex items-center gap-3">
                <Button type="submit" size="sm">
                  Create Campaign
                </Button>
                {message && (
                  <span role="status" className="text-xs text-emerald-600">
                    {message}
                  </span>
                )}
                {error && (
                  <span role="alert" className="text-xs text-destructive">
                    {error}
                  </span>
                )}
              </div>
            </form>
          )}

          {campaigns.length > 0 && (
            <ul className="space-y-2 text-xs">
              {campaigns.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
                >
                  <div>
                    <span className="font-semibold text-foreground">
                      {c.template_key}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      ({c.purpose} · {c.status})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {c.id}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">
            Booking Carts & Mews Revalidation
          </CardTitle>
          <CardDescription className="text-xs">
            Saved guest cart intent, rooms, and extras. Mews remains authoritative for live availability and pricing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {carts.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No booking carts in the current scope.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {carts.map((cart) => {
                const reval = revalidationByCart[cart.id];
                return (
                  <li
                    key={cart.id}
                    className="space-y-2 rounded-md border border-border p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-foreground">
                          Cart {cart.id}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          · {cart.location_id} · {cart.status} ·{" "}
                          {cart.check_in ?? "—"} to {cart.check_out ?? "—"}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Revalidate cart ${cart.id}`}
                        onClick={() => void handleRevalidateCart(cart.id)}
                      >
                        Revalidate with Mews
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                      <span>Rooms: {(cart.rooms ?? []).length}</span>
                      <span>Extras: {(cart.extras ?? []).length}</span>
                      <span>
                        Contact:{" "}
                        {cart.hasEncryptedContact
                          ? "Encrypted (Restricted)"
                          : "None"}
                      </span>
                      <span>
                        Reservation Link:{" "}
                        {cart.hasReservationLink
                          ? "Encrypted (Restricted)"
                          : "None"}
                      </span>
                    </div>
                    {reval && (
                      <div
                        data-testid={`revalidation-${cart.id}`}
                        className="rounded bg-muted/40 p-2 text-[11px]"
                      >
                        Authority: {reval.authority} · Status:{" "}
                        {reval.valid ? "Valid" : "Unavailable items"}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">
            Consent-Aware Email Deliveries
          </CardTitle>
          <CardDescription className="text-xs">
            Idempotent delivery queue gated on purpose-specific guest consent and expiration.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={(e) => void handleQueueDelivery(e)}
            className="grid gap-3 sm:grid-cols-4"
          >
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Contact ID</span>
              <input
                aria-label="Delivery Contact ID"
                className={INPUT_CLASS}
                value={deliveryContactId}
                onChange={(e) => setDeliveryContactId(e.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Campaign ID</span>
              <input
                aria-label="Delivery Campaign ID"
                className={INPUT_CLASS}
                value={deliveryCampaignId}
                onChange={(e) => setDeliveryCampaignId(e.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Cart ID (optional)</span>
              <input
                aria-label="Delivery Cart ID"
                className={INPUT_CLASS}
                value={deliveryCartId}
                onChange={(e) => setDeliveryCartId(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              <span className="font-medium">Idempotency Key</span>
              <input
                aria-label="Delivery Idempotency Key"
                className={INPUT_CLASS}
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                required
              />
            </label>
            <div className="sm:col-span-4">
              <Button type="submit" size="sm">
                Queue Delivery
              </Button>
            </div>
          </form>

          {deliveries.length > 0 && (
            <ul className="space-y-2 text-xs">
              {deliveries.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
                >
                  <div>
                    <span className="font-semibold text-foreground">
                      {d.template_key ?? d.campaign_id}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      · Status: {d.status} · Attempts: {d.attempts} · Key:{" "}
                      {d.idempotency_key}
                    </span>
                  </div>
                  {(d.status === "queued" || d.status === "failed") && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Dispatch delivery ${d.id}`}
                      onClick={() => void handleDispatchDelivery(d.id)}
                    >
                      {d.status === "failed" ? "Retry Delivery" : "Dispatch"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
