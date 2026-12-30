import { Fragment, useMemo } from "react";
import { Button } from "@primitives";
import { t } from "@lib/content/i18n";
import { setLangAndReload, type Lang } from "@lib/utils/lang";
import type { BookingLocationCms } from "@/types/location-cms";

export interface BookingFooterProps {
  location: BookingLocationCms | null;
  activeLanguage: Lang;
  onChangeLanguage?: (lang: Lang) => void;
}

const LANGUAGES: Array<{ code: Lang; label: string }> = [
  { code: "fr", label: "FR" },
  { code: "en", label: "EN" },
];

export function BookingFooter({
  location,
  activeLanguage,
  onChangeLanguage = setLangAndReload,
}: BookingFooterProps) {
  const cityState = [location?.city, location?.state].filter(Boolean).join(", ");
  const locationName = location?.fullLocationName ?? "Urban Cowboy";

  const legalLinks = useMemo(
    () =>
      [
        location?.privacyPolicyUrl
          ? { label: "Privacy Policy", url: location.privacyPolicyUrl }
          : null,
        location?.termsConditionsUrl
          ? { label: "Terms & Conditions", url: location.termsConditionsUrl }
          : null,
        location?.accessibilityUrl
          ? { label: "Accessibility", url: location.accessibilityUrl }
          : null,
      ].filter((link): link is { label: string; url: string } => link !== null),
    [location?.privacyPolicyUrl, location?.termsConditionsUrl, location?.accessibilityUrl],
  );

  return (
    <footer className="w-full border-t-4 border-foreground bg-background pb-12 pt-14 text-foreground">
      <div className="mx-auto w-full max-w-400 px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center justify-between gap-8 border-b border-border pb-10 text-center md:flex-row md:text-left">
          <span
            role="img"
            aria-label="Urban Cowboy"
            className="mx-auto block h-18 w-28 bg-current text-foreground sm:h-28 sm:w-44 md:mx-0"
            style={{
              WebkitMask: 'url("/assets/brand/logos/urban-cowboy.svg") center / contain no-repeat',
              mask: 'url("/assets/brand/logos/urban-cowboy.svg") center / contain no-repeat',
            }}
          />

          {location ? (
            <div className="flex flex-col items-center gap-1 font-label uppercase tracking-widest text-foreground md:items-end">
              <span className="text-xs">{location.fullLocationName}</span>
              {cityState ? (
                <span className="text-xxs tracking-wider text-muted-foreground">
                  {cityState}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-col items-center justify-between gap-5 pt-8 text-xs text-muted-foreground sm:flex-row">
          <span>
            © <span className="font-number">{new Date().getFullYear()}</span>{" "}
            {locationName}. All rights reserved.
          </span>

          <div className="flex items-center gap-2">
            <span className="font-label text-xxs uppercase tracking-wider">
              {t("footer.language")}
            </span>
            {LANGUAGES.map((language) => (
              <Button
                key={language.code}
                size="xs"
                rounded
                variant={activeLanguage === language.code ? "filled" : "outline"}
                color={activeLanguage === language.code ? "primary" : "smoke"}
                aria-pressed={activeLanguage === language.code}
                onClick={() => onChangeLanguage(language.code)}
              >
                {language.label}
              </Button>
            ))}
          </div>

          {legalLinks.length > 0 ? (
            <nav
              aria-label="Legal"
              className="flex flex-wrap items-center justify-center gap-4 font-label text-xxs uppercase tracking-wider sm:justify-end"
            >
              {legalLinks.map((link, index) => (
                <Fragment key={link.label}>
                  {index > 0 ? <span aria-hidden="true">·</span> : null}
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="transition-colors hover:text-foreground"
                  >
                    {link.label}
                  </a>
                </Fragment>
              ))}
            </nav>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
