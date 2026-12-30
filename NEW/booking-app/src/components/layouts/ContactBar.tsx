import { useEffect, useRef, useState } from "react";
import { IconMail, IconPhone, IconShare, IconX } from "@tabler/icons-react";
import { IconButton, Button } from "@primitives";
import { t } from "@lib/content/i18n";

export interface ContactBarProps {
  preview?: boolean;
  phone?: string;
  phoneDisplay?: string;
  email?: string;
}

const DEFAULT_PHONE = "+15555550100";
const DEFAULT_PHONE_DISPLAY = "+1 555 555 0100";
const DEFAULT_EMAIL = "reservations@example.com";

export function ContactBar({
  preview = false,
  phone = DEFAULT_PHONE,
  phoneDisplay = DEFAULT_PHONE_DISPLAY,
  email = DEFAULT_EMAIL,
}: ContactBarProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function shareUrl(): string {
    const url = new URL(window.location.href);
    for (const key of ["rgid", "fn", "ln", "em", "tel", "nat", "note", "mk"]) {
      url.searchParams.delete(key);
    }
    return url.toString();
  }

  async function share() {
    const url = shareUrl();
    if (navigator.share) {
      try {
        await navigator.share({
          title: t("contact.shareTitle"),
          text: t("contact.shareText"),
          url,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <div
      ref={wrapRef}
      className={`${preview ? "absolute" : "fixed"} bottom-4 right-4 z-40 flex flex-col items-end gap-3 sm:bottom-6 sm:right-6`}
    >
      {open ? (
        <div className="w-72 animate-fade-up overflow-hidden rounded-panel border border-border bg-card shadow-float">
          <div className="flex items-start justify-between gap-3 bg-lake-forest px-4 py-3 text-paper">
            <div>
              <p className="font-heading text-lg leading-tight">{t("contact.title")}</p>
              <p className="mt-0.5 text-xs text-paper/80">{t("contact.subtitle")}</p>
            </div>
            <IconButton
              variant="transparent"
              color="paper"
              size="xs"
              rounded
              ariaLabel={t("contact.close")}
              onClick={() => setOpen(false)}
              icon={<IconX className="size-4" aria-hidden="true" />}
            />
          </div>

          <div className="space-y-1 p-2">
            <a
              href={`tel:${phone}`}
              className="flex items-center gap-3 rounded-card-sm px-3 py-2.5 text-card-foreground transition-colors hover:bg-muted"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-oxidized-teal/15 text-lake-forest">
                <IconPhone className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">{t("contact.call")}</span>
                <span className="block truncate font-number text-xs text-muted-foreground">
                  {phoneDisplay}
                </span>
              </span>
            </a>

            <a
              href={`mailto:${email}`}
              className="flex items-center gap-3 rounded-card-sm px-3 py-2.5 text-card-foreground transition-colors hover:bg-muted"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-oxidized-teal/15 text-lake-forest">
                <IconMail className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">{t("contact.email")}</span>
                <span className="block truncate text-xs text-muted-foreground">{email}</span>
              </span>
            </a>

            <Button
              variant="transparent"
              color="dark"
              size="xs"
              fullWidth
              onClick={share}
              className="h-auto justify-start rounded-card-sm px-3! py-2.5! text-left font-body normal-case tracking-normal text-card-foreground hover:bg-muted"
            >
              <span className="flex w-full items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-copper/15 text-copper">
                  <IconShare className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-foreground">{t("contact.share")}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {copied ? t("contact.copied") : window.location.host}
                  </span>
                </span>
              </span>
            </Button>
          </div>
        </div>
      ) : null}

      <IconButton
        variant="filled"
        color="copper"
        size="lg"
        rounded
        ariaLabel={t("contact.open")}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="size-14 shadow-float"
        icon={
          open ? (
            <IconX className="size-6" aria-hidden="true" />
          ) : (
            <IconPhone className="size-6" aria-hidden="true" />
          )
        }
      />
    </div>
  );
}
