import { money } from "@lib/formatting/format";
import type { CancellationTimeline } from "@lib/rates/cancellationTimeline";
import { resolvePolicyLanguage } from "@lib/rates/policyLanguage";
import { Button } from "@primitives";
import { IconX } from "@tabler/icons-react";
import type { PolicyLanguage } from "@/types/policy-language";
import { BasicPolicyTimeline } from "./BasicPolicyTimeline";

export interface BasicRateDetailPopupProps {
  name: string;
  eyebrow: string;
  description: string;
  supportingText?: string | null;
  nightly: number | null;
  currency: string;
  nights: number;
  subtotal: number | null;
  taxes: number | null;
  total: number | null;
  dueToday: number | null;
  policyText: string;
  timeline: CancellationTimeline | null;
  arrivalDate: string;
  language?: Partial<PolicyLanguage>;
  onClose: () => void;
  onConfirm: () => void;
  confirmLabel?: string;
  disabled?: boolean;
}

export function BasicRateDetailPopup({
  name,
  eyebrow,
  description,
  supportingText,
  nightly,
  currency,
  nights,
  subtotal,
  taxes,
  total,
  dueToday,
  policyText,
  timeline,
  arrivalDate,
  language,
  onClose,
  onConfirm,
  confirmLabel = "Confirm Booking",
  disabled = false,
}: BasicRateDetailPopupProps) {
  const resolved = resolvePolicyLanguage(language);
  const rows: Array<[string, number | null]> = [
    [`Nightly Average · ${nights} ${nights === 1 ? "night" : "nights"}`, nightly],
    ["Stay Before Taxes", subtotal],
    ["Taxes & Fees", taxes],
    ["Total Stay", total],
  ];
  const displayAmount = (value: number | null) =>
    value == null ? "Rate unavailable" : money(value, currency, { decimals: 2 });

  return (
    <div className="mx-auto flex w-full max-w-300 flex-col gap-7 bg-card px-5 py-7 text-card-foreground sm:px-10 lg:px-14">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-(--bk-border)/20 pb-5">
        <div className="min-w-0">
          <p className="font-label text-xs uppercase tracking-widest text-card-foreground/65">
            {eyebrow}
          </p>
          <h2 className="mt-1 font-heading text-3xl leading-none sm:text-4xl">{name}</h2>
        </div>
        <Button
          type="button"
          variant="transparent"
          color="dark"
          size="sm"
          onClick={onClose}
          aria-label="Close rate details"
          trailingIcon={<IconX className="size-4" aria-hidden="true" />}
        >
          Close
        </Button>
      </header>

      <div className="grid gap-8 md:grid-cols-2">
        <section>
          <h3 className="font-label text-xs font-bold uppercase tracking-widest text-card-foreground/75">
            About This Rate
          </h3>
          <p className="mt-3 font-body text-base leading-relaxed text-card-foreground/90">
            {description}
          </p>
          {supportingText ? (
            <p className="mt-3 font-body text-sm leading-relaxed text-card-foreground/80">
              {supportingText}
            </p>
          ) : null}
          <p className="mt-4 font-body text-sm font-medium text-lake-forest">{policyText}</p>
        </section>

        <section aria-label="Stay pricing">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="font-label text-xs font-bold uppercase tracking-widest text-card-foreground/75">
              Stay Pricing
            </h3>
            <span className="font-number text-lg font-semibold">
              {nightly == null ? "Rate unavailable" : `${displayAmount(nightly)} / night`}
            </span>
          </div>
          <dl className="mt-3 divide-y divide-(--bk-border)/15">
            {rows.map(([label, value], index) => {
              const isTotal = index === rows.length - 1;
              return (
                <div key={label} className="flex items-center justify-between gap-3 py-2.5">
                  <dt className={isTotal ? "font-label text-sm font-bold uppercase" : "font-body text-sm text-card-foreground/80"}>
                    {label}
                  </dt>
                  <dd className={isTotal ? "font-number text-lg font-bold" : "font-number text-sm font-semibold"}>
                    {displayAmount(value)}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      </div>

      {timeline ? (
        <BasicPolicyTimeline
          timeline={timeline}
          currency={currency}
          arrivalDate={arrivalDate}
          language={resolved}
        />
      ) : (
        <section
          className="w-full border-t border-(--bk-border)/20 pt-5"
          aria-label="Cancellation and payment summary"
        >
          <h3 className="font-label text-xs font-bold uppercase tracking-widest">
            Policy &amp; Deposit Timeline
          </h3>
          <p className="mt-3 font-body text-sm text-card-foreground/85">{policyText}</p>
          <div className="mt-5">
            <span className="block font-heading text-sm uppercase">
              {resolved.atTimeOfBooking}
            </span>
            <strong className="mt-1 block font-number text-xl">
              {displayAmount(dueToday)}
            </strong>
            <span className="block font-body text-xs text-card-foreground/70">
              {resolved.atTimeOfBookingSubTitle}
            </span>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--bk-border)/20 pt-5">
        <strong className="font-number text-2xl">{displayAmount(total)}</strong>
        <Button
          type="button"
          variant="filled"
          color="dark"
          size="md"
          onClick={onConfirm}
          disabled={disabled || total == null}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
