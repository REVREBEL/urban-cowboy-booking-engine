import { useEffect, useState } from "react";
import { ProductionRateTray } from "@/components/rates/ProductionBasicRateTray";
import type { RateCardConfig } from "@/types/rate-card";
import type { PolicyLanguage } from "@/types/policy-language";
import { api, d1LocationIdForProperty } from "../lib/api";
import { useBooking } from "../state/booking";

export function Rates() {
  const {
    selectedRoom,
    selectedRate,
    roomTypeId,
    hydrating,
    checkIn,
    nightsCount,
    selectRoomRate,
    goTo,
    properties,
  } = useBooking();
  const [rateCardConfigs, setRateCardConfigs] = useState<RateCardConfig[]>([]);
  const [policyLanguage, setPolicyLanguage] = useState<Partial<PolicyLanguage>>({});

  // Property-scoped Wordsmith policy copy: resolve the selected room's Mews
  // property to its D1 location and refetch whenever the property changes.
  const policyProperty = selectedRoom?.property ?? properties?.[0];
  useEffect(() => {
    let active = true;
    void (async () => {
      const locationId = await d1LocationIdForProperty(policyProperty);
      const labels = await api.policyLanguage(locationId);
      if (active) setPolicyLanguage(labels);
    })();
    return () => { active = false; };
  }, [policyProperty]);

  useEffect(() => {
    let active = true;

    void api.rateCards().then((cards) => {
      if (active) setRateCardConfigs(cards);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // During URL rehydration the room id is available before the ShapedRoom is
    // restored. Do not bounce a valid Rates deep link back to Results in that gap.
    if (!hydrating && !selectedRoom && !roomTypeId) goTo("results");
  }, [hydrating, selectedRoom, roomTypeId, goTo]);

  if (!selectedRoom) return null;

  return (
    <ProductionRateTray
      roomName={selectedRoom.name}
      checkIn={checkIn}
      nights={nightsCount}
      rates={selectedRoom.rates}
      configs={rateCardConfigs}
      policyLanguage={policyLanguage}
      selectedRateId={selectedRate?.rateId ?? null}
      onSelectRate={(rate) => {
        selectRoomRate(selectedRoom, rate);
        goTo("guest");
      }}
      onChangeRoom={() => goTo("results")}
    />
  );
}
