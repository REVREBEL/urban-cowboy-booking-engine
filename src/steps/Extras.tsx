import { useEffect, useMemo, useState } from "react";
import { useBooking } from "../state/booking";
import { api } from "../lib/api";
import { mergeAddOnMerchandising } from "../lib/addOnMerchandising";
import {
  isHotelIncludedMeal,
  mandatoryReveillon,
  isReveillonProduct,
} from "../lib/shaping";
import { ExtrasStep } from "@/components/booking/extras/ExtrasStep";
import { PhotoExtrasStep } from "@/journey/PhotoExtrasStep";
import {
  defaultAddOnPreference,
  normalizeAddOnPreference,
} from "@/components/booking/extras/addon-smart-logic";
import type { AddonSchedulePreference } from "@/components/booking/extras/addon-types";
import type { AddOnCmsItem, MerchandisedAddOn } from "@/types/add-on-cms";
import { BOOKING_FEATURES } from "@/config/bookingFeatures";

const SHOW_API_DEBUGGER =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_API_DEBUGGER === "true";

export function Extras({ photoMode = false }: { photoMode?: boolean } = {}) {
  const [cmsAddOns, setCmsAddOns] = useState<AddOnCmsItem[]>([]);
  const {
    products,
    productIds,
    toggleProduct,
    setProductPresentation,
    addonPreferences,
    selectedAddOnDisplayByProduct,
    setAddonPreference,
    setSelectedAddOnDisplay,
    airportTransfer,
    setAirportTransfer,
    imageBaseUrl,
    nightsCount,
    guestsCount,
    checkIn,
    checkOut,
    selectedRoom,
    selectedRate,
    productsTotal,
    currency,
    goTo,
  } = useBooking();

  useEffect(() => {
    if (!selectedRoom || !selectedRate) goTo("results");
  }, [selectedRoom, selectedRate, goTo]);

  useEffect(() => {
    let alive = true;
    void api.addOns().then((items) => {
      if (alive) setCmsAddOns(items);
    });

    if (SHOW_API_DEBUGGER) {
      void api.productCatalogDebug().catch(() => undefined);
    }

    return () => {
      alive = false;
    };
  }, []);

  const merchandisedProducts = useMemo(
    () => mergeAddOnMerchandising(products, cmsAddOns),
    [products, cmsAddOns],
  );

  const forcedReveillonIds = useMemo(() => {
    const property = selectedRoom?.property ?? null;
    return new Set(
      [
        mandatoryReveillon(products, property, "noel", checkIn, checkOut),
        mandatoryReveillon(products, property, "sylvestre", checkIn, checkOut),
      ]
        .filter((product): product is NonNullable<typeof product> => Boolean(product))
        .map((product) => product.id),
    );
  }, [products, selectedRoom, checkIn, checkOut]);

  // COW-158: Mapping from Mews property key to D1 location ID.
  // Mews property keys (e.g., "hotel", "creole", "villas") -> D1 location IDs (e.g., "fixture-location", "second-location").
  const MEWS_PROPERTY_TO_LOCATION_ID: Record<string, string> = {
    hotel: "fixture-location",
    creole: "second-location",
    villas: "third-location",
  };

  const visibleProducts = useMemo(() => {
    const isHotel = selectedRoom?.property === "hotel";
    const selectedProperty = selectedRoom?.property ?? null;
    // Map Mews property key to D1 location ID for merchandising scope filtering.
    const selectedLocationId = selectedProperty ? MEWS_PROPERTY_TO_LOCATION_ID[selectedProperty] : null;
    const filtered = merchandisedProducts.filter(
      (product) =>
        // Property scope: Mews property filter
        (!product.property || product.property === selectedRoom?.property) &&
        !(isHotel && isHotelIncludedMeal(product)) &&
        (!isReveillonProduct(product) || forcedReveillonIds.has(product.id)) &&
        // COW-158: merchandising property scope via locationIds.
        // If locationIds is populated, the extra is only available at those properties.
        // Empty or null locationIds means tenant-wide (available everywhere).
        (!product.locationIds || product.locationIds.length === 0 ||
          (selectedLocationId && product.locationIds.includes(selectedLocationId))),
    );
    // COW-158 merchandising order: sort_order → resolved name → id.
    // Rows without a canonical sort order sort after those with one.
    // Tie-break by resolved display name then by stable id so alias cards
    // sharing a Mews product have deterministic order.
    return filtered.sort(
      (a, b) =>
        (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
        a.id.localeCompare(b.id),
    );
  }, [merchandisedProducts, selectedRoom, forcedReveillonIds]);

  const firstDisplayForProduct = useMemo(() => {
    const map = new Map<string, string>();
    for (const product of visibleProducts) {
      if (!map.has(product.id)) map.set(product.id, product.displayId);
    }
    return map;
  }, [visibleProducts]);

  const toggleDisplayProduct = (product: MerchandisedAddOn) => {
    const selected = productIds.includes(product.id);
    const selectedDisplay =
      selectedAddOnDisplayByProduct[product.id] ??
      firstDisplayForProduct.get(product.id);

    if (selected && selectedDisplay === product.displayId) {
      toggleProduct(product.id);
      setProductPresentation(product.id, null);
      setSelectedAddOnDisplay(product.id, null);
      return;
    }

    // COW-158: per-product quantity ceiling. When switching aliases for the
    // same Mews product, clamp the new alias's requestedUnits to its cap and
    // clear the previous alias's requestedUnits for the same product.
    const mewsProductId = product.id;
    const sameProductAliases = mewsProductId
      ? visibleProducts.filter((p) => p.id === mewsProductId)
      : [];
    const newAliasCap = product.enableQuantity && product.quantityCap
      ? product.quantityCap
      : 1;

    setSelectedAddOnDisplay(product.id, product.displayId);
    setProductPresentation(product.id, {
      name: product.name,
      description: product.description,
    });

    if (!addonPreferences[product.displayId]) {
      setAddonPreference(
        product.displayId,
        defaultAddOnPreference(product, {
          checkIn,
          checkOut,
          nights: nightsCount,
        }),
      );
    }
    // Clamp the newly selected alias's quantity to its cap (default 1).
    const newAliasPref = addonPreferences[product.displayId];
    if (newAliasPref && newAliasPref.requestedUnits && newAliasPref.requestedUnits > newAliasCap) {
      setAddonPreference(product.displayId, { ...newAliasPref, requestedUnits: newAliasCap });
    }

    // Clear stale requestedUnits on sibling aliases for the same Mews product.
    for (const alias of sameProductAliases) {
      if (alias.displayId === product.displayId) continue;
      const aliasPref = addonPreferences[alias.displayId];
      if (aliasPref?.requestedUnits && aliasPref.requestedUnits > 1) {
        setAddonPreference(alias.displayId, { ...aliasPref, requestedUnits: 1 });
      }
    }

    // Multiple Webflow cards may intentionally share one Mews Product ID for
    // demo merchandising. Changing aliases changes presentation only; the Mews
    // product remains selected exactly once.
    if (!selected) toggleProduct(product.id);
  };

  const savePreference = (
    product: MerchandisedAddOn,
    preference: AddonSchedulePreference,
  ) => {
    setAddonPreference(
      product.displayId,
      normalizeAddOnPreference(
        product,
        { checkIn, checkOut, nights: nightsCount },
        preference,
      ),
    );
    // COW-158: the approved quantity ceiling is per Mews product, per room,
    // per stay. Alias cards share one Mews product and only one presentation is
    // active, so clear any stale request on its sibling cards.
    for (const alias of visibleProducts) {
      if (alias.id !== product.id || alias.displayId === product.displayId) continue;
      const aliasPreference = addonPreferences[alias.displayId];
      if (aliasPreference?.requestedUnits && aliasPreference.requestedUnits > 1) {
        setAddonPreference(alias.displayId, { ...aliasPreference, requestedUnits: 1 });
      }
    }
    setSelectedAddOnDisplay(product.id, product.displayId);
    setProductPresentation(product.id, {
      name: product.name,
      description: product.description,
    });
    if (!productIds.includes(product.id)) toggleProduct(product.id);
  };

  if (!selectedRoom || !selectedRate) return null;

  if (photoMode) return (
    <PhotoExtrasStep
      products={visibleProducts}
      selectedProductIds={productIds}
      selectedDisplayByProduct={selectedAddOnDisplayByProduct}
      lockedProductIds={forcedReveillonIds}
      preferences={addonPreferences}
      imageBaseUrl={imageBaseUrl}
      currency={currency}
      total={productsTotal}
      roomName={selectedRoom.name}
      checkIn={checkIn}
      checkOut={checkOut}
      nights={nightsCount}
      guestsCount={guestsCount}
      onToggle={toggleDisplayProduct}
      onSavePreference={savePreference}
      onNext={() => goTo("guest")}
      onBack={() => goTo("rates")}
    />
  );

  return (
    <ExtrasStep
      products={visibleProducts}
      imageBaseUrl={imageBaseUrl}
      selectedProductIds={productIds}
      selectedDisplayByProduct={selectedAddOnDisplayByProduct}
      preferences={addonPreferences}
      lockedProductIds={forcedReveillonIds}
      nightsCount={nightsCount}
      guestsCount={guestsCount}
      checkIn={checkIn}
      checkOut={checkOut}
      roomName={selectedRoom.name}
      rateName={selectedRate.name}
      extrasTotal={productsTotal}
      currency={currency}
      airportTransfer={airportTransfer}
      showAirportTransfer={BOOKING_FEATURES.airportTransfer}
      onToggleAirportTransfer={() => setAirportTransfer(!airportTransfer)}
      onToggle={toggleDisplayProduct}
      onSavePreference={savePreference}
      onProceedToPay={() => goTo("payment")}
      onBack={() => goTo("guest")}
    />
  );
}
