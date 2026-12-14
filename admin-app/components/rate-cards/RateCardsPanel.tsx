"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  LayoutGrid,
  Tag,
  Palette,
  Sparkles,
  Layers,
  Image as ImageIcon,
  Plus,
  Edit2,
  Trash2,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Upload,
  Info,
} from "lucide-react";
import { useRateCardsFlag } from "../../lib/use-engine-options.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "../ui/card.tsx";
import { Button } from "../ui/button.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../ui/tabs.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../ui/dialog.tsx";

export interface RateItem {
  id: string;
  tenant_id: string;
  location_id: string | null;
  name: string;
  rate_product_id: string;
  status: "active" | "published" | "draft" | "archived";
  member_only: number;
  starts_at: string | null;
  ends_at: string | null;
  eyebrow: string | null;
  headline: string | null;
  description: string | null;
  long_description: string | null;
  cta_label: string | null;
  card_id?: string | null;
}

export interface RateCardItem {
  tenant_id: string;
  rate_id: string;
  theme_id: string;
  default_card: number;
  is_default_theme: number;
  desktop_overlay_position_code: "low" | "normal" | "high";
  mobile_overlay_position_code: "low" | "normal" | "high";
  full_card_path: string | null;
  compact_card_path: string | null;
  horizontal_card_path: string | null;
  created_at: string;
  updated_at: string;
  rate_name: string;
  rate_product_id: string;
  status: string;
  member_only: number;
  eyebrow: string | null;
  headline: string | null;
  description: string | null;
  long_description: string | null;
  cta_label: string | null;
  theme_name: string | null;
  theme_code: string | null;
}

export interface OverlayPositionLookup {
  code: string;
  name: string;
  sort_order: number;
}

export interface ThemeLookup {
  id: string;
  code: string;
  name: string;
}

export function RateCardsPanel() {
  const { rateCardsEnabled, loading: flagLoading } = useRateCardsFlag();
  const { currentProperty } = useAdminProperty();

  const [activeTab, setActiveTab] = useState<"cards" | "rates">("cards");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Data
  const [cards, setCards] = useState<RateCardItem[]>([]);
  const [rates, setRates] = useState<RateItem[]>([]);
  const [overlayPositions, setOverlayPositions] = useState<OverlayPositionLookup[]>([]);
  const [themes, setThemes] = useState<ThemeLookup[]>([]);

  // Search filters
  const [cardSearch, setCardSearch] = useState("");
  const [rateSearch, setRateSearch] = useState("");

  // Rate Card Edit Dialog
  const [isCardDialogOpen, setIsCardDialogOpen] = useState(false);
  const [cardFormRateId, setCardFormRateId] = useState("");
  const [cardFormThemeId, setCardFormThemeId] = useState("");
  const [cardFormDesktopPos, setCardFormDesktopPos] = useState<"low" | "normal" | "high">("normal");
  const [cardFormMobilePos, setCardFormMobilePos] = useState<"low" | "normal" | "high">("high");
  const [cardFormFullCardPath, setCardFormFullCardPath] = useState("");
  const [cardFormCompactCardPath, setCardFormCompactCardPath] = useState("");
  const [cardFormHorizontalCardPath, setCardFormHorizontalCardPath] = useState("");
  const [cardFormDefaultCard, setCardFormDefaultCard] = useState(false);
  const [cardFormDefaultTheme, setCardFormDefaultTheme] = useState(false);
  const [isSavingCard, setIsSavingCard] = useState(false);

  // Rate Edit Dialog
  const [isRateDialogOpen, setIsRateDialogOpen] = useState(false);
  const [rateFormId, setRateFormId] = useState<string | null>(null);
  const [rateFormName, setRateFormName] = useState("");
  const [rateFormProductId, setRateFormProductId] = useState("");
  const [rateFormStatus, setRateFormStatus] = useState<"active" | "published" | "draft" | "archived">("published");
  const [rateFormMemberOnly, setRateFormMemberOnly] = useState(false);
  const [rateFormEyebrow, setRateFormEyebrow] = useState("");
  const [rateFormHeadline, setRateFormHeadline] = useState("");
  const [rateFormDescription, setRateFormDescription] = useState("");
  const [rateFormLongDescription, setRateFormLongDescription] = useState("");
  const [rateFormCtaLabel, setRateFormCtaLabel] = useState("");
  const [isSavingRate, setIsSavingRate] = useState(false);

  // File upload state
  const [uploadSlot, setUploadSlot] = useState<"full" | "compact" | "horizontal">("full");
  const [isUploading, setIsUploading] = useState(false);

  const showNotification = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const locationParam = currentProperty && !currentProperty.isPortfolio && currentProperty.id
        ? `?locationId=${encodeURIComponent(currentProperty.id)}`
        : "";

      const [lookupsRes, cardsRes, ratesRes] = await Promise.all([
        fetch("/api/admin/rate-cards/lookups").then((r) => r.json() as Promise<{ overlayPositions?: OverlayPositionLookup[]; themes?: ThemeLookup[] }>),
        fetch(`/api/admin/rate-cards${locationParam}`).then((r) => r.json() as Promise<{ items?: RateCardItem[] }>),
        fetch(`/api/admin/rates${locationParam}`).then((r) => r.json() as Promise<{ items?: RateItem[] }>),
      ]);

      if (lookupsRes) {
        setOverlayPositions(lookupsRes.overlayPositions || []);
        setThemes(lookupsRes.themes || []);
      }
      if (cardsRes && Array.isArray(cardsRes.items)) {
        setCards(cardsRes.items);
      }
      if (ratesRes && Array.isArray(ratesRes.items)) {
        setRates(ratesRes.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load rate cards data");
    } finally {
      setLoading(false);
    }
  }, [currentProperty]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Open Edit Dialog for Rate Card
  const handleEditCard = (card: RateCardItem) => {
    setCardFormRateId(card.rate_id);
    setCardFormThemeId(card.theme_id);
    setCardFormDesktopPos(card.desktop_overlay_position_code);
    setCardFormMobilePos(card.mobile_overlay_position_code);
    setCardFormFullCardPath(card.full_card_path || "");
    setCardFormCompactCardPath(card.compact_card_path || "");
    setCardFormHorizontalCardPath(card.horizontal_card_path || "");
    setCardFormDefaultCard(card.default_card === 1);
    setCardFormDefaultTheme(card.is_default_theme === 1);
    setIsCardDialogOpen(true);
  };

  // Open Assign Card for a Rate
  const handleAssignCardForRate = (rate: RateItem) => {
    const existing = cards.find((c) => c.rate_id === rate.id);
    if (existing) {
      handleEditCard(existing);
      return;
    }
    setCardFormRateId(rate.id);
    setCardFormThemeId(themes[0]?.id || "");
    setCardFormDesktopPos("normal");
    setCardFormMobilePos("high");
    setCardFormFullCardPath("");
    setCardFormCompactCardPath("");
    setCardFormHorizontalCardPath("");
    setCardFormDefaultCard(false);
    setCardFormDefaultTheme(false);
    setIsCardDialogOpen(true);
  };

  // Save Rate Card
  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateCardsEnabled) {
      setError("Cannot save rate card: Configurable Rate Cards is disabled in Engine Options.");
      return;
    }
    if (!cardFormRateId) {
      setError("Rate ID is required.");
      return;
    }
    if (!cardFormThemeId) {
      setError("Theme selection is required.");
      return;
    }

    setIsSavingCard(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/rate-cards/${encodeURIComponent(cardFormRateId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme_id: cardFormThemeId,
          desktop_overlay_position_code: cardFormDesktopPos,
          mobile_overlay_position_code: cardFormMobilePos,
          full_card_path: cardFormFullCardPath.trim() || null,
          compact_card_path: cardFormCompactCardPath.trim() || null,
          horizontal_card_path: cardFormHorizontalCardPath.trim() || null,
          default_card: cardFormDefaultCard ? 1 : 0,
          is_default_theme: cardFormDefaultTheme ? 1 : 0,
        }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || `Failed to save rate card (${res.status})`);
      }

      showNotification("Rate card saved successfully.");
      setIsCardDialogOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error saving rate card");
    } finally {
      setIsSavingCard(false);
    }
  };

  // Delete Rate Card (Presentation Only)
  const handleDeleteCard = async (card: RateCardItem) => {
    if (!rateCardsEnabled) {
      setError("Cannot delete rate card: Configurable Rate Cards is disabled in Engine Options.");
      return;
    }
    if (!confirm(`Remove card presentation for "${card.rate_name}"? The underlying commercial rate and Mews product ID will be preserved.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/rate-cards/${encodeURIComponent(card.rate_id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || `Failed to delete rate card (${res.status})`);
      }
      showNotification("Rate card presentation removed. Commercial rate preserved.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error deleting rate card");
    }
  };

  // Open Create/Edit Rate Dialog
  const handleOpenRateDialog = (rate?: RateItem) => {
    if (rate) {
      setRateFormId(rate.id);
      setRateFormName(rate.name);
      setRateFormProductId(rate.rate_product_id);
      setRateFormStatus(rate.status === "active" ? "published" : rate.status);
      setRateFormMemberOnly(rate.member_only === 1);
      setRateFormEyebrow(rate.eyebrow || "");
      setRateFormHeadline(rate.headline || "");
      setRateFormDescription(rate.description || "");
      setRateFormLongDescription(rate.long_description || "");
      setRateFormCtaLabel(rate.cta_label || "");
    } else {
      setRateFormId(null);
      setRateFormName("");
      setRateFormProductId("");
      setRateFormStatus("published");
      setRateFormMemberOnly(false);
      setRateFormEyebrow("");
      setRateFormHeadline("");
      setRateFormDescription("");
      setRateFormLongDescription("");
      setRateFormCtaLabel("");
    }
    setIsRateDialogOpen(true);
  };

  // Save Rate
  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateFormName.trim()) {
      setError("Rate name is required.");
      return;
    }
    if (!rateFormProductId.trim()) {
      setError("Mews Rate Product ID is required (commercial authority).");
      return;
    }

    setIsSavingRate(true);
    setError(null);
    try {
      const payload = {
        name: rateFormName.trim(),
        rate_product_id: rateFormProductId.trim(),
        status: rateFormStatus,
        member_only: rateFormMemberOnly ? 1 : 0,
        eyebrow: rateFormEyebrow.trim() || null,
        headline: rateFormHeadline.trim() || null,
        description: rateFormDescription.trim() || null,
        long_description: rateFormLongDescription.trim() || null,
        cta_label: rateFormCtaLabel.trim() || null,
        location_id: currentProperty && !currentProperty.isPortfolio ? currentProperty.id : null,
      };

      const url = rateFormId ? `/api/admin/rates/${encodeURIComponent(rateFormId)}` : "/api/admin/rates";
      const method = rateFormId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || `Failed to save rate (${res.status})`);
      }

      showNotification(`Commercial rate ${rateFormId ? "updated" : "created"} successfully.`);
      setIsRateDialogOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error saving rate");
    } finally {
      setIsSavingRate(false);
    }
  };

  // Delete Rate
  const handleDeleteRate = async (rate: RateItem) => {
    if (!confirm(`Delete commercial rate "${rate.name}"? This will also remove any associated merchandising card.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/rates/${encodeURIComponent(rate.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || `Failed to delete rate (${res.status})`);
      }
      showNotification("Commercial rate deleted successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error deleting rate");
    }
  };

  // Handle Artwork Upload
  const handleFileUpload = async (file: File) => {
    if (!cardFormRateId) {
      setError("Please select or save a rate first before uploading artwork.");
      return;
    }

    setIsUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("slot", uploadSlot);

      const res = await fetch(`/api/admin/rate-cards/artwork/${encodeURIComponent(cardFormRateId)}`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || `Upload failed (${res.status})`);
      }

      const result = (await res.json()) as { path: string };
      if (uploadSlot === "full") {
        setCardFormFullCardPath(result.path);
      } else if (uploadSlot === "compact") {
        setCardFormCompactCardPath(result.path);
      } else if (uploadSlot === "horizontal") {
        setCardFormHorizontalCardPath(result.path);
      }
      showNotification(`Uploaded ${uploadSlot} artwork: ${result.path}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload error");
    } finally {
      setIsUploading(false);
    }
  };

  // Filtered lists
  const filteredCards = useMemo(() => {
    if (!cardSearch.trim()) return cards;
    const q = cardSearch.toLowerCase();
    return cards.filter(
      (c) =>
        c.rate_name?.toLowerCase().includes(q) ||
        c.theme_name?.toLowerCase().includes(q) ||
        c.rate_product_id?.toLowerCase().includes(q) ||
        c.headline?.toLowerCase().includes(q)
    );
  }, [cards, cardSearch]);

  const filteredRates = useMemo(() => {
    if (!rateSearch.trim()) return rates;
    const q = rateSearch.toLowerCase();
    return rates.filter(
      (r) =>
        r.name?.toLowerCase().includes(q) ||
        r.rate_product_id?.toLowerCase().includes(q) ||
        r.headline?.toLowerCase().includes(q)
    );
  }, [rates, rateSearch]);

  return (
    <div className="flex flex-col gap-6">
      {/* Feature Flag Notice Banner */}
      {!rateCardsEnabled && (
        <section
          role="status"
          aria-label="Configurable Rate Cards availability"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs shadow-xs"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold text-foreground">
                Configurable Rate Cards Disabled (Preserved in D1)
              </p>
              <p className="text-muted-foreground leading-relaxed">
                The <code className="font-mono text-[11px]">booking.configurable_rate_cards</code> flag is OFF.
                Rate card merchandising assignments and guest display are inactive. All catalog
                records in D1 are preserved without data loss. Enable in Engine Options to activate.
              </p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings">Engine Options</Link>
          </Button>
        </section>
      )}

      {/* Notifications */}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}
      {successMsg && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Configured Cards</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-1.5">
              <LayoutGrid className="h-5 w-5 text-primary" />
              {cards.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Reusable merchandising cards in D1 catalog
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Commercial Rates</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-1.5">
              <Tag className="h-5 w-5 text-primary" />
              {rates.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Commercial identities linked to Mews authority
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Themes Available</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-1.5">
              <Palette className="h-5 w-5 text-primary" />
              {themes.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Ref themes for color, buttons & typography
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Feature Flag Status</CardDescription>
            <CardTitle className="text-base font-bold flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-full ${rateCardsEnabled ? "bg-emerald-500" : "bg-amber-500"}`} />
              {rateCardsEnabled ? "Active (Serving D1)" : "Disabled (Off)"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Governs guest rate presentation & mutations
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as "cards" | "rates")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <TabsList className="grid w-full max-w-xs grid-cols-2">
            <TabsTrigger value="cards" className="text-xs sm:text-sm">
              Rate Cards ({cards.length})
            </TabsTrigger>
            <TabsTrigger value="rates" className="text-xs sm:text-sm">
              Commercial Rates ({rates.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
              <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            {activeTab === "rates" && (
              <Button size="sm" onClick={() => handleOpenRateDialog()}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                New Rate
              </Button>
            )}
          </div>
        </div>

        {/* Tab 1: Rate Cards Catalog */}
        <TabsContent value="cards" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Filter rate cards..."
              value={cardSearch}
              onChange={(e) => setCardSearch(e.target.value)}
              className="h-8 w-64 rounded-md border border-input bg-background px-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <p className="text-xs text-muted-foreground">
              Presentation cards bind to commercial rates and reference themes.
            </p>
          </div>

          {filteredCards.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border p-8 text-center">
              <LayoutGrid className="h-8 w-8 text-muted-foreground" />
              <h3 className="mt-2 text-sm font-semibold text-foreground">No rate cards found</h3>
              <p className="mt-1 text-xs text-muted-foreground max-w-sm">
                {cardSearch
                  ? "No rate cards match your search criteria."
                  : "No reusable rate cards have been configured yet. Switch to the Commercial Rates tab to assign a card to a rate."}
              </p>
              {rates.length > 0 && !cardSearch && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => setActiveTab("rates")}
                >
                  View Commercial Rates to Assign
                </Button>
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredCards.map((card) => (
                <Card key={card.rate_id} className="flex flex-col justify-between">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                          {card.theme_name || card.theme_code || "Theme Unset"}
                        </span>
                        {card.default_card === 1 && (
                          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                            Default Card
                          </span>
                        )}
                        {card.is_default_theme === 1 && (
                          <span className="rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                            Default Theme
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {card.rate_product_id}
                      </span>
                    </div>
                    <CardTitle className="text-base font-semibold mt-2">
                      {card.rate_name}
                    </CardTitle>
                    {card.headline && (
                      <CardDescription className="text-xs line-clamp-1">
                        {card.headline}
                      </CardDescription>
                    )}
                  </CardHeader>

                  <CardContent className="space-y-2 text-xs">
                    <div className="rounded-md border border-border/60 bg-muted/20 p-2 space-y-1 font-mono text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Desktop Overlay:</span>
                        <span className="capitalize font-semibold text-foreground">
                          {card.desktop_overlay_position_code}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Mobile Overlay:</span>
                        <span className="capitalize font-semibold text-foreground">
                          {card.mobile_overlay_position_code}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Artwork Slots:</span>
                        <span className="text-foreground">
                          {[
                            card.full_card_path ? "Full" : null,
                            card.compact_card_path ? "Compact" : null,
                            card.horizontal_card_path ? "Horiz" : null,
                          ]
                            .filter(Boolean)
                            .join(", ") || "None"}
                        </span>
                      </div>
                    </div>
                  </CardContent>

                  <CardFooter className="flex items-center justify-between border-t border-border/50 py-2.5 text-xs">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEditCard(card)}
                      className="h-7 px-2 text-xs"
                    >
                      <Edit2 className="mr-1 h-3 w-3" />
                      Configure Card
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteCard(card)}
                      className="h-7 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950"
                      disabled={!rateCardsEnabled}
                    >
                      <Trash2 className="mr-1 h-3 w-3" />
                      Remove Presentation
                    </Button>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Commercial Rate Identity */}
        <TabsContent value="rates" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Filter commercial rates..."
              value={rateSearch}
              onChange={(e) => setRateSearch(e.target.value)}
              className="h-8 w-64 rounded-md border border-input bg-background px-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <p className="text-xs text-muted-foreground">
              Commercial rates own Mews rate product authority and commercial identity.
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground font-medium">
                  <tr>
                    <th className="p-3">Rate Name</th>
                    <th className="p-3">Mews Product ID</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Card Presentation</th>
                    <th className="p-3">CTA Label</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredRates.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-4 text-center text-muted-foreground">
                        No commercial rates found.
                      </td>
                    </tr>
                  ) : (
                    filteredRates.map((rate) => {
                      const hasCard = cards.some((c) => c.rate_id === rate.id);
                      return (
                        <tr key={rate.id} className="hover:bg-muted/20">
                          <td className="p-3 font-semibold text-foreground">
                            <div className="flex items-center gap-1.5">
                              {rate.name}
                              {rate.member_only === 1 && (
                                <span className="rounded bg-amber-500/10 px-1.5 py-0.2 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                  Member
                                </span>
                              )}
                            </div>
                            {rate.headline && (
                              <p className="text-[11px] font-normal text-muted-foreground truncate max-w-xs">
                                {rate.headline}
                              </p>
                            )}
                          </td>
                          <td className="p-3 font-mono text-[11px] text-muted-foreground">
                            {rate.rate_product_id}
                          </td>
                          <td className="p-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
                                rate.status === "active" || rate.status === "published"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {rate.status}
                            </span>
                          </td>
                          <td className="p-3">
                            {hasCard ? (
                              <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                                <CheckCircle2 className="h-3 w-3" />
                                Card Configured
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-[11px]">
                                Unassigned
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-muted-foreground">
                            {rate.cta_label || "Default (Book Now)"}
                          </td>
                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleAssignCardForRate(rate)}
                                className="h-7 px-2 text-xs"
                              >
                                {hasCard ? "Edit Card" : "Assign Card"}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenRateDialog(rate)}
                                className="h-7 px-2 text-xs"
                              >
                                <Edit2 className="h-3 w-3" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteRate(rate)}
                                className="h-7 px-2 text-xs text-red-600 hover:text-red-700"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Edit Rate Card Dialog */}
      <Dialog open={isCardDialogOpen} onOpenChange={setIsCardDialogOpen}>
        <DialogContent className="max-w-xl">
          <form onSubmit={handleSaveCard}>
            <DialogHeader>
              <DialogTitle>Configure Rate Card Presentation</DialogTitle>
              <DialogDescription>
                Assign theme styling, overlay positioning, and artwork paths to the commercial rate.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3 text-xs">
              {/* Rate Selection */}
              <div>
                <label className="block font-medium text-foreground mb-1">
                  Target Commercial Rate *
                </label>
                <select
                  value={cardFormRateId}
                  onChange={(e) => setCardFormRateId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background p-2 text-xs focus:ring-1 focus:ring-ring"
                  required
                >
                  <option value="">Select a rate...</option>
                  {rates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.rate_product_id})
                    </option>
                  ))}
                </select>
              </div>

              {/* Theme Selection */}
              <div>
                <label className="block font-medium text-foreground mb-1">
                  Theme Appearance *
                </label>
                <select
                  value={cardFormThemeId}
                  onChange={(e) => setCardFormThemeId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background p-2 text-xs focus:ring-1 focus:ring-ring"
                  required
                >
                  <option value="">Select a theme...</option>
                  {themes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </select>
              </div>

              {/* Overlay Positions */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-foreground mb-1">
                    Desktop Overlay Position
                  </label>
                  <select
                    value={cardFormDesktopPos}
                    onChange={(e) => setCardFormDesktopPos(e.target.value as "low" | "normal" | "high")}
                    className="w-full rounded-md border border-input bg-background p-2 text-xs focus:ring-1 focus:ring-ring"
                  >
                    {overlayPositions.map((pos) => (
                      <option key={pos.code} value={pos.code}>
                        {pos.name} ({pos.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-foreground mb-1">
                    Mobile Overlay Position
                  </label>
                  <select
                    value={cardFormMobilePos}
                    onChange={(e) => setCardFormMobilePos(e.target.value as "low" | "normal" | "high")}
                    className="w-full rounded-md border border-input bg-background p-2 text-xs focus:ring-1 focus:ring-ring"
                  >
                    {overlayPositions.map((pos) => (
                      <option key={pos.code} value={pos.code}>
                        {pos.name} ({pos.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Artwork Paths */}
              <div className="space-y-2 border-t border-border pt-3">
                <p className="font-semibold text-foreground">Card Artwork (Optional Paths or Uploads)</p>
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-0.5">
                    Full Card Artwork Path
                  </label>
                  <input
                    type="text"
                    value={cardFormFullCardPath}
                    onChange={(e) => setCardFormFullCardPath(e.target.value)}
                    placeholder="/assets/rates/cowboy-full.jpg"
                    className="w-full rounded-md border border-input bg-background p-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-0.5">
                    Compact Card Artwork Path
                  </label>
                  <input
                    type="text"
                    value={cardFormCompactCardPath}
                    onChange={(e) => setCardFormCompactCardPath(e.target.value)}
                    placeholder="/assets/rates/cowboy-compact.jpg"
                    className="w-full rounded-md border border-input bg-background p-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-muted-foreground mb-0.5">
                    Horizontal Card Artwork Path
                  </label>
                  <input
                    type="text"
                    value={cardFormHorizontalCardPath}
                    onChange={(e) => setCardFormHorizontalCardPath(e.target.value)}
                    placeholder="/assets/rates/cowboy-horiz.jpg"
                    className="w-full rounded-md border border-input bg-background p-2 text-xs font-mono"
                  />
                </div>

                {/* Upload Section */}
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-2.5">
                  <select
                    value={uploadSlot}
                    onChange={(e) => setUploadSlot(e.target.value as "full" | "compact" | "horizontal")}
                    className="rounded border border-input bg-background px-2 py-1 text-xs"
                  >
                    <option value="full">Upload to Full Slot</option>
                    <option value="compact">Upload to Compact Slot</option>
                    <option value="horizontal">Upload to Horizontal Slot</option>
                  </select>
                  <label className="cursor-pointer inline-flex items-center gap-1.5 rounded border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted">
                    <Upload className="h-3 w-3" />
                    {isUploading ? "Uploading..." : "Choose Image File"}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={isUploading || !cardFormRateId}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileUpload(file);
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-2 border-t border-border pt-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cardFormDefaultCard}
                    onChange={(e) => setCardFormDefaultCard(e.target.checked)}
                    className="rounded border-input text-primary focus:ring-primary"
                  />
                  <span className="font-medium text-foreground">
                    Set as Default Rate Card for Property
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cardFormDefaultTheme}
                    onChange={(e) => setCardFormDefaultTheme(e.target.checked)}
                    className="rounded border-input text-primary focus:ring-primary"
                  />
                  <span className="font-medium text-foreground">
                    Set as Default Theme for Rate Cards
                  </span>
                </label>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsCardDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSavingCard || !rateCardsEnabled}
              >
                {isSavingCard ? "Saving..." : "Save Rate Card"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create/Edit Rate Dialog */}
      <Dialog open={isRateDialogOpen} onOpenChange={setIsRateDialogOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleSaveRate}>
            <DialogHeader>
              <DialogTitle>{rateFormId ? "Edit Commercial Rate" : "New Commercial Rate"}</DialogTitle>
              <DialogDescription>
                Define commercial identity and Mews rate product authority.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-3 text-xs">
              <div>
                <label className="block font-medium text-foreground mb-1">Rate Name *</label>
                <input
                  type="text"
                  value={rateFormName}
                  onChange={(e) => setRateFormName(e.target.value)}
                  placeholder="e.g. Best Flexible Rate"
                  className="w-full rounded-md border border-input bg-background p-2 text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1">
                  Mews Rate Product ID * (Authority)
                </label>
                <input
                  type="text"
                  value={rateFormProductId}
                  onChange={(e) => setRateFormProductId(e.target.value)}
                  placeholder="e.g. rate-flex-01 or Mews UUID"
                  className="w-full rounded-md border border-input bg-background p-2 text-xs font-mono"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-foreground mb-1">Status</label>
                  <select
                    value={rateFormStatus === "active" ? "published" : rateFormStatus}
                    onChange={(e) => setRateFormStatus(e.target.value as "published" | "draft" | "archived")}
                    className="w-full rounded-md border border-input bg-background p-2 text-xs"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-foreground mb-1">Member Only</label>
                  <select
                    value={rateFormMemberOnly ? "1" : "0"}
                    onChange={(e) => setRateFormMemberOnly(e.target.value === "1")}
                    className="w-full rounded-md border border-input bg-background p-2 text-xs"
                  >
                    <option value="0">Public Rate</option>
                    <option value="1">Member Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1">Eyebrow</label>
                <input
                  type="text"
                  value={rateFormEyebrow}
                  onChange={(e) => setRateFormEyebrow(e.target.value)}
                  placeholder="e.g. Special Offer"
                  className="w-full rounded-md border border-input bg-background p-2 text-xs"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1">Headline</label>
                <input
                  type="text"
                  value={rateFormHeadline}
                  onChange={(e) => setRateFormHeadline(e.target.value)}
                  placeholder="e.g. Stay longer, save more"
                  className="w-full rounded-md border border-input bg-background p-2 text-xs"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1">CTA Label</label>
                <input
                  type="text"
                  value={rateFormCtaLabel}
                  onChange={(e) => setRateFormCtaLabel(e.target.value)}
                  placeholder="Default: Select Rate"
                  className="w-full rounded-md border border-input bg-background p-2 text-xs"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1">Short Description</label>
                <textarea
                  value={rateFormDescription}
                  onChange={(e) => setRateFormDescription(e.target.value)}
                  rows={2}
                  placeholder="Short merchandising description..."
                  className="w-full rounded-md border border-input bg-background p-2 text-xs"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsRateDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSavingRate}>
                {isSavingRate ? "Saving..." : "Save Rate"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
