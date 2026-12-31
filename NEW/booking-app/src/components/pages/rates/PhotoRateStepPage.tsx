import { useEffect, useState } from "react";
import { SmartImage } from "@components/global/ui";
import { isStudioRoute, ratesApi, roomsApi } from "@lib/api/transport";
import { useBooking } from "@lib/booking/bookingContext";
import { photoGalleryForRoom, photoSourceFromUrl } from "@lib/rooms/photoGalleries";
import { toPhotoTourRoom } from "@lib/rooms/photoTourRooms";
import type { PolicyLanguage } from "@/types/policy-language";
import type { RateCardConfig } from "@/types/rate-card";
import type { RoomTypeCmsGalleryMap } from "@/types/room-type-cms";
import { ProductionRateTray } from "./ProductionRateTray";

export function PhotoRateStepPage() {
  const {
    selectedRoom,
    selectedRate,
    roomTypeId,
    hydrating,
    checkIn,
    nightsCount,
    imageBaseUrl,
    selectRoomRate,
    goTo,
    properties,
  } = useBooking();
  const studio = isStudioRoute();
  const [configs, setConfigs] = useState<RateCardConfig[]>([]);
  const [policyLanguage, setPolicyLanguage] = useState<Partial<PolicyLanguage>>({});
  const [galleries, setGalleries] = useState<RoomTypeCmsGalleryMap>({});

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
      if (active) setConfigs(cards);
    });
    return () => {
      active = false;
    };
  }, [policyProperty]);

  useEffect(() => {
    let active = true;
    void roomsApi.roomTypeReviews(policyProperty).then((content) => {
      if (active) setGalleries(content.galleries ?? {});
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

  const photo = toPhotoTourRoom(
    selectedRoom,
    imageBaseUrl,
    photoGalleryForRoom(selectedRoom.roomTypeId, galleries, studio),
    photoSourceFromUrl(),
  );
  const heroImage = photo.images[photo.images.length > 1 ? 1 : 0] ?? null;

  return (
    <section
      className="relative min-h-dvh overflow-hidden bg-smoke text-paper"
      data-photo-rate-step
    >
      {heroImage ? (
        <>
          <SmartImage
            src={heroImage}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
            fetchPriority="high"
          />
          <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-smoke via-smoke/70 to-smoke/15" />
        </>
      ) : null}

      <div className="relative z-10 pt-36 sm:pt-48 lg:pt-60">
        <ProductionRateTray
          roomName={selectedRoom.name}
          checkIn={checkIn}
          nights={nightsCount}
          rates={selectedRoom.rates}
          configs={configs}
          policyLanguage={policyLanguage}
          selectedRateId={selectedRate?.rateId ?? null}
          showChangeRoomAction={false}
          invertedHeader
          onSelectRate={(rate) => {
            selectRoomRate(selectedRoom, rate);
            goTo("extras");
          }}
          onChangeRoom={() => goTo("results")}
        />
      </div>
    </section>
  );
}
