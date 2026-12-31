import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildCancellationTimeline,
  formatShortDate,
  type CancellationTimeline,
} from "@lib/rates/cancellationTimeline";
import {
  formatLabMoney,
  LAB_ARRIVAL,
  LAB_MODES,
  LAB_NIGHTS,
  LAB_POLICY,
  LAB_ROOM_PRICE,
  LAB_SCENARIOS,
  LAB_SUBTOTAL,
  LAB_TAXES,
  LAB_TOTAL,
  labPhaseBarColor,
  labPhaseCopy,
  labPhaseSummaryColor,
  minusDays,
  phaseLabelForLab,
  priceLabStay,
  ratesForLabStay,
  type RateCardLabMode,
  type RateCardLabScenario,
} from "@lib/rates/rateCardLabFixtures";
import {
  Badge,
  Button,
  Card,
  Sheet,
  SheetContent,
  SheetTitle,
} from "@primitives";
import { IconX } from "@tabler/icons-react";
import type { LabRateOption } from "@/types/rate-card";

export interface RateCardLabProps {
  initialMode?: RateCardLabMode;
  initialScenario?: RateCardLabScenario;
}

function LabMiniBar({ timeline }: { timeline: CancellationTimeline }) {
  return (
    <div className="flex h-1.5 w-full gap-1" aria-hidden="true">
      {timeline.phases.map((phase) => (
        <span
          key={phase.kind}
          className={`rounded-sm ${labPhaseBarColor(phase.kind)}`}
          style={{ flexGrow: phase.weight }}
        />
      ))}
    </div>
  );
}

function LabTimeline({ timeline }: { timeline: CancellationTimeline }) {
  const balance = timeline.charges[1];
  return (
    <section
      className="mt-8 border-t border-lake-forest/20 pt-7"
      aria-label="Cancellation timeline"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="font-label text-xs font-bold uppercase tracking-widest text-lake-forest">
          If you cancel
        </h2>
        <p className="font-body text-sm text-lake-forest">
          Cancel today and get back{" "}
          <strong className="font-number">
            {formatLabMoney(timeline.refundIfCancelToday)}
          </strong>
        </p>
      </div>

      {timeline.warning ? (
        <p className="mt-3 rounded-field border-l-4 border-copper bg-copper/10 px-4 py-2.5 font-body text-sm text-lake-forest">
          {timeline.warning}
        </p>
      ) : null}

      <ol className="mt-5 flex flex-col gap-5 md:flex-row md:gap-1.5">
        {timeline.phases.map((phase, idx) => {
          const copy = labPhaseCopy(phase.kind, phase.kept);
          return (
            <li
              key={phase.kind}
              className="flex min-w-0 flex-1 flex-col gap-2"
              style={{ flexGrow: phase.weight }}
            >
              <div className="flex min-h-11 items-end">
                {idx === 0 ? (
                  <Badge variant="filled" color="primary" className="uppercase tracking-wider">
                    You are here
                  </Badge>
                ) : (
                  <div className="flex flex-col leading-tight">
                    <b className="font-heading text-xl text-lake-forest">
                      {formatShortDate(phase.start)}
                    </b>
                    <small className="font-body text-xs text-lake-forest/70">
                      {phaseLabelForLab(timeline, phase.kind)}
                    </small>
                  </div>
                )}
              </div>
              <div className={`relative h-2.5 rounded-sm ${labPhaseBarColor(phase.kind)}`}>
                {phase.compressed ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-paper px-1 text-xs leading-none text-lake-forest"
                  >
                    ⫽
                  </span>
                ) : null}
              </div>
              <div className="flex flex-col gap-0.5 pr-2 font-body text-xs text-lake-forest">
                <b className="text-sm">{copy.title}</b>
                <span className="text-lake-forest/80">{copy.line}</span>
                <small className="text-lake-forest/65">
                  {phase.days === 0
                    ? "Arrival day"
                    : `${phase.days} ${phase.days === 1 ? "day" : "days"}`}
                </small>
              </div>
            </li>
          );
        })}

        <li className="flex shrink-0 flex-col items-start md:items-start md:pl-2">
          <div className="flex min-h-11 flex-col justify-end leading-tight">
            <b className="font-heading text-xl text-lake-forest">
              {formatShortDate(timeline.phases[timeline.phases.length - 1].end)}
            </b>
            <small className="font-body text-xs text-lake-forest/70">Arrive</small>
          </div>
        </li>
      </ol>

      <div className="mt-6 flex flex-wrap gap-10">
        <div className="flex flex-col">
          <small className="font-label text-xs uppercase tracking-wider text-lake-forest/70">
            Due today
          </small>
          <b className="font-number text-xl text-lake-forest">
            {formatLabMoney(timeline.dueToday)}
          </b>
        </div>
        {balance ? (
          <div className="flex flex-col">
            <small className="font-label text-xs uppercase tracking-wider text-lake-forest/70">
              Charged {formatShortDate(balance.date)}
            </small>
            <b className="font-number text-xl text-lake-forest">
              {formatLabMoney(balance.amount)}
            </b>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function LabDetailBody({
  timeline,
  rate,
}: {
  timeline: CancellationTimeline;
  rate?: LabRateOption;
}) {
  const pricing = rate ? priceLabStay(LAB_ROOM_PRICE, rate.rateMultiplier, LAB_NIGHTS) : null;
  const rows: Array<[string, number, boolean]> = [
    [`Nightly average · ${LAB_NIGHTS} nights`, pricing ? pricing.nightly : LAB_SUBTOTAL / LAB_NIGHTS, false],
    ["Stay before taxes", pricing ? pricing.subtotal : LAB_SUBTOTAL, false],
    ["Taxes & fees", pricing ? pricing.taxes : LAB_TAXES, false],
    ["Total stay", pricing ? pricing.total : LAB_TOTAL, true],
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <section className="space-y-3">
          <h2 className="font-label text-xs font-bold uppercase tracking-widest text-lake-forest">
            About this rate
          </h2>
          <p className="max-w-prose font-body text-sm leading-relaxed text-lake-forest/85">
            {rate
              ? rate.subtitle ?? rate.tagline ?? rate.description
              : "Lock in your cabin with half down and keep your plans loose. Breakfast at the lodge is on us each morning."}
          </p>
          {rate ? (
            <ul className="space-y-1.5 font-body text-sm text-lake-forest/85">
              {rate.inclusions.map((item) => (
                <li key={item}>✓ {item}</li>
              ))}
            </ul>
          ) : null}
          <p className="max-w-prose font-body text-sm leading-relaxed text-lake-forest/75">
            Change your mind up to {LAB_POLICY.freeCancelDays} days before arrival and your deposit
            comes straight back. Sample copy — replace with the real rate description.
          </p>
        </section>

        <section aria-label="Stay pricing">
          <h2 className="mb-3 font-label text-xs font-bold uppercase tracking-widest text-lake-forest">
            Stay pricing
          </h2>
          <dl className="divide-y divide-lake-forest/15">
            {rows.map(([label, value, strong]) => (
              <div
                key={label}
                className={`flex items-center justify-between gap-4 py-2.5 ${
                  strong ? "text-base font-bold" : "text-sm"
                }`}
              >
                <dt className="font-body text-lake-forest">{label}</dt>
                <dd className="font-number text-lake-forest">{formatLabMoney(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <LabTimeline timeline={timeline} />
    </>
  );
}

function LabRateGrid({ mode, today }: { mode: "drawer" | "tray"; today: string }) {
  const rates = useMemo(() => ratesForLabStay(LAB_NIGHTS), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const trayRef = useRef<HTMLDivElement>(null);

  const openRate = rates.find((r) => r.id === openId) ?? null;

  const tlFor = (rate: LabRateOption) =>
    buildCancellationTimeline(
      today,
      LAB_ARRIVAL,
      priceLabStay(LAB_ROOM_PRICE, rate.rateMultiplier, LAB_NIGHTS).total,
      LAB_POLICY,
    );

  useEffect(() => {
    setOpenId(null);
  }, [mode]);

  useEffect(() => {
    if (openId && mode === "tray") {
      requestAnimationFrame(() =>
        trayRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
      );
    }
  }, [openId, mode]);

  const choose = (id: string) => {
    setChosenId(id);
    setOpenId(null);
  };

  return (
    <div className="mx-auto max-w-400">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {rates.map((rate, index) => {
          const pricing = priceLabStay(LAB_ROOM_PRICE, rate.rateMultiplier, LAB_NIGHTS);
          const isOpen = openId === rate.id;
          const isChosen = chosenId === rate.id;
          const timeline = tlFor(rate);

          return (
            <Card
              key={rate.id}
              className={`flex flex-col gap-3 rounded-sm bg-paper p-6 text-lake-forest sm:p-7 ${
                isChosen || isOpen ? "ring-2 ring-copper" : ""
              }`}
            >
              <p className="font-label text-xs uppercase tracking-widest text-lake-forest/70">
                {index === 0 ? "Most flexible" : rate.eyebrow}
              </p>
              <h2 className="font-heading text-3xl leading-none uppercase">{rate.title}</h2>
              <p className="font-body text-sm text-lake-forest/75">
                {rate.subtitle ?? rate.tagline}
              </p>
              <ul className="flex-1 space-y-1.5 font-body text-sm text-lake-forest/85">
                {rate.inclusions.slice(0, 4).map((item) => (
                  <li key={item}>✓ {item}</li>
                ))}
              </ul>
              <p
                className={`mt-2 font-body text-sm font-bold ${labPhaseSummaryColor(timeline.currentPhase)}`}
              >
                {timeline.summary}
              </p>
              <LabMiniBar timeline={timeline} />
              <div className="mt-1 flex items-baseline justify-between border-t border-lake-forest/15 pt-3 text-sm">
                <span className="font-body text-lake-forest/80">
                  {formatLabMoney(pricing.nightly)} × {LAB_NIGHTS} nights
                </span>
                <b className="font-number text-2xl">{formatLabMoney(pricing.total)}</b>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="transparent"
                  color="dark"
                  size="xs"
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : rate.id)}
                  className="px-0 underline underline-offset-4"
                >
                  {isOpen ? "Hide details" : "View details"}
                </Button>
                <Button
                  type="button"
                  variant="filled"
                  color="dark"
                  size="sm"
                  rounded
                  onClick={() => choose(rate.id)}
                >
                  {isChosen ? "Selected" : "Choose this rate"}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      {mode === "tray" && openRate ? (
        <div
          ref={trayRef}
          key={openRate.id}
          className="mt-4 rounded-sm bg-paper p-6 text-lake-forest sm:p-9"
        >
          <div className="mb-5 flex items-baseline justify-between gap-4">
            <h2 className="font-heading text-3xl leading-none uppercase">{openRate.title}</h2>
            <Button
              type="button"
              variant="transparent"
              color="dark"
              size="xs"
              onClick={() => setOpenId(null)}
              trailingIcon={<IconX className="size-4" aria-hidden="true" />}
              className="px-0 underline underline-offset-4"
            >
              Close
            </Button>
          </div>
          <LabDetailBody timeline={tlFor(openRate)} rate={openRate} />
        </div>
      ) : null}

      {mode === "drawer" ? (
        <Sheet
          open={Boolean(openRate)}
          onOpenChange={(open) => {
            if (!open) setOpenId(null);
          }}
        >
          <SheetContent
            side="bottom"
            size="xl"
            showCloseButton={false}
            className="bg-paper text-lake-forest"
          >
            <div className="mx-auto flex w-full max-w-300 flex-col gap-5">
              <div className="flex items-baseline justify-between gap-4">
                <SheetTitle className="font-heading text-3xl uppercase text-lake-forest">
                  {openRate?.title ?? "Rate details"}
                </SheetTitle>
                <Button
                  type="button"
                  variant="transparent"
                  color="dark"
                  size="xs"
                  onClick={() => setOpenId(null)}
                  trailingIcon={<IconX className="size-4" aria-hidden="true" />}
                  className="px-0 underline underline-offset-4"
                >
                  Close
                </Button>
              </div>
              {openRate ? (
                <>
                  <LabDetailBody timeline={tlFor(openRate)} rate={openRate} />
                  <div className="flex items-center justify-end gap-5 border-t border-lake-forest/15 pt-4">
                    <b className="font-number text-2xl text-lake-forest">
                      {formatLabMoney(
                        priceLabStay(LAB_ROOM_PRICE, openRate.rateMultiplier, LAB_NIGHTS).total,
                      )}
                    </b>
                    <Button
                      type="button"
                      variant="filled"
                      color="dark"
                      size="sm"
                      rounded
                      onClick={() => choose(openRate.id)}
                    >
                      Choose this rate
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}

export function RateCardLab({
  initialMode = "drawer",
  initialScenario = "62",
}: RateCardLabProps) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Rate Card Lab — Urban Cowboy Catskills";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  const [scenario, setScenario] = useState<RateCardLabScenario>(initialScenario);
  const [mode, setMode] = useState<RateCardLabMode>(initialMode);
  const [open, setOpen] = useState(false);

  const days = LAB_SCENARIOS.find((s) => s.id === scenario)?.days ?? 62;
  const today = minusDays(LAB_ARRIVAL, days);
  const timeline = useMemo(
    () => buildCancellationTimeline(today, LAB_ARRIVAL, LAB_TOTAL, LAB_POLICY),
    [today],
  );

  return (
    <main className="min-h-dvh bg-lake-forest px-4 py-10 pb-24 text-lake-forest sm:px-6 sm:py-12">
      <header className="mx-auto mb-7 grid max-w-260 gap-3 text-paper">
        <p className="font-label text-xs uppercase tracking-widest opacity-80">
          Design lab · Rate card
        </p>

        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Preview layout">
          {LAB_MODES.map((option) => (
            <Button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={mode === option.id}
              rounded
              size="xs"
              variant={mode === option.id ? "filled" : "outline"}
              color="light"
              onClick={() => setMode(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div
          className="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label="Preview booking scenario"
        >
          {LAB_SCENARIOS.map((option) => (
            <Button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={scenario === option.id}
              rounded
              size="xs"
              variant={scenario === option.id ? "filled" : "outline"}
              color="light"
              onClick={() => setScenario(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <p className="font-body text-xs opacity-75">
          Booking on {formatShortDate(today)} · Arriving {formatShortDate(LAB_ARRIVAL)} · Sample
          prices
        </p>
      </header>

      {mode === "single" ? (
        <Card className="mx-auto max-w-260 overflow-hidden rounded-sm bg-paper text-lake-forest">
          <div className="grid grid-cols-1 items-end gap-4 p-6 sm:grid-cols-[1fr_auto] sm:gap-8 sm:p-9">
            <div>
              <p className="font-label text-xs uppercase tracking-widest text-lake-forest/70">
                Keep your options open
              </p>
              <h1 className="mt-1.5 font-heading text-4xl leading-none uppercase">Ride Easy</h1>
              <p
                className={`mt-2.5 font-body text-sm font-bold ${labPhaseSummaryColor(timeline.currentPhase)}`}
              >
                {timeline.summary}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <div className="font-number text-3xl font-bold">
                {formatLabMoney(LAB_SUBTOTAL / LAB_NIGHTS)}
              </div>
              <div className="font-body text-xs text-lake-forest/70">
                per night · excl. taxes
              </div>
            </div>
            <div className="col-span-full">
              <LabMiniBar timeline={timeline} />
            </div>
            <div className="col-span-full flex items-center justify-between gap-4">
              <Button
                type="button"
                variant="transparent"
                color="dark"
                size="xs"
                aria-expanded={open}
                onClick={() => setOpen((cur) => !cur)}
                className="px-0 underline underline-offset-4"
              >
                {open ? "Hide details" : "View details"}
              </Button>
              <Button type="button" variant="filled" color="dark" size="sm" rounded>
                Book this rate
              </Button>
            </div>
          </div>
          {open ? (
            <div className="border-t border-lake-forest/15 p-6 sm:p-9">
              <LabDetailBody timeline={timeline} />
            </div>
          ) : null}
        </Card>
      ) : (
        <LabRateGrid mode={mode} today={today} />
      )}
    </main>
  );
}
