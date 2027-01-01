import { useMemo, useState, type FormEvent } from "react";
import { formatShortDate } from "@lib/rates/cancellationTimeline";
import { phaseHeading, resolvePolicyLanguage } from "@lib/rates/policyLanguage";
import { resolveRateCardConfig } from "@lib/rates/rateCardConfig";
import { cancellationConfirmation } from "@lib/rates/rateCardLiveContent";
import {
  depositShareForRate,
  formatRateSelectionHeading,
  pricingForRate,
  ratePerksFromSupportingText,
  sortRatesByConfig,
  timelineForRate,
} from "@lib/rates/ratePricing";
import {
  Button,
  Card,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
  Input,
  Sheet,
  SheetContent,
  SheetTitle,
} from "@primitives";
import { IconArrowLeft, IconX } from "@tabler/icons-react";
import type { ShapedRate } from "@/types/mews";
import type { PolicyLanguage } from "@/types/policy-language";
import type { RateCardConfig } from "@/types/rate-card";
import { BasicRateCard } from "./BasicRateCard";
import { BasicRateDetailPopup } from "./BasicRateDetailPopup";

export interface ProductionRateTrayProps {
  roomName: string;
  checkIn: string;
  nights: number;
  rates: readonly ShapedRate[];
  configs: readonly RateCardConfig[];
  policyLanguage?: Partial<PolicyLanguage>;
  selectedRateId?: string | null;
  onSelectRate: (rate: ShapedRate) => void;
  onChangeRoom: () => void;
  showChangeRoomAction?: boolean;
  invertedHeader?: boolean;
  onUnlockMember?: (
    email: string,
    rate: ShapedRate,
  ) => Promise<{ eligible: boolean; rate?: ShapedRate | null }>;
}

export function ProductionRateTray({
  roomName,
  checkIn,
  nights,
  rates,
  configs,
  policyLanguage,
  selectedRateId = null,
  onSelectRate,
  onChangeRoom,
  showChangeRoomAction = true,
  invertedHeader = false,
  onUnlockMember,
}: ProductionRateTrayProps) {
  const language = resolvePolicyLanguage(policyLanguage);
  const [openRateId, setOpenRateId] = useState<string | null>(null);
  const [unlockRateId, setUnlockRateId] = useState<string | null>(null);
  const [memberEmail, setMemberEmail] = useState("");
  const [unlockPending, setUnlockPending] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const sortedRates = useMemo(
    () => sortRatesByConfig(rates, configs),
    [rates, configs],
  );

  const unlockRateCandidate =
    sortedRates.find((rate) => rate.rateId === unlockRateId) ?? null;

  const openRate =
    sortedRates.find((rate) => rate.rateId === openRateId) ?? null;
  const openConfig = openRate
    ? resolveRateCardConfig(configs, openRate.rateId)
    : null;
  const openDirectConfig =
    openConfig?.matchedBy === "mews-rate-id" ? openConfig : null;
  const openPricing = openRate ? pricingForRate(openRate, nights) : null;

  const requestSelection = (rate: ShapedRate, config: RateCardConfig | null) => {
    if (rate.isPrivate && !config?.memberOnly) return;
    if (config?.memberOnly) {
      setUnlockError(null);
      setMemberEmail("");
      setUnlockRateId(rate.rateId);
      return;
    }
    setOpenRateId(null);
    onSelectRate(rate);
  };

  const handleUnlock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!unlockRateCandidate || !onUnlockMember || unlockPending) return;
    setUnlockPending(true);
    setUnlockError(null);
    try {
      const result = await onUnlockMember(memberEmail.trim(), unlockRateCandidate);
      if (
        !result.eligible ||
        !result.rate ||
        result.rate.rateId !== unlockRateCandidate.rateId
      ) {
        setUnlockError("We couldn't verify eligibility for this rate. Please try another rate.");
        return;
      }
      setUnlockRateId(null);
      setOpenRateId(null);
      onSelectRate(result.rate);
    } catch {
      setUnlockError("Unable to verify your membership right now. Please try again.");
    } finally {
      setUnlockPending(false);
    }
  };

  return (
    <section
      className="mx-auto w-full max-w-400 px-4 py-8 pb-24 sm:px-6 lg:px-12 lg:py-12"
      aria-labelledby="rate-selection-title"
    >
      <div
        className={`mb-8 flex flex-col items-start justify-between gap-4 md:flex-row md:items-end ${
          invertedHeader ? "text-paper" : "text-foreground"
        }`}
      >
        <div className="min-w-0">
          <p className="font-label text-xs uppercase tracking-widest opacity-80">
            {formatRateSelectionHeading(checkIn, nights)}
          </p>
          <h1
            id="rate-selection-title"
            className="mt-2 font-heading text-4xl leading-none uppercase sm:text-5xl lg:text-6xl"
          >
            {roomName}
          </h1>
        </div>
        {showChangeRoomAction ? (
          <Button
            type="button"
            variant="transparent"
            color={invertedHeader ? "light" : "dark"}
            size="xs"
            onClick={onChangeRoom}
            leadingIcon={<IconArrowLeft className="size-4" aria-hidden="true" />}
          >
            Change room
          </Button>
        ) : null}
      </div>

      {sortedRates.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {sortedRates.map((rate, index) => {
            const config = resolveRateCardConfig(configs, rate.rateId);
            const directConfig = config?.matchedBy === "mews-rate-id" ? config : null;
            const timeline = timelineForRate(rate, config, checkIn);
            const isOpen = openRateId === rate.rateId;
            const isSelected = selectedRateId === rate.rateId;
            const eyebrow =
              directConfig?.eyebrow ||
              (rate.isPrivate
                ? "Exclusive rate"
                : index === 0
                  ? "Most flexible"
                  : rate.knownRateGroup?.replace(/_/g, " ") || "Available rate");
            const headline = directConfig?.headline || rate.name;
            const description = directConfig?.description || rate.description;
            const policyText = config
              ? cancellationConfirmation(rate, config, checkIn)
              : rate.knownRateGroup === "NON_REFUNDABLE"
                ? "Full Prepay Non Refundable"
                : "See rate details for cancellation terms";
            const policySummary = timeline
              ? `${phaseHeading(timeline.currentPhase, language)}${
                  timeline.phases.length > 1
                    ? ` until ${formatShortDate(timeline.phases[0].end)}`
                    : ""
                }`
              : rate.knownRateGroup === "NON_REFUNDABLE"
                ? language.nonRefundableLanguage
                : policyText;

            return (
              <BasicRateCard
                key={rate.rateId}
                eyebrow={eyebrow}
                name={headline}
                description={description}
                perks={
                  rate.knownRateGroup === "PACKAGE"
                    ? ratePerksFromSupportingText(directConfig?.supportingText)
                    : undefined
                }
                policy={policySummary}
                roomSummary={`${roomName}, ${nights} ${nights === 1 ? "night" : "nights"}`}
                total={rate.totalGross}
                currency={rate.currency}
                variant={
                  directConfig?.memberOnly
                    ? "member"
                    : rate.knownRateGroup === "PACKAGE"
                      ? "package"
                      : "default"
                }
                isSelected={isSelected}
                isDetailsOpen={isOpen}
                onDetails={() => setOpenRateId(isOpen ? null : rate.rateId)}
                detailsLabel={isOpen ? "Hide Details" : "View Details"}
                onConfirm={() => requestSelection(rate, directConfig)}
                confirmLabel={
                  directConfig?.memberOnly
                    ? "Unlock this rate"
                    : config?.ctaLabel?.trim() || undefined
                }
                disabled={
                  rate.totalGross == null ||
                  (Boolean(directConfig?.memberOnly) && !onUnlockMember) ||
                  (rate.isPrivate && !directConfig?.memberOnly)
                }
              />
            );
          })}
        </div>
      ) : (
        <Card className="mx-auto mt-12 max-w-lg border-(length:--bk-card-border-width) border-(--bk-border)/25 bg-card p-8 text-center text-card-foreground">
          <p className="font-body text-sm text-card-foreground/80">
            No rates are available for this room on these dates.
          </p>
          <Button
            type="button"
            variant="outline"
            color="dark"
            size="sm"
            className="mt-5"
            onClick={onChangeRoom}
          >
            Browse other rooms
          </Button>
        </Card>
      )}

      <Sheet
        open={Boolean(openRate)}
        onOpenChange={(open) => {
          if (!open) setOpenRateId(null);
        }}
      >
        <SheetContent side="bottom" size="xl" showCloseButton={false} className="p-0">
          <SheetTitle className="sr-only">
            {openRate ? `${openDirectConfig?.headline || openRate.name} details` : "Rate details"}
          </SheetTitle>
          {openRate && openPricing ? (
            <BasicRateDetailPopup
              name={openDirectConfig?.headline || openRate.name}
              eyebrow={openDirectConfig?.eyebrow || "Rate details"}
              description={
                openDirectConfig?.description ||
                openRate.description ||
                "Book direct for the best available offer."
              }
              supportingText={openDirectConfig?.supportingText}
              nightly={openPricing.nightly}
              subtotal={openPricing.subtotal}
              taxes={openPricing.taxes}
              total={openPricing.total}
              dueToday={
                openRate.totalGross == null
                  ? null
                  : openRate.totalGross * depositShareForRate(openRate)
              }
              currency={openRate.currency}
              nights={nights}
              policyText={
                openConfig
                  ? cancellationConfirmation(openRate, openConfig, checkIn)
                  : openRate.knownRateGroup === "NON_REFUNDABLE"
                    ? "Full Prepay Non Refundable"
                    : "See rate details for cancellation terms"
              }
              timeline={timelineForRate(openRate, openConfig, checkIn)}
              arrivalDate={checkIn}
              language={language}
              onClose={() => setOpenRateId(null)}
              onConfirm={() => requestSelection(openRate, openDirectConfig)}
              confirmLabel={
                openDirectConfig?.memberOnly
                  ? "Unlock this rate"
                  : openConfig?.ctaLabel?.trim() || "Confirm rate"
              }
              disabled={
                openRate.totalGross == null ||
                (Boolean(openDirectConfig?.memberOnly) && !onUnlockMember) ||
                (openRate.isPrivate && !openDirectConfig?.memberOnly)
              }
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog
        open={Boolean(unlockRateCandidate)}
        onOpenChange={(open) => {
          if (!open && !unlockPending) setUnlockRateId(null);
        }}
      >
        <DialogPortal>
          <DialogBackdrop />
          <DialogViewport>
            <DialogPopup size="md" className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <DialogTitle className="font-heading text-2xl uppercase">
                  Unlock your rate
                </DialogTitle>
                <DialogClose
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      color="dark"
                      size="xs"
                      aria-label="Close member rate dialog"
                      disabled={unlockPending}
                      className="size-8 rounded-full p-0!"
                    />
                  }
                >
                  <IconX className="size-4" aria-hidden="true" />
                </DialogClose>
              </div>
              <p className="font-body text-sm text-card-foreground/80">
                Enter your email to verify member eligibility before choosing this rate.
              </p>
              <form onSubmit={(event) => void handleUnlock(event)} className="space-y-4">
                <Input
                  id="rate-member-email"
                  type="email"
                  autoComplete="email"
                  required
                  label="Email address"
                  value={memberEmail}
                  onChange={(event) => setMemberEmail(event.target.value)}
                  disabled={unlockPending}
                  error={unlockError ?? undefined}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    color="dark"
                    size="sm"
                    onClick={() => setUnlockRateId(null)}
                    disabled={unlockPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="filled"
                    color="dark"
                    size="sm"
                    disabled={!onUnlockMember || unlockPending}
                  >
                    {unlockPending ? "Verifying…" : "Verify membership"}
                  </Button>
                </div>
              </form>
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
      </Dialog>
    </section>
  );
}
