import { useEffect, useState } from "react";
import { ratesApi } from "@lib/api/transport";
import { useBooking } from "@lib/booking/bookingContext";
import type { PolicyLanguage } from "@/types/policy-language";
import type { RateCardConfig } from "@/types/rate-card";
import { ProductionRateTray } from "./ProductionRateTray";

export function RatesPage() {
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

  const policyProperty = selectedRoom?.property ?? properties[0];

  useEffect(() => {
    let active = true;
    void ratesApi.policyLanguage(policyProperty).then((labels) => {
      if (active) setPolicyLanguage(labels);
    });
    return () => {
      active = false;
    };
  }, [policyProperty]);

  useEffect(() => {
    let active = true;
    void ratesApi.rateCards(policyProperty).then((cards) => {
      if (active) setRateCardConfigs(cards);
    });
    return () => {
      active = false;
    };
  }, [policyProperty]);

  useEffect(() => {
    if (!hydrating && !selectedRoom && !roomTypeId) {
      goTo("results");
    }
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
