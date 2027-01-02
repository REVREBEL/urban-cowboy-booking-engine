import { formatShortDate, type CancellationTimeline } from "@lib/rates/cancellationTimeline";
import { phaseHeading, phaseSubtitle, resolvePolicyLanguage } from "@lib/rates/policyLanguage";
import { money } from "@lib/formatting/format";
import { Badge } from "@primitives";
import { IconAward } from "@tabler/icons-react";
import type { PolicyLanguage } from "@/types/policy-language";

function phaseBarClass(kind: "refundable" | "deposit-kept" | "locked"): string {
  switch (kind) {
    case "refundable":
      return "bg-lake-forest";
    case "deposit-kept":
      return "bg-whiskey-sour";
    case "locked":
      return "bg-nude-ember";
  }
}

export interface BasicPolicyTimelineProps {
  timeline: CancellationTimeline;
  currency: string;
  arrivalDate: string;
  language?: Partial<PolicyLanguage>;
}

export function BasicPolicyTimeline({
  timeline,
  currency,
  arrivalDate,
  language,
}: BasicPolicyTimelineProps) {
  const resolved = resolvePolicyLanguage(language);

  return (
    <section
      className="w-full border-t border-(--bk-border)/20 pt-5 text-card-foreground"
      aria-label="Policy and deposit timeline"
    >
      <h3 className="font-label text-xs font-bold uppercase tracking-widest">
        Policy &amp; Deposit Timeline
      </h3>

      <ol
        className="mt-4 flex w-full flex-col gap-5 md:flex-row md:gap-2"
        aria-label="Cancellation milestones"
      >
        {timeline.phases.map((phase, index) => (
          <li
            key={phase.kind}
            className="min-w-0 flex-1"
            style={{ flexGrow: phase.weight }}
          >
            <div className="flex min-h-11 items-end">
              {index === 0 ? (
                <Badge variant="filled" color="primary" className="uppercase tracking-wider">
                  You are here
                </Badge>
              ) : (
                <div>
                  <strong className="block font-heading text-xl leading-none">
                    <time dateTime={phase.start}>{formatShortDate(phase.start)}</time>
                  </strong>
                  <small className="font-body text-xs text-card-foreground/70">
                    {(() => {
                      const daysBefore = Math.max(
                        0,
                        Math.round(
                          (Date.parse(`${arrivalDate}T00:00:00Z`) -
                            Date.parse(`${phase.start}T00:00:00Z`)) /
                            86_400_000,
                        ),
                      );
                      return daysBefore === 1 ? "1 day before" : `${daysBefore} days before`;
                    })()}
                  </small>
                </div>
              )}
            </div>
            <div
              className={`my-2 h-2.5 rounded-sm ${phaseBarClass(phase.kind)}`}
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1 pr-2">
              <strong className="font-label text-sm font-bold">
                {phaseHeading(phase.kind, resolved)}
              </strong>
              <span className="font-body text-xs text-card-foreground/80">
                {phaseSubtitle(phase.kind, resolved)}
              </span>
              <span className="font-body text-xs text-card-foreground/65">
                {phase.days === 0 ? "Arrival day" : `${phase.days} ${phase.days === 1 ? "day" : "days"}`}
              </span>
            </div>
          </li>
        ))}

        <li className="flex shrink-0 flex-col items-start gap-1 md:items-center md:justify-start">
          <strong className="font-heading text-xl leading-none">
            {formatShortDate(arrivalDate)}
          </strong>
          <span className="font-number text-xs text-card-foreground/70">Arrive</span>
          <IconAward className="size-6 text-accent" aria-hidden="true" />
        </li>
      </ol>

      <p className="mt-4 font-body text-sm" aria-live="polite">
        Cancel today and get back{" "}
        <strong className="font-number">
          {money(timeline.refundIfCancelToday, currency, { decimals: 2 })}
        </strong>
      </p>

      {timeline.warning ? (
        <p className="mt-3 rounded-field border-l-4 border-copper bg-copper/10 px-4 py-2.5 font-body text-sm text-card-foreground">
          {timeline.warning}
        </p>
      ) : null}

      <div className="mt-6 grid max-w-md grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-8">
        {timeline.charges.map((charge, index) => (
          <div key={`${charge.date}-${charge.label}`} className="min-w-0">
            <strong className="block font-heading text-sm uppercase leading-tight">
              {index === 0 ? resolved.atTimeOfBooking : resolved.nextDueDate}
            </strong>
            <span className="mt-1 block font-number text-xl font-bold">
              {money(charge.amount, currency, { decimals: 2 })}
            </span>
            <span className="block font-body text-xs text-card-foreground/70">
              {index === 0
                ? resolved.atTimeOfBookingSubTitle
                : `${resolved.nextDueDateSubTitle} · ${formatShortDate(charge.date)}`}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
