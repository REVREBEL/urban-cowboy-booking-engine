import { useEffect, useMemo, useState } from "react";
import { errorMessage, isStudioRoute, roomsApi } from "@lib/api/transport";
import { useBooking } from "@lib/booking/bookingContext";
import { getLang } from "@lib/utils/lang";
import { photoGalleryForRoom, photoSourceFromUrl, studioEditorialRoomTypeId } from "@lib/rooms/photoGalleries";
import { toDetailRoom } from "@lib/rooms/photoTourRooms";
import { rankRecommendedRooms } from "@lib/rooms/roomMatching";
import { buildRooms } from "@lib/rooms/shaping";
import { studioPhotoRoomCatalog } from "@lib/rooms/studioFixtures";
import {
  buildTopMatchCopy,
  clearRecommendationPreferencesFromUrl,
  parseRecommendationPreferences,
  writeRecommendationPreferencesToUrl,
} from "@lib/rooms/topMatch";
import { Button, Card, Spinner } from "@primitives";
import type { BuildingCmsMap } from "@/types/building-cms";
import type { RoomType, SearchCriteria, ShapedRoom } from "@/types/mews";
import type { RecommendationPreferences } from "@/types/merchandising";
import type { GuestRoomContent } from "@/types/room-type-cms";
import { BuildingExperienceList } from "./BuildingExperienceList";
import { HelpMeChooseModal } from "./HelpMeChooseModal";
import { MatchBenefitsCard } from "./MatchBenefitsCard";
import { MatchOrBrowseScreen } from "./MatchOrBrowseScreen";
import { RoomDetailModal } from "./RoomDetailModal";
import { RoomMatcherPage } from "./RoomMatcherPage";
import { RoomsListCard } from "./RoomsListCard";

type CardViewMode = "choice" | "matcher" | "matched" | "browse";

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

export function ResultsPage() {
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
  const [preferences, setPreferences] = useState<RecommendationPreferences | null>(() =>
    typeof window !== "undefined"
      ? parseRecommendationPreferences(window.location.search, { adults, children })
      : null,
  );
  const [mode, setMode] = useState<CardViewMode>(() => (preferences ? "matched" : "choice"));
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [detailRoom, setDetailRoom] = useState<RoomType | null>(null);

  useEffect(() => {
    if (!studio && !hotel) return;
    const controller = new AbortController();
    let active = true;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        if (!studio && (!checkIn || !checkOut)) {
          goTo("dates");
          return;
        }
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
        setAvailableRooms(hydrateRoomsWithCms(buildRooms(avail, hotel), contentRes));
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

  const photoSource = useMemo(() => photoSourceFromUrl(), []);

  const ranked = useMemo(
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

  const openDetails = (room: ShapedRoom) =>
    setDetailRoom(
      toDetailRoom(
        room,
        imageBaseUrl,
        photoGalleryForRoom(room.roomTypeId, roomContent.galleries, studio),
        photoSource,
      ),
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

  const applyPreferences = (next: RecommendationPreferences) => {
    setPreferences(next);
    writeRecommendationPreferencesToUrl(next);
    setHelpModalOpen(false);
    setMode("matched");
  };

  if (loading) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <Spinner size="lg" color="primary" label="Finding available rooms…" />
      </div>
    );
  }

  if (error) {
    return (
      <section className="mx-auto flex min-h-[60vh] max-w-lg items-center justify-center px-6 py-16">
        <Card className="w-full p-8 text-center">
          <h1 className="font-heading text-2xl uppercase">Unable to load rooms</h1>
          <p className="mt-2 font-body text-sm text-muted-foreground">{error}</p>
          <Button type="button" variant="filled" color="primary" size="sm" className="mt-6" onClick={() => goTo("dates")}>
            Back to Dates
          </Button>
        </Card>
      </section>
    );
  }

  if (ranked.length === 0) {
    return (
      <section className="mx-auto flex min-h-[60vh] max-w-lg items-center justify-center px-6 py-16">
        <Card className="w-full p-8 text-center">
          <h1 className="font-heading text-2xl uppercase">No rooms available</h1>
          <p className="mt-2 font-body text-sm text-muted-foreground">
            There are no rooms matching those dates and guest counts. Try another date range.
          </p>
          <Button type="button" variant="filled" color="primary" size="sm" className="mt-6" onClick={() => goTo("dates")}>
            Change Dates
          </Button>
        </Card>
      </section>
    );
  }

  const topMatch = preferences && ranked[0] ? ranked[0] : null;
  const topMatchCopy = topMatch && preferences
    ? buildTopMatchCopy(topMatch.name, preferences, checkIn, topMatch.merchandising)
    : null;

  return (
    <>
      {mode === "choice" ? (
        <MatchOrBrowseScreen
          criteria={criteria}
          availableCount={ranked.length}
          onFindYourStay={() => setMode("matcher")}
          onShowAllRooms={() => setMode("browse")}
          onChangeDates={() => goTo("dates")}
        />
      ) : mode === "matcher" ? (
        <RoomMatcherPage
          initialPreferences={preferences ?? undefined}
          onBack={() => setMode("choice")}
          onSubmit={applyPreferences}
        />
      ) : mode === "matched" && topMatch && topMatchCopy ? (
        <div className="mx-auto max-w-400 space-y-10 px-4 py-10 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-3xl uppercase sm:text-4xl">Your Matched Stay</h1>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" color="dark" size="xs" onClick={() => setHelpModalOpen(true)}>
                Refine Preferences
              </Button>
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="xs"
                onClick={() => {
                  setPreferences(null);
                  clearRecommendationPreferencesFromUrl();
                  setMode("browse");
                }}
              >
                Show All Rooms
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <MatchBenefitsCard copy={topMatchCopy} />
            </div>
            <div className="lg:col-span-8">
              <RoomsListCard
                room={topMatch}
                imageBaseUrl={imageBaseUrl}
                theme="paper"
                isTopMatch
                onSelectRoom={(room) => selectRoom(room)}
                onOpenRoomDetails={openDetails}
              />
            </div>
          </div>

          {ranked.length > 1 ? (
            <div className="space-y-4 border-t border-(--bk-border)/20 pt-8">
              <h2 className="font-heading text-2xl uppercase">More Strong Matches</h2>
              <div className="space-y-6">
                {ranked.slice(1, 5).map((room, idx) => (
                  <RoomsListCard
                    key={room.roomTypeId}
                    room={room}
                    imageBaseUrl={imageBaseUrl}
                    theme={idx % 2 === 0 ? "copper" : "lake-forest"}
                    layout={idx % 2 === 0 ? "right" : "left"}
                    onSelectRoom={(r) => selectRoom(r)}
                    onOpenRoomDetails={openDetails}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <BuildingExperienceList
          criteria={criteria}
          rooms={ranked}
          imageBaseUrl={imageBaseUrl}
          buildings={buildings}
          topMatchRoomId={topMatch?.roomTypeId ?? null}
          onSelectRoom={(room) => selectRoom(room)}
          onOpenRoomDetails={openDetails}
          onOpenHelpMeChoose={() => setHelpModalOpen(true)}
          onBackToSearch={() => goTo("dates")}
        />
      )}

      <HelpMeChooseModal
        isOpen={helpModalOpen}
        onClose={() => setHelpModalOpen(false)}
        onSubmit={applyPreferences}
        initialPreferences={preferences ?? undefined}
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
          const matched = ranked.find((candidate) => candidate.roomTypeId === room.id);
          setDetailRoom(null);
          if (matched) selectRoom(matched);
        }}
      />
    </>
  );
}
