import { useEffect, useState } from "react";
import { ProductionRateTray } from "@/components/rates/ProductionBasicRateTray";
import type { RateCardConfig } from "@/types/rate-card";
import type { PolicyLanguage } from "@/types/policy-language";
import { api } from "../lib/api";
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

  // Property-scoped Wordsmith policy copy: the Worker resolves the selected
  // room's Mews property to its canonical D1 location; refetch on change.
  const policyProperty = selectedRoom?.property ?? properties?.[0];
  useEffect(() => {
    let active = true;
    void api.policyLanguage(policyProperty).then((labels) => {
      if (active) setPolicyLanguage(labels);
    });
    return () => { active = false; };
  }, [policyProperty]);

  useEffect(() => {
    let active = true;

    void api.rateCards(policyProperty).then((cards) => {
      if (active) setRateCardConfigs(cards);
    });

    return () => {
      active = false;
    };
  }, [policyProperty]);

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
