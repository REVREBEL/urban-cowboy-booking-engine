import { useEffect, useMemo, useState } from "react";
import { Button, Card, Spinner } from "@primitives";
import { BookingShellLayout } from "@components/layouts";
import { DatesPage, PhotoArrivalPage } from "@components/pages/arrival";
import { ExtrasPage, UpgradePage } from "@components/pages/extras";
import { PhotoRateStepPage, RateCardLab, RatesPage } from "@components/pages/rates";
import { PhotoRoomsPage, ResultsPage } from "@components/pages/rooms";
import {
  bootstrapApi,
  isStudioRoute,
  selectProductionLayout,
} from "@lib/api/transport";
import { BookingProvider, useBooking, type Step } from "@lib/booking/bookingContext";
import { t } from "@lib/content/i18n";
import { money } from "@lib/formatting/format";
import { getLang } from "@lib/utils/lang";
import type { BookingLocationCms, BookingLocationCmsMap } from "@/types/location-cms";
import type { BookingLayoutMode, MultiRoomLayout } from "@/types/site-settings";

const PROGRESS_NUMBER: Record<Step, number> = {
  dates: 1,
  results: 2,
  rates: 2,
  guest: 3,
  upgrade: 3,
  extras: 4,
  payment: 5,
  confirmation: 6,
};

const STEP_LABELS: Record<Step, { title: string; slice: string }> = {
  dates: { title: "Arrival & Dates", slice: "COW-234" },
  results: { title: "Room Selection", slice: "COW-235" },
  rates: { title: "Rate Selection", slice: "COW-236" },
  extras: { title: "Extras & Upgrades", slice: "COW-237" },
  upgrade: { title: "Room Upgrade", slice: "COW-237" },
  guest: { title: "Guest Details", slice: "COW-238" },
  payment: { title: "Payment & Review", slice: "COW-239" },
  confirmation: { title: "Confirmation", slice: "COW-240" },
};

function resolveBookingLocation(
  locations: BookingLocationCmsMap,
  selectedRoomProperty: string | null | undefined,
  activePropertyKeys: readonly string[],
  configuredPropertyKeys: readonly string[],
): BookingLocationCms | null {
  const candidates = [
    selectedRoomProperty,
    ...activePropertyKeys,
    ...configuredPropertyKeys,
  ].filter((key): key is string => Boolean(key));

  for (const key of candidates) {
    const location = locations[key];
    if (location) return location;
  }

  const configuredLocations = Object.values(locations);
  return configuredLocations.length === 1 ? configuredLocations[0] : null;
}

function HydrateLoader() {
  return (
    <div className="grid min-h-[60vh] place-items-center px-5">
      <Spinner size="lg" color="primary" label={t("common.restoring")} />
    </div>
  );
}

function StepPlaceholder({
  step,
  layout,
  checkIn,
  checkOut,
  nightsCount,
  guestsCount,
  voucherCode,
  accessible,
  selectedRoomName,
  selectedRoomRate,
  selectedRateName,
  selectedRateTotal,
  selectedRateCurrency,
  selectedExtrasCount,
  selectedExtrasTotal,
  onBackToDates,
  onBackToRooms,
  onBackToRates,
  onBackToExtras,
  onContinueToExtras,
}: {
  step: Step;
  layout: BookingLayoutMode;
  checkIn: string;
  checkOut: string;
  nightsCount: number;
  guestsCount: number;
  voucherCode: string;
  accessible: boolean;
  selectedRoomName?: string | null;
  selectedRoomRate?: number | null;
  selectedRateName?: string | null;
  selectedRateTotal?: number | null;
  selectedRateCurrency?: string | null;
  selectedExtrasCount?: number;
  selectedExtrasTotal?: number;
  onBackToDates: () => void;
  onBackToRooms?: () => void;
  onBackToRates?: () => void;
  onBackToExtras?: () => void;
  onContinueToExtras?: () => void;
}) {
  const meta = STEP_LABELS[step];
  const photoPath =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("photoPath")
      : null;

  return (
    <section
      className={
        layout === "photo"
          ? "mx-auto flex min-h-dvh max-w-400 items-center justify-center px-6 pt-24 pb-16"
          : "mx-auto flex min-h-[60vh] max-w-400 items-center justify-center px-4 py-16 sm:px-6 lg:px-8"
      }
    >
      <Card className="w-full max-w-xl p-8 text-center">
        <p className="font-label text-xs uppercase tracking-widest text-card-foreground/65">
          Foundation Shell · {layout === "photo" ? "Photo Mode" : "Card Mode"}
        </p>
        <h1 className="mt-2 font-heading text-3xl text-card-foreground">{meta.title}</h1>
        <p className="mt-3 font-body text-sm text-card-foreground/75">
          Application foundation established in COW-233. This step reconstructs in {meta.slice}.
        </p>
        {step === "results" && (checkIn || checkOut) ? (
          <dl className="mt-6 grid grid-cols-2 gap-3 rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-secondary/40 p-4 text-left font-body text-xs text-card-foreground">
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Check-in</dt>
              <dd className="font-number text-sm text-card-foreground">{checkIn || "—"}</dd>
            </div>
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Check-out</dt>
              <dd className="font-number text-sm text-card-foreground">{checkOut || "—"}</dd>
            </div>
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Stay</dt>
              <dd className="font-number text-sm text-card-foreground">
                {nightsCount} night{nightsCount === 1 ? "" : "s"} · {guestsCount} guest
                {guestsCount === 1 ? "" : "s"}
              </dd>
            </div>
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Options</dt>
              <dd className="font-body text-sm text-card-foreground">
                {[
                  voucherCode ? `Promo: ${voucherCode}` : null,
                  accessible ? "ADA" : null,
                  photoPath ? `Path: ${photoPath}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Standard"}
              </dd>
            </div>
          </dl>
        ) : null}
        {step === "rates" && selectedRoomName ? (
          <dl className="mt-6 grid grid-cols-2 gap-3 rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-secondary/40 p-4 text-left font-body text-xs text-card-foreground">
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Selected Room</dt>
              <dd className="font-heading text-sm uppercase text-card-foreground">{selectedRoomName}</dd>
            </div>
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Starting Rate</dt>
              <dd className="font-number text-sm text-card-foreground">
                {selectedRoomRate != null ? `$${Math.round(selectedRoomRate)} / night` : "—"}
              </dd>
            </div>
          </dl>
        ) : null}
        {(step === "extras" || step === "guest" || step === "payment") && selectedRoomName ? (
          <dl className="mt-6 grid grid-cols-1 gap-3 rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-secondary/40 p-4 text-left font-body text-xs text-card-foreground sm:grid-cols-2">
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Selected Room</dt>
              <dd className="font-heading text-sm uppercase text-card-foreground">{selectedRoomName}</dd>
            </div>
            <div>
              <dt className="font-label uppercase text-card-foreground/65">Selected Rate</dt>
              <dd className="font-body text-sm font-semibold text-card-foreground">
                {selectedRateName || "—"}
                {selectedRateTotal != null
                  ? ` · ${money(selectedRateTotal, selectedRateCurrency || "USD", { decimals: 2 })}`
                  : ""}
              </dd>
            </div>
            {selectedExtrasCount && selectedExtrasCount > 0 ? (
              <div className="sm:col-span-2">
                <dt className="font-label uppercase text-card-foreground/65">Add-ons</dt>
                <dd className="font-number text-sm font-semibold text-card-foreground">
                  {selectedExtrasCount} selected ·{" "}
                  {money(selectedExtrasTotal ?? 0, selectedRateCurrency || "USD", { decimals: 2 })}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {step !== "dates" ? (
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {step === "guest" && layout === "card" && onContinueToExtras ? (
              <Button type="button" variant="filled" color="primary" size="sm" onClick={onContinueToExtras}>
                Continue to Extras
              </Button>
            ) : null}
            {step === "payment" && onBackToExtras ? (
              <Button type="button" variant="outline" color="dark" size="sm" onClick={onBackToExtras}>
                Back to Extras
              </Button>
            ) : null}
            {(step === "extras" || step === "guest") && onBackToRates ? (
              <Button type="button" variant="outline" color="dark" size="sm" onClick={onBackToRates}>
                Back to Rates
              </Button>
            ) : null}
            {step === "rates" && onBackToRooms ? (
              <Button type="button" variant="outline" color="dark" size="sm" onClick={onBackToRooms}>
                Back to Rooms
              </Button>
            ) : null}
            <Button type="button" variant="outline" color="dark" size="sm" onClick={onBackToDates}>
              Back to Dates
            </Button>
          </div>
        ) : null}
      </Card>
    </section>
  );
}

function Shell({
  layout,
  locations,
  siteQuickSelect,
  multiRoomLayout,
}: {
  layout: BookingLayoutMode;
  locations: BookingLocationCmsMap;
  siteQuickSelect?: boolean;
  multiRoomLayout?: MultiRoomLayout;
}) {
  const {
    step,
    hotel,
    hotelError,
    reloadHotel,
    resetAll,
    goTo,
    hydrating,
    checkIn,
    checkOut,
    voucherCode,
    accessible,
    nightsCount,
    guestsCount,
    resetVersion,
    properties,
    selectedRoom,
    selectedRate,
    productIds,
    productsTotal,
    currency,
  } = useBooking();
  const photoJourney = layout === "photo";

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: photoJourney ? "auto" : "smooth" });
  }, [step, photoJourney]);

  useEffect(() => {
    document.title = t("meta.title");
  }, []);

  const location = useMemo(
    () =>
      resolveBookingLocation(
        locations,
        selectedRoom?.property,
        properties,
        hotel?.Properties?.map((property) => property.key) ?? [],
      ),
    [locations, selectedRoom?.property, properties, hotel?.Properties],
  );

  const showQuickSelect = siteQuickSelect ?? location?.enableEventDatesQuickSelection === true;

  return (
    <BookingShellLayout
      layout={layout}
      step={step}
      nightsCount={nightsCount}
      guestsCount={guestsCount}
      hotelError={hotelError}
      onReloadHotel={reloadHotel}
      onNavigate={goTo}
      onHome={() => {
        resetAll();
        goTo("dates");
      }}
      canNavigate={(target) => PROGRESS_NUMBER[target] < PROGRESS_NUMBER[step]}
      location={location}
      activeLanguage={getLang()}
    >
      {hydrating ? (
        <HydrateLoader />
      ) : step === "dates" ? (
        photoJourney ? (
          <PhotoArrivalPage
            key={resetVersion}
            location={location}
            showQuickSelect={showQuickSelect}
          />
        ) : (
          <DatesPage
            key={resetVersion}
            location={location}
            showQuickSelect={showQuickSelect}
          />
        )
      ) : step === "results" ? (
        photoJourney ? (
          <PhotoRoomsPage
            multiRoomLayout={multiRoomLayout}
            comparisonEnabled={multiRoomLayout === "fitted"}
          />
        ) : (
          <ResultsPage />
        )
      ) : step === "rates" ? (
        photoJourney ? (
          <PhotoRateStepPage />
        ) : (
          <RatesPage />
        )
      ) : step === "extras" ? (
        <ExtrasPage photoMode={photoJourney} />
      ) : step === "upgrade" ? (
        <UpgradePage />
      ) : (
        <StepPlaceholder
          step={step}
          layout={layout}
          checkIn={checkIn}
          checkOut={checkOut}
          nightsCount={nightsCount}
          guestsCount={guestsCount}
          voucherCode={voucherCode}
          accessible={accessible}
          selectedRoomName={selectedRoom?.name ?? null}
          selectedRoomRate={selectedRoom?.rates[0]?.perNightGross ?? null}
          selectedRateName={selectedRate?.name ?? null}
          selectedRateTotal={selectedRate?.totalGross ?? null}
          selectedRateCurrency={currency}
          selectedExtrasCount={productIds.length}
          selectedExtrasTotal={productsTotal}
          onBackToDates={() => goTo("dates")}
          onBackToRooms={() => goTo("results")}
          onBackToRates={() => goTo("rates")}
          onBackToExtras={() => goTo("extras")}
          onContinueToExtras={() => goTo("extras")}
        />
      )}
    </BookingShellLayout>
  );
}

function BookingApp() {
  const studio = isStudioRoute();
  const [allowed, setAllowed] = useState<boolean | null>(studio ? null : true);
  const [layout, setLayout] = useState<BookingLayoutMode | null>(null);
  const [locations, setLocations] = useState<BookingLocationCmsMap>({});
  const [siteQuickSelect, setSiteQuickSelect] = useState<boolean | undefined>(undefined);
  const [multiRoomLayout, setMultiRoomLayout] = useState<MultiRoomLayout>("list");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (!studio) {
      void Promise.all([bootstrapApi.locations(), bootstrapApi.siteSettings(controller.signal)])
        .then(([nextLocations, settings]) => {
          if (!active) return;
          setLocations(nextLocations);
          setSiteQuickSelect(settings?.settings.enableEventDatesQuickSelection);
          if (settings?.settings.multiRoomLayout) {
            setMultiRoomLayout(settings.settings.multiRoomLayout);
          }
          setLayout(
            selectProductionLayout(
              settings,
              nextLocations.hotel?.productionLayout === "photo" ? "photo" : "card",
            ),
          );
        })
        .catch(() => {
          if (active) setLayout("card");
        });
      return () => {
        active = false;
        controller.abort();
      };
    }

    void bootstrapApi
      .studioConfig(controller.signal)
      .then((data) => {
        if (!active) return;
        const override =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("roomLayout")
            : null;
        setLayout(
          override === "card" || override === "photo"
            ? override
            : data.demoLayout === "photo"
              ? "photo"
              : "card",
        );
        setAllowed(data.enabled === true);
      })
      .catch(() => {
        if (active) setAllowed(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [studio]);

  if (allowed === false) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background p-8 text-foreground">
        <p className="font-body text-sm text-muted-foreground">
          Booking Studio is disabled for this location.
        </p>
      </main>
    );
  }

  if (allowed === null || layout === null) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background text-foreground">
        <Spinner size="lg" color="primary" label="Loading booking configuration…" />
      </div>
    );
  }

  return (
    <BookingProvider>
      <Shell
        layout={layout}
        locations={locations}
        siteQuickSelect={siteQuickSelect}
        multiRoomLayout={multiRoomLayout}
      />
    </BookingProvider>
  );
}

const RATE_CARD_LAB_PATHS = new Set(["/rate-card", "/rate-card/", "/rate-cards", "/rate-cards/"]);

export default function App() {
  if (typeof window !== "undefined" && RATE_CARD_LAB_PATHS.has(window.location.pathname)) {
    return <RateCardLab />;
  }

  return <BookingApp />;
}
