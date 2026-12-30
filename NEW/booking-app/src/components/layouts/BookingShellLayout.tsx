import type { ReactNode } from "react";
import { Alert, Button } from "@primitives";
import { t } from "@lib/content/i18n";
import type { Step } from "@lib/booking/bookingContext";
import type { BookingLocationCms } from "@/types/location-cms";
import type { BookingLayoutMode } from "@/types/site-settings";
import type { Lang } from "@lib/utils/lang";
import { BookingHeader } from "./BookingHeader";
import { BookingFooter } from "./BookingFooter";
import { ContactBar } from "./ContactBar";
import { PhotoJourneyHeader } from "./PhotoJourneyHeader";

export interface BookingShellLayoutProps {
  layout: BookingLayoutMode;
  step: Step;
  nightsCount: number;
  guestsCount: number;
  hotelError?: boolean;
  onReloadHotel?: () => void;
  onNavigate: (step: Step) => void;
  onHome: () => void;
  canNavigate: (step: Step) => boolean;
  location: BookingLocationCms | null;
  activeLanguage: Lang;
  onChangeLanguage?: (lang: Lang) => void;
  children: ReactNode;
}

export function BookingShellLayout({
  layout,
  step,
  nightsCount,
  guestsCount,
  hotelError = false,
  onReloadHotel,
  onNavigate,
  onHome,
  canNavigate,
  location,
  activeLanguage,
  onChangeLanguage,
  children,
}: BookingShellLayoutProps) {
  const photoJourney = layout === "photo";

  return (
    <div
      className={
        photoJourney
          ? "photo-journey flex min-h-dvh flex-col bg-background font-body text-foreground"
          : "flex min-h-dvh flex-col bg-background font-body text-foreground"
      }
    >
      {photoJourney ? (
        <PhotoJourneyHeader
          step={step}
          nightsCount={nightsCount}
          guestsCount={guestsCount}
          onNavigate={onNavigate}
        />
      ) : (
        <BookingHeader
          step={step}
          onNavigate={onNavigate}
          onHome={onHome}
          canNavigate={canNavigate}
        />
      )}

      {hotelError ? (
        <div className="mx-auto w-full max-w-400 px-4 pt-4 sm:px-6 lg:px-8">
          <Alert
            variant="warning"
            title={t("hotelError.msg")}
            action={
              onReloadHotel ? (
                <Button size="xs" variant="outline" color="dark" onClick={onReloadHotel}>
                  {t("common.retry")}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : null}

      <main className="flex-1">{children}</main>

      {!photoJourney ? (
        <BookingFooter
          location={location}
          activeLanguage={activeLanguage}
          onChangeLanguage={onChangeLanguage}
        />
      ) : null}

      {!photoJourney ? <ContactBar /> : null}
    </div>
  );
}
