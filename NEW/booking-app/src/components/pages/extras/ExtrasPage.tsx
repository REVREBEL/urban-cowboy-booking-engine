import { useEffect, useMemo, useState } from "react";
import { extrasApi } from "@lib/api/transport";
import { useBooking } from "@lib/booking/bookingContext";
import { mergeAddOnMerchandising } from "@lib/extras/addOnMerchandising";
import { defaultAddOnPreference, normalizeAddOnPreference } from "@lib/extras/addonSmartLogic";
import {
  isHotelIncludedMeal,
  isReveillonProduct,
  mandatoryReveillon,
} from "@lib/extras/extrasFiltering";
import { clampRequestedUnits, normalizeExtraQuantity } from "@lib/extras/extrasMerchandising";
import type {
  AddOnCmsItem,
  AddonSchedulePreference,
  MerchandisedAddOn,
} from "@/types/add-on-cms";
import { ExtrasStep } from "./ExtrasStep";
import { PhotoExtrasStep } from "./PhotoExtrasStep";

export interface ExtrasPageProps {
  photoMode?: boolean;
}

export function ExtrasPage({ photoMode = false }: ExtrasPageProps) {
  const [cmsAddOns, setCmsAddOns] = useState<AddOnCmsItem[]>([]);
  const {
    hydrating,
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
    if (!hydrating && (!selectedRoom || !selectedRate)) {
      goTo("results");
    }
  }, [hydrating, selectedRoom, selectedRate, goTo]);

  useEffect(() => {
    let alive = true;
    setCmsAddOns([]);
    if (!selectedRoom?.property) return;
    void extrasApi.addOns(selectedRoom.property).then((items) => {
      if (alive) setCmsAddOns(items);
    });
    return () => {
      alive = false;
    };
  }, [selectedRoom?.property]);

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

  const visibleProducts = useMemo(() => {
    const isHotel = selectedRoom?.property === "hotel";
    const filtered = merchandisedProducts.filter(
      (product) =>
        (!product.property || product.property === selectedRoom?.property) &&
        !(isHotel && isHotelIncludedMeal(product)) &&
        (!isReveillonProduct(product) || forcedReveillonIds.has(product.id)),
    );
    return filtered.sort(
      (a, b) =>
        (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
        a.displayId.localeCompare(b.displayId),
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
      selectedAddOnDisplayByProduct[product.id] ?? firstDisplayForProduct.get(product.id);

    if (selected && selectedDisplay === product.displayId) {
      toggleProduct(product.id);
      setProductPresentation(product.id, null);
      setSelectedAddOnDisplay(product.id, null);
      return;
    }

    const sameProductAliases = visibleProducts.filter((item) => item.id === product.id);
    const newAliasCap = product.enableQuantity && product.quantityCap ? product.quantityCap : 1;

    setSelectedAddOnDisplay(product.id, product.displayId);
    setProductPresentation(product.id, {
      name: product.name,
      description: product.description,
    });

    if (!addonPreferences[product.displayId]) {
      setAddonPreference(
        product.displayId,
        defaultAddOnPreference(product, { checkIn, checkOut, nights: nightsCount }),
      );
    }

    const newAliasPref = addonPreferences[product.displayId];
    if (newAliasPref?.requestedUnits && newAliasPref.requestedUnits > newAliasCap) {
      setAddonPreference(product.displayId, {
        ...newAliasPref,
        requestedUnits: newAliasCap,
        requestedUnitsCap: newAliasCap,
      });
    }

    for (const alias of sameProductAliases) {
      if (alias.displayId === product.displayId) continue;
      const aliasPref = addonPreferences[alias.displayId];
      if (aliasPref?.requestedUnits && aliasPref.requestedUnits > 1) {
        setAddonPreference(alias.displayId, {
          ...aliasPref,
          requestedUnits: 1,
          requestedUnitsCap: 1,
        });
      }
    }

    if (!selected) toggleProduct(product.id);
  };

  const savePreference = (product: MerchandisedAddOn, preference: AddonSchedulePreference) => {
    const quantityPolicy = normalizeExtraQuantity({
      enableQuantity: product.enableQuantity ?? null,
      quantityCap: product.quantityCap ?? null,
    });
    const normalized = normalizeAddOnPreference(
      product,
      { checkIn, checkOut, nights: nightsCount },
      preference,
    );
    setAddonPreference(
      product.displayId,
      quantityPolicy.enabled
        ? {
            ...normalized,
            requestedUnits: clampRequestedUnits(quantityPolicy, normalized.requestedUnits),
            requestedUnitsCap: quantityPolicy.cap,
          }
        : { ...normalized, requestedUnits: undefined, requestedUnitsCap: undefined },
    );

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

  if (hydrating || !selectedRoom || !selectedRate) return null;

  if (photoMode) {
    return (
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
  }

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
      showAirportTransfer={false}
      onToggleAirportTransfer={() => setAirportTransfer(!airportTransfer)}
      onToggle={toggleDisplayProduct}
      onSavePreference={savePreference}
      onProceedToPay={() => goTo("payment")}
      onBack={() => goTo("guest")}
    />
  );
}
