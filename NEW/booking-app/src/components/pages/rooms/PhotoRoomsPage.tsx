import { useEffect, useMemo, useState } from "react";
import { errorMessage, isStudioRoute, roomsApi } from "@lib/api/transport";
import { useBooking } from "@lib/booking/bookingContext";
import { getLang } from "@lib/utils/lang";
import { buildRooms } from "@lib/rooms/shaping";
import { photoGalleryForRoom, photoSourceFromUrl, studioEditorialRoomTypeId } from "@lib/rooms/photoGalleries";
import { toDetailRoom, toPhotoTourRoom } from "@lib/rooms/photoTourRooms";
import { rankRecommendedRooms } from "@lib/rooms/roomMatching";
import { studioPhotoRoomCatalog } from "@lib/rooms/studioFixtures";
import { parseRecommendationPreferences, writeRecommendationPreferencesToUrl } from "@lib/rooms/topMatch";
import { Button, Card, Spinner } from "@primitives";
import type { BuildingCmsMap } from "@/types/building-cms";
import type { RoomType, SearchCriteria, ShapedRoom } from "@/types/mews";
import type { RecommendationPreferences } from "@/types/merchandising";
import type { GuestRoomContent } from "@/types/room-type-cms";
import type { MultiRoomLayout } from "@/types/site-settings";
import { PhotoJournal } from "./PhotoJournal";
import { PhotoRoomStage } from "./PhotoRoomStage";
import { RoomDetailModal } from "./RoomDetailModal";

export interface PhotoRoomsPageProps {
  multiRoomLayout?: MultiRoomLayout;
  comparisonEnabled?: boolean;
}

function hydrateRoomsWithCms(rooms: ShapedRoom[], content: GuestRoomContent): ShapedRoom[] {
  return rooms.map((room) => {
    const desc = content.descriptions[room.roomTypeId];
    return desc
      ? {
          ...room,
          cmsShortDescription: desc.shortDescription ?? room.cmsShortDescription,
          cmsLongDescription: desc.longDescription ?? room.cmsLongDescription,
        }
      : room;
  });
}

export function PhotoRoomsPage({
  multiRoomLayout = "list",
  comparisonEnabled = false,
}: PhotoRoomsPageProps) {
  const {
    checkIn,
    checkOut,
    adults,
    children,
    infants,
    accessible,
    voucherCode,
    properties,
    hotel,
    imageBaseUrl,
    nightsCount,
    guestsCount,
    availableRooms,
    setAvailableRooms,
    selectRoom,
    goTo,
  } = useBooking();

  const studio = isStudioRoute();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buildings, setBuildings] = useState<BuildingCmsMap>({});
  const [roomContent, setRoomContent] = useState<GuestRoomContent>({
    reviews: {},
    descriptions: {},
    galleries: {},
    amenities: {},
    hotspots: {},
    hotspotsByRoom: {},
  });
  const [detailRoom, setDetailRoom] = useState<RoomType | null>(null);
  const [showJournal, setShowJournal] = useState(() =>
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("photoPath") === "journal"
      : false,
  );
  const [preferences, setPreferences] = useState<RecommendationPreferences | null>(() =>
    typeof window !== "undefined"
      ? parseRecommendationPreferences(window.location.search, { adults, children })
      : null,
  );

  useEffect(() => {
    if (!studio && !hotel) return;
    const controller = new AbortController();
    let active = true;

    async function load() {
      if (!studio && (!checkIn || !checkOut)) {
        goTo("dates");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const [bldgRes, contentRes] = await Promise.all([
          roomsApi.buildings(properties[0]),
          roomsApi.roomTypeReviews(properties[0]),
        ]);
        if (!active) return;
        setBuildings(bldgRes.buildings ?? {});
        setRoomContent(contentRes);

        if (studio) {
          setAvailableRooms(hydrateRoomsWithCms(studioPhotoRoomCatalog(), contentRes));
          return;
        }

        const avail = await roomsApi.availability(
          {
            startUtc: checkIn,
            endUtc: checkOut,
            adults,
            children,
            infants,
            properties: properties.length ? properties : ["hotel"],
            voucherCode: voucherCode || undefined,
            languageCode: getLang() === "fr" ? "fr-FR" : "en-US",
            currencyCode: hotel?.DefaultCurrencyCode || "USD",
          },
          controller.signal,
        );
        if (!active) return;
        const shaped = hydrateRoomsWithCms(buildRooms(avail, hotel), contentRes);
        setAvailableRooms(shaped);
      } catch (err) {
        if (!active) return;
        setError(studio ? "Simulated availability error." : errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    studio,
    checkIn,
    checkOut,
    adults,
    children,
    infants,
    properties,
    voucherCode,
    hotel,
    setAvailableRooms,
    goTo,
  ]);

  const dogRequested = useMemo(() => {
    if (typeof window === "undefined") return false;
    const raw = new URLSearchParams(window.location.search).get("dog");
    return raw === "yes" || raw === "1";
  }, []);

  const eligibleRooms = useMemo(
    () =>
      studio
        ? availableRooms
        : rankRecommendedRooms(availableRooms, preferences, {
            children,
            infants,
            dogRequested,
          }),
    [studio, availableRooms, preferences, children, infants, dogRequested],
  );

  const photoSource = useMemo(() => photoSourceFromUrl(), []);
  const tourRooms = useMemo(
    () =>
      eligibleRooms.map((room) => {
        const editorialId = studioEditorialRoomTypeId(room.roomTypeId);
        return toPhotoTourRoom(
          room,
          imageBaseUrl,
          photoGalleryForRoom(room.roomTypeId, roomContent.galleries, studio),
          photoSource,
          roomContent.amenities[editorialId] ?? roomContent.amenities[room.roomTypeId],
        );
      }),
    [eligibleRooms, imageBaseUrl, roomContent, photoSource, studio],
  );

  const criteria: SearchCriteria = {
    property: properties[0] ?? "hotel",
    checkIn,
    checkOut,
    nights: nightsCount,
    guests: guestsCount,
    children,
    accessible,
    rooms: 1,
    promoCode: voucherCode || undefined,
  };

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-smoke pt-20 text-paper">
        <Spinner size="lg" color="light" label="Finding available rooms…" />
      </div>
    );
  }

  if (error) {
    return (
      <section className="grid min-h-dvh place-items-center bg-smoke px-6 text-paper">
        <Card className="max-w-md border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-8 text-center text-card-foreground">
          <h1 className="font-heading text-2xl uppercase">Unable to load rooms</h1>
          <p className="mt-2 font-body text-sm text-card-foreground/65">{error}</p>
          <Button type="button" variant="filled" color="primary" size="sm" className="mt-6" onClick={() => goTo("dates")}>
            Back to Dates
          </Button>
        </Card>
      </section>
    );
  }

  if (eligibleRooms.length === 0) {
    return (
      <section className="grid min-h-dvh place-items-center bg-smoke px-6 text-paper">
        <Card className="max-w-md border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-8 text-center text-card-foreground">
          <h1 className="font-heading text-2xl uppercase">No rooms available</h1>
          <p className="mt-2 font-body text-sm text-card-foreground/65">
            There are no open rooms matching those dates and guest counts. Try adjusting your stay dates.
          </p>
          <Button type="button" variant="filled" color="primary" size="sm" className="mt-6" onClick={() => goTo("dates")}>
            Change Dates
          </Button>
        </Card>
      </section>
    );
  }

  if (showJournal) {
    return (
      <div className="min-h-dvh bg-smoke">
        <PhotoJournal
          rooms={eligibleRooms}
          tourRooms={tourRooms}
          checkIn={checkIn}
          childrenCount={children}
          infantsCount={infants}
          currency={hotel?.DefaultCurrencyCode || "USD"}
          initialPreferences={preferences}
          onSelectRoom={(room) => selectRoom(room)}
          onBrowseAll={(nextPrefs) => {
            if (nextPrefs) {
              setPreferences(nextPrefs);
              writeRecommendationPreferencesToUrl(nextPrefs);
            }
            setShowJournal(false);
          }}
        />
      </div>
    );
  }

  return (
    <>
      <PhotoRoomStage
        rooms={eligibleRooms}
        tourRooms={tourRooms}
        buildings={buildings}
        reviews={roomContent.reviews}
        hotspots={roomContent.hotspots ?? {}}
        hotspotsByRoom={roomContent.hotspotsByRoom ?? {}}
        nights={nightsCount}
        currency={hotel?.DefaultCurrencyCode || "USD"}
        comparisonEnabled={comparisonEnabled}
        defaultView={multiRoomLayout === "fitted" && comparisonEnabled ? "fitted" : "spreads"}
        onSelectRoom={(room) => selectRoom(room)}
        onOpenDetails={(room) =>
          setDetailRoom(
            toDetailRoom(
              room,
              imageBaseUrl,
              photoGalleryForRoom(room.roomTypeId, roomContent.galleries, studio),
              photoSource,
            ),
          )
        }
        onOpenJournal={() => setShowJournal(true)}
        onChangeDates={() => goTo("dates")}
      />
      <RoomDetailModal
        room={detailRoom}
        criteria={criteria}
        review={
          detailRoom
            ? (roomContent.reviews[studioEditorialRoomTypeId(detailRoom.id)] ??
              roomContent.reviews[detailRoom.id] ??
              null)
            : null
        }
        currency={hotel?.DefaultCurrencyCode || "USD"}
        onClose={() => setDetailRoom(null)}
        onProceedToRates={(room) => {
          const matched = eligibleRooms.find((candidate) => candidate.roomTypeId === room.id);
          setDetailRoom(null);
          if (matched) selectRoom(matched);
        }}
      />
    </>
  );
}
