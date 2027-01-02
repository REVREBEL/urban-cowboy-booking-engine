import { useMemo, useState } from "react";
import { ReservationSummary } from "@components/global/ui";
import { t } from "@lib/content/i18n";
import { EXTRAS_FILTERS, filterForAddOn, type ExtrasFilter } from "@lib/extras/addonSmartLogic";
import { Badge, Button, Card } from "@primitives";
import { IconArrowLeft, IconCheck } from "@tabler/icons-react";
import type { AddonSchedulePreference, MerchandisedAddOn } from "@/types/add-on-cms";
import { AddonCard } from "./AddonCard";
import { AddonCustomizerModal } from "./AddonCustomizerModal";

export interface ExtrasStepProps {
  products: readonly MerchandisedAddOn[];
  imageBaseUrl: string;
  selectedProductIds: readonly string[];
  selectedDisplayByProduct: Record<string, string>;
  preferences: Record<string, AddonSchedulePreference>;
  lockedProductIds: ReadonlySet<string>;
  nightsCount: number;
  guestsCount: number;
  checkIn: string;
  checkOut: string;
  roomName?: string | null;
  rateName?: string | null;
  extrasTotal: number;
  currency: string;
  airportTransfer: boolean;
  showAirportTransfer?: boolean;
  onToggleAirportTransfer: () => void;
  onToggle: (product: MerchandisedAddOn) => void;
  onSavePreference: (product: MerchandisedAddOn, preference: AddonSchedulePreference) => void;
  onProceedToPay: () => void;
  onBack: () => void;
}

export function ExtrasStep({
  products,
  imageBaseUrl,
  selectedProductIds,
  selectedDisplayByProduct,
  preferences,
  lockedProductIds,
  nightsCount,
  guestsCount,
  checkIn,
  checkOut,
  roomName,
  rateName,
  extrasTotal,
  currency,
  airportTransfer,
  showAirportTransfer = false,
  onToggleAirportTransfer,
  onToggle,
  onSavePreference,
  onProceedToPay,
  onBack,
}: ExtrasStepProps) {
  const [activeFilter, setActiveFilter] = useState<ExtrasFilter>("all");
  const [customizingAddon, setCustomizingAddon] = useState<MerchandisedAddOn | null>(null);

  const firstDisplayForProduct = useMemo(() => {
    const map = new Map<string, string>();
    for (const product of products) {
      if (!map.has(product.id)) map.set(product.id, product.displayId);
    }
    return map;
  }, [products]);

  const isSelected = (product: MerchandisedAddOn) =>
    selectedProductIds.includes(product.id) &&
    (selectedDisplayByProduct[product.id] ?? firstDisplayForProduct.get(product.id)) ===
      product.displayId;

  const filteredProducts = useMemo(
    () =>
      activeFilter === "all"
        ? products
        : products.filter((product) => filterForAddOn(product) === activeFilter),
    [activeFilter, products],
  );

  const totalSelectedCount = selectedProductIds.length;
  const customizedSelectedCount = selectedProductIds.filter((productId) => {
    const displayId = selectedDisplayByProduct[productId] ?? firstDisplayForProduct.get(productId);
    return Boolean(displayId && preferences[displayId]);
  }).length;

  return (
    <div className="mx-auto w-full max-w-400 px-4 py-8 sm:px-6 lg:px-8">
      <Button
        type="button"
        variant="transparent"
        color="dark"
        size="xs"
        onClick={onBack}
        leadingIcon={<IconArrowLeft className="size-4" aria-hidden="true" />}
        className="mb-6 px-0 uppercase tracking-widest text-smoke-fade hover:text-cowboy-umber"
      >
        Back to Guest Details
      </Button>

      <div className="mb-8 flex flex-col gap-6 border-b border-alpine-linen pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <span className="mb-1 block font-label text-xs font-bold uppercase tracking-widest text-copper">
            Step 4 of 5 · Curated Add-ons &amp; Experiences
          </span>
          <h1 className="font-heading text-3xl uppercase tracking-tight text-smoke sm:text-4xl lg:text-5xl">
            Add-ons &amp; Personal Touches
          </h1>
          <p className="mt-2 max-w-2xl font-body text-sm text-alpine-linen-900 sm:text-base">
            From fresh Catskill bouquets waiting in your room to celebration cakes and artisan
            provisions, schedule every detail and add custom notes for our front desk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter add-ons">
          {EXTRAS_FILTERS.map((tab) => (
            <Button
              key={tab.id}
              type="button"
              variant={activeFilter === tab.id ? "filled" : "outline"}
              color="dark"
              size="xs"
              rounded
              aria-pressed={activeFilter === tab.id}
              onClick={() => setActiveFilter(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      </div>

      {showAirportTransfer ? (
        <section className="mb-8">
          <div className="mb-3 flex items-center gap-3">
            <span className="h-5 w-1 rounded-full bg-oxidized-teal" aria-hidden="true" />
            <h2 className="font-heading text-lg uppercase text-smoke">
              {t("extras.serviceSection")}
            </h2>
          </div>
          <Card
            className={`flex items-start gap-3 border p-4 transition ${
              airportTransfer
                ? "border-oxidized-teal bg-oxidized-teal/5 ring-1 ring-oxidized-teal"
                : "border-alpine-linen bg-paper"
            }`}
          >
            <Button
              type="button"
              variant={airportTransfer ? "filled" : "outline"}
              color="dark"
              size="xs"
              aria-pressed={airportTransfer}
              aria-label={t("extras.transferTitle")}
              onClick={onToggleAirportTransfer}
              className="mt-0.5 size-6 shrink-0 rounded-md p-0!"
            >
              {airportTransfer ? <IconCheck className="size-3.5" aria-hidden="true" /> : null}
            </Button>
            <div className="min-w-0 flex-1">
              <p className="font-label text-sm uppercase text-smoke">{t("extras.transferTitle")}</p>
              <p className="mt-1 font-body text-sm text-alpine-linen-900">
                {t("extras.transferDesc")}
              </p>
            </div>
            <Badge variant="outline" className="shrink-0">
              {t("extras.transferBadge")}
            </Badge>
          </Card>
        </section>
      ) : null}

      {filteredProducts.length > 0 ? (
        <div className="mb-20 grid grid-cols-1 justify-items-center gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredProducts.map((addon) => (
            <AddonCard
              key={addon.displayId}
              product={addon}
              imageBaseUrl={imageBaseUrl}
              selected={isSelected(addon)}
              locked={lockedProductIds.has(addon.id)}
              nightsCount={nightsCount}
              guestsCount={guestsCount}
              preference={preferences[addon.displayId]}
              onToggle={() => onToggle(addon)}
              onOpenCustomize={
                lockedProductIds.has(addon.id) ? undefined : () => setCustomizingAddon(addon)
              }
            />
          ))}
        </div>
      ) : (
        <Card className="mb-20 border border-alpine-linen bg-paper p-10 text-center font-body text-sm text-smoke-fade">
          No add-ons in this category yet.
        </Card>
      )}

      <ReservationSummary
        roomName={roomName}
        rateName={rateName}
        nightsCount={nightsCount}
        extrasTotal={extrasTotal}
        selectedCount={totalSelectedCount}
        customizedCount={customizedSelectedCount}
        currency={currency}
        ctaLabel={totalSelectedCount > 0 ? "Continue to Payment" : "Skip extras"}
        onCta={onProceedToPay}
      />

      {customizingAddon ? (
        <AddonCustomizerModal
          isOpen
          addon={customizingAddon}
          imageBaseUrl={imageBaseUrl}
          searchCriteria={{ checkIn, checkOut, nights: nightsCount }}
          currentPreference={preferences[customizingAddon.displayId]}
          onSave={(preference) => onSavePreference(customizingAddon, preference)}
          onClose={() => setCustomizingAddon(null)}
        />
      ) : null}
    </div>
  );
}
