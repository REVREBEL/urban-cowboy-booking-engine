import { useEffect, useMemo, useState } from "react";
import { SmartImage } from "@components/global/ui";
import {
  addOnKind,
  addOnStayDates,
  deliveryTimeOptions,
  normalizeAddOnPreference,
  WINE_PREFERENCES,
} from "@lib/extras/addonSmartLogic";
import { clampRequestedUnits, normalizeExtraQuantity } from "@lib/extras/extrasMerchandising";
import { fmtDate, imgUrl, money } from "@lib/formatting/format";
import {
  Badge,
  Button,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
  Input,
  Switch,
  Textarea,
} from "@primitives";
import {
  IconCheck,
  IconClock,
  IconDog,
  IconGift,
  IconHeart,
  IconMinus,
  IconPlus,
  IconSparkles,
  IconGlassFull,
  IconX,
} from "@tabler/icons-react";
import type {
  AddonSchedulePreference,
  AddonStayCriteria,
  MerchandisedAddOn,
} from "@/types/add-on-cms";

export interface AddonCustomizerModalProps {
  isOpen: boolean;
  addon: MerchandisedAddOn;
  imageBaseUrl: string;
  searchCriteria: AddonStayCriteria;
  currentPreference?: AddonSchedulePreference;
  onSave: (preference: AddonSchedulePreference) => void;
  onClose: () => void;
}

export function AddonCustomizerModal({
  isOpen,
  addon,
  imageBaseUrl,
  searchCriteria,
  currentPreference,
  onSave,
  onClose,
}: AddonCustomizerModalProps) {
  const kind = useMemo(() => addOnKind(addon), [addon]);
  const stayDates = useMemo(() => addOnStayDates(searchCriteria), [searchCriteria]);
  const isOneNightStay = searchCriteria.nights <= 1;
  const arrivalDateInfo = stayDates[0];
  const smartPreference = useMemo(
    () => normalizeAddOnPreference(addon, searchCriteria, currentPreference),
    [addon, searchCriteria, currentPreference],
  );
  const quantityPolicy = useMemo(
    () =>
      normalizeExtraQuantity({
        enableQuantity: addon.enableQuantity ?? null,
        quantityCap: addon.quantityCap ?? null,
      }),
    [addon.enableQuantity, addon.quantityCap],
  );

  const [deliveryType, setDeliveryType] = useState(
    smartPreference.deliveryType ?? "scheduled-day",
  );
  const [isGift, setIsGift] = useState(smartPreference.isGift ?? false);
  const [selectedDateIso, setSelectedDateIso] = useState(
    smartPreference.selectedDateIso ?? arrivalDateInfo.isoDate,
  );
  const [selectedTime, setSelectedTime] = useState(
    smartPreference.selectedTime ?? "Waiting in room prior to check-in",
  );
  const [customTime, setCustomTime] = useState(smartPreference.customTime ?? "");
  const [giftRecipient, setGiftRecipient] = useState(smartPreference.giftRecipient ?? "");
  const [includeCard, setIncludeCard] = useState(smartPreference.includeCard ?? false);
  const [cardMessage, setCardMessage] = useState(smartPreference.cardMessage ?? "");
  const [itemCustomization, setItemCustomization] = useState(
    smartPreference.itemCustomization ?? "",
  );
  const [dietaryNote, setDietaryNote] = useState(smartPreference.dietaryNote ?? "");
  const [requestedUnits, setRequestedUnits] = useState(
    clampRequestedUnits(quantityPolicy, smartPreference.requestedUnits),
  );

  useEffect(() => {
    if (!isOpen) return;
    setDeliveryType(smartPreference.deliveryType ?? "scheduled-day");
    setIsGift(smartPreference.isGift ?? false);
    setSelectedDateIso(smartPreference.selectedDateIso ?? arrivalDateInfo.isoDate);
    setSelectedTime(smartPreference.selectedTime ?? "Waiting in room prior to check-in");
    setCustomTime(smartPreference.customTime ?? "");
    setGiftRecipient(smartPreference.giftRecipient ?? "");
    setIncludeCard(smartPreference.includeCard ?? false);
    setCardMessage(smartPreference.cardMessage ?? "");
    setItemCustomization(smartPreference.itemCustomization ?? "");
    setDietaryNote(smartPreference.dietaryNote ?? "");
    setRequestedUnits(clampRequestedUnits(quantityPolicy, smartPreference.requestedUnits));
  }, [isOpen, smartPreference, arrivalDateInfo.isoDate, quantityPolicy]);

  const selectedDateObj =
    stayDates.find((entry) => entry.isoDate === selectedDateIso) ?? arrivalDateInfo;
  const resolvedImage = addon.imageUrl ?? imgUrl(imageBaseUrl, addon.imageId, 900);

  const handleConfirm = () => {
    const finalPreference: AddonSchedulePreference = {
      deliveryType,
      selectedDate: isOneNightStay ? arrivalDateInfo.fullLabel : selectedDateObj.fullLabel,
      selectedDateIso: isOneNightStay ? arrivalDateInfo.isoDate : selectedDateIso,
      selectedTime:
        selectedTime === "Other custom time" && customTime ? customTime : selectedTime,
      customTime,
      isGift,
      giftRecipient,
      includeCard,
      cardMessage: includeCard ? cardMessage : undefined,
      itemCustomization,
      dietaryNote,
      ...(quantityPolicy.enabled
        ? {
            requestedUnits: clampRequestedUnits(quantityPolicy, requestedUnits),
            requestedUnitsCap: quantityPolicy.cap,
          }
        : {}),
    };
    onSave(finalPreference);
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup
            size="xl"
            className="flex max-h-[92dvh] w-full max-w-5xl flex-col gap-0 overflow-hidden border-2 border-cowboy-umber bg-paper p-0 text-smoke"
          >
            {/* Header strip */}
            <div className="flex items-center justify-between border-b border-cowboy-umber/20 bg-alpine-linen px-5 py-4 sm:px-8">
              <span className="font-label text-xs font-bold uppercase tracking-widest text-copper">
                Urban Cowboy Catskills
              </span>
              <DialogClose
                render={
                  <Button
                    type="button"
                    variant="outline"
                    color="dark"
                    size="xs"
                    aria-label="Close customize dialog"
                    className="size-9 rounded-full p-0!"
                  />
                }
              >
                <IconX className="size-4" aria-hidden="true" />
              </DialogClose>
            </div>

            {/* Body */}
            <div className="flex flex-1 flex-col overflow-y-auto lg:flex-row">
              {/* Left summary pane */}
              <div className="flex w-full shrink-0 flex-col justify-between gap-6 border-b border-cowboy-umber/15 bg-alpine-linen-fade p-5 sm:p-7 lg:w-88 lg:border-b-0 lg:border-r">
                <div className="space-y-5">
                  <div className="relative h-48 overflow-hidden rounded-2xl border border-cowboy-umber/15 bg-smoke/10 sm:h-52">
                    {resolvedImage ? (
                      <SmartImage
                        src={resolvedImage}
                        alt={addon.name}
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                    <Badge
                      variant="filled"
                      className="absolute right-3 top-3 rounded-sm bg-paper px-3 py-1 font-number text-lg font-bold text-smoke shadow-sm"
                    >
                      {money(addon.price, addon.currency)}
                    </Badge>
                  </div>

                  <div>
                    <DialogTitle className="font-heading text-2xl uppercase leading-tight text-smoke">
                      {addon.name}
                    </DialogTitle>
                    {addon.description ? (
                      <p className="mt-2 font-body text-sm leading-relaxed text-alpine-linen-900">
                        {addon.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-2.5 rounded-2xl border border-cowboy-umber/15 bg-paper/85 p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-label text-xs font-bold uppercase tracking-wider text-copper">
                        Requested Delivery Time
                      </span>
                      <IconClock className="size-4 text-copper" aria-hidden="true" />
                    </div>
                    <p className="font-body text-xs font-semibold text-cowboy-umber">
                      {kind === "fresh-cut-flowers" && !isGift
                        ? "Arranged in room prior to arrival"
                        : `${isOneNightStay ? arrivalDateInfo.dayName : selectedDateObj.dayName} · ${selectedTime.split("(")[0].trim()}`}
                    </p>
                  </div>

                  {includeCard && cardMessage ? (
                    <div className="space-y-2 rounded-2xl border-2 border-dashed border-alpine-linen bg-paper p-4">
                      <div className="flex items-center justify-between border-b border-alpine-linen/60 pb-2">
                        <span className="font-label text-xs font-bold uppercase tracking-wider text-copper">
                          Letterpress Card Preview
                        </span>
                        <IconHeart className="size-3.5 text-copper" aria-hidden="true" />
                      </div>
                      {giftRecipient ? (
                        <p className="font-body text-sm font-bold text-cowboy-umber">
                          {giftRecipient}
                        </p>
                      ) : null}
                      <p className="whitespace-pre-wrap font-body text-sm italic text-smoke">
                        &ldquo;{cardMessage}&rdquo;
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="border-t border-cowboy-umber/15 pt-4 text-xs text-smoke-fade">
                  <span className="block font-label font-bold uppercase tracking-wider text-smoke">
                    Your Itinerary
                  </span>
                  <span className="mt-1 block font-body">
                    {fmtDate(searchCriteria.checkIn)} to {fmtDate(searchCriteria.checkOut)} ·{" "}
                    {searchCriteria.nights} {searchCriteria.nights === 1 ? "Night" : "Nights"}
                  </span>
                </div>
              </div>

              {/* Right configuration pane */}
              <div className="flex-1 space-y-6 bg-paper p-5 sm:p-8">
                {/* COW-158 Request-only quantity */}
                {quantityPolicy.enabled ? (
                  <div className="space-y-3">
                    <div>
                      <h4 className="font-heading text-xl uppercase text-smoke">
                        How many would you like?
                      </h4>
                      <p className="mt-1 font-body text-xs text-alpine-linen-900">
                        Up to {quantityPolicy.cap} per room, per stay. Mews prices one unit at
                        checkout; extra units are a request for the front desk.
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-4 rounded-full border-2 border-cowboy-umber/20 bg-paper px-3 py-1.5">
                      <Button
                        type="button"
                        aria-label="Fewer units"
                        variant="transparent"
                        color="dark"
                        size="xs"
                        disabled={requestedUnits <= 1}
                        onClick={() => setRequestedUnits((units) => Math.max(1, units - 1))}
                        className="size-8 rounded-full p-0!"
                      >
                        <IconMinus className="size-4" aria-hidden="true" />
                      </Button>
                      <span
                        aria-live="polite"
                        className="min-w-8 text-center font-number text-lg font-bold text-smoke"
                      >
                        {requestedUnits}
                      </span>
                      <Button
                        type="button"
                        aria-label="More units"
                        variant="transparent"
                        color="dark"
                        size="xs"
                        disabled={requestedUnits >= quantityPolicy.cap}
                        onClick={() =>
                          setRequestedUnits((units) => Math.min(quantityPolicy.cap, units + 1))
                        }
                        className="size-8 rounded-full p-0!"
                      >
                        <IconPlus className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Flowers: Waiting vs Gift */}
                {kind === "fresh-cut-flowers" ? (
                  <div className="space-y-3">
                    <h4 className="font-heading text-xl uppercase text-smoke">
                      Waiting for you, or a gift?
                    </h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Button
                        type="button"
                        variant={!isGift ? "filled" : "outline"}
                        color="dark"
                        aria-pressed={!isGift}
                        onClick={() => {
                          setIsGift(false);
                          setDeliveryType("waiting-in-room");
                          setSelectedTime("Waiting in room prior to check-in (4:00 PM)");
                        }}
                        className="h-auto w-full min-w-0 items-start justify-start whitespace-normal! p-4 text-left normal-case!"
                      >
                        <span className="flex min-w-0 flex-col items-start gap-1.5 text-left whitespace-normal!">
                          <span className="inline-flex items-center gap-1.5 font-label text-sm uppercase">
                            <IconSparkles className="size-4 shrink-0" aria-hidden="true" />
                            Just for us in the room
                          </span>
                          <span className="font-body text-xs font-normal normal-case opacity-80">
                            Arranged in a vase prior to 4:00 PM check-in.
                          </span>
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant={isGift ? "filled" : "outline"}
                        color="dark"
                        aria-pressed={isGift}
                        onClick={() => {
                          setIsGift(true);
                          setDeliveryType("gift-surprise");
                          setIncludeCard(true);
                        }}
                        className="h-auto w-full min-w-0 items-start justify-start whitespace-normal! p-4 text-left normal-case!"
                      >
                        <span className="flex min-w-0 flex-col items-start gap-1.5 text-left whitespace-normal!">
                          <span className="inline-flex items-center gap-1.5 font-label text-sm uppercase">
                            <IconGift className="size-4 shrink-0" aria-hidden="true" />
                            A gift or surprise
                          </span>
                          <span className="font-body text-xs font-normal normal-case opacity-80">
                            Hand-delivered with a complimentary letterpress card.
                          </span>
                        </span>
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Date & Timing */}
                {kind !== "fresh-cut-flowers" || isGift ? (
                  <div className="space-y-4">
                    <div>
                      <h4 className="font-heading text-xl uppercase text-smoke">
                        {isOneNightStay
                          ? `Requested Delivery Time on ${arrivalDateInfo.fullDateLabel}`
                          : "Which day of your stay?"}
                      </h4>
                    </div>

                    {!isOneNightStay ? (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {stayDates.map((dateObj) => {
                          const active = selectedDateIso === dateObj.isoDate;
                          return (
                            <Button
                              key={dateObj.isoDate}
                              type="button"
                              variant={active ? "filled" : "outline"}
                              color="dark"
                              aria-pressed={active}
                              onClick={() => setSelectedDateIso(dateObj.isoDate)}
                              className="h-auto w-full min-w-0 items-start justify-start whitespace-normal! p-3.5 text-left normal-case!"
                            >
                              <span className="flex min-w-0 flex-col items-start gap-0.5 text-left whitespace-normal!">
                                <span className="font-label text-xs uppercase opacity-75">
                                  {dateObj.isArrival
                                    ? "Night 1 · Arrival"
                                    : `Night ${dateObj.index + 1}`}
                                </span>
                                <span className="font-body text-sm font-bold">{dateObj.dayName}</span>
                                <span className="font-body text-xs font-normal opacity-80">
                                  {dateObj.fullDateLabel}
                                </span>
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <p className="font-label text-xs font-bold uppercase tracking-wider text-cowboy-umber">
                        Preferred Timing on {selectedDateObj.dayName}
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {deliveryTimeOptions(selectedDateObj).map((option) => {
                          const active = selectedTime === option;
                          return (
                            <Button
                              key={option}
                              type="button"
                              variant={active ? "filled" : "outline"}
                              color="dark"
                              size="sm"
                              aria-pressed={active}
                              onClick={() => setSelectedTime(option)}
                              trailingIcon={
                                active ? (
                                  <IconCheck className="size-4 shrink-0" aria-hidden="true" />
                                ) : undefined
                              }
                              className="h-auto min-h-11 w-full min-w-0 justify-between whitespace-normal! px-3.5 py-3 text-left font-body text-xs leading-snug normal-case!"
                            >
                              <span className="min-w-0 whitespace-normal!">{option}</span>
                            </Button>
                          );
                        })}
                      </div>
                      {selectedTime === "Other custom time" ? (
                        <Input
                          id="addon-custom-time"
                          label="Custom time"
                          value={customTime}
                          onChange={(event) => setCustomTime(event.target.value)}
                          placeholder="e.g. 7:15 PM right after dining"
                        />
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {/* Bespoke fields */}
                {kind === "celebration-cake" ? (
                  <Input
                    id="addon-cake-inscription"
                    label="Piped Cake Inscription (Optional)"
                    value={itemCustomization}
                    maxLength={50}
                    onChange={(event) => setItemCustomization(event.target.value)}
                    placeholder="e.g., Happy Anniversary!"
                  />
                ) : null}

                {kind === "wine-bottle" ? (
                  <div className="space-y-2.5 rounded-2xl border border-cowboy-umber/15 bg-alpine-linen/40 p-4">
                    <p className="inline-flex items-center gap-2 font-label text-xs font-bold uppercase tracking-wider text-cowboy-umber">
                      <IconGlassFull className="size-4 text-copper" aria-hidden="true" />
                      Choose Your Wine Varietal
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {WINE_PREFERENCES.map((wine) => (
                        <Button
                          key={wine}
                          type="button"
                          variant={itemCustomization === wine ? "filled" : "outline"}
                          color="dark"
                          size="xs"
                          aria-pressed={itemCustomization === wine}
                          onClick={() => setItemCustomization(wine)}
                          className="h-auto min-w-0 justify-start whitespace-normal! px-3 py-2.5 text-left font-body text-xs normal-case!"
                        >
                          <span className="min-w-0 whitespace-normal!">{wine}</span>
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {kind === "pup-stay" ? (
                  <div className="space-y-3 rounded-2xl border border-cowboy-umber/15 bg-alpine-linen/40 p-4">
                    <p className="inline-flex items-center gap-2 font-label text-xs font-bold uppercase tracking-wider text-cowboy-umber">
                      <IconDog className="size-4 text-copper" aria-hidden="true" />
                      Tell Us About Your Dog
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input
                        id="addon-dog-name"
                        label="Dog's Name"
                        value={itemCustomization}
                        onChange={(event) => setItemCustomization(event.target.value)}
                        placeholder="e.g., Barnaby"
                      />
                      <Input
                        id="addon-dog-breed"
                        label="Breed or Weight"
                        value={dietaryNote}
                        onChange={(event) => setDietaryNote(event.target.value)}
                        placeholder="e.g., Golden Retriever, 65 lbs"
                      />
                    </div>
                  </div>
                ) : null}

                {kind === "hummus-crudites" || kind === "chocolate-truffles" ? (
                  <Input
                    id="addon-dietary-note"
                    label="Dietary Preferences or Allergies (Optional)"
                    value={dietaryNote}
                    onChange={(event) => setDietaryNote(event.target.value)}
                    placeholder="e.g., nut allergy, gluten-free crackers..."
                  />
                ) : null}

                {/* Letterpress card */}
                {kind === "celebration-cake" || kind === "fresh-cut-flowers" || isGift ? (
                  <div className="space-y-4 rounded-2xl border border-cowboy-umber/20 bg-paper p-4">
                    <Switch
                      checked={includeCard}
                      onCheckedChange={setIncludeCard}
                      label="Include Handwritten Cowboy Note Card?"
                      description="Complimentary letterpress card hand-penned by our front desk team."
                    />
                    {includeCard ? (
                      <div className="space-y-3 border-t border-cowboy-umber/15 pt-3">
                        <Input
                          id="addon-gift-recipient"
                          label="Recipient Name"
                          value={giftRecipient}
                          onChange={(event) => setGiftRecipient(event.target.value)}
                          placeholder="e.g., To: Sarah"
                        />
                        <Textarea
                          id="addon-card-message"
                          label="Your Personal Note"
                          rows={3}
                          value={cardMessage}
                          onChange={(event) => setCardMessage(event.target.value)}
                          placeholder="Write your note here…"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-col items-center justify-between gap-3 border-t border-cowboy-umber/20 bg-alpine-linen px-5 py-4 sm:flex-row sm:px-8">
              <p className="text-center font-body text-xs text-smoke-fade sm:text-left">
                <strong className="text-smoke">Summary: </strong>
                {kind === "fresh-cut-flowers" && !isGift
                  ? `Arranged in room prior to check-in (${arrivalDateInfo.dayName})`
                  : `${isOneNightStay ? arrivalDateInfo.dayName : selectedDateObj.dayName} · ${selectedTime}${
                      quantityPolicy.enabled && requestedUnits > 1
                        ? ` · ${requestedUnits} requested`
                        : ""
                    }`}
              </p>
              <div className="flex w-full items-center gap-3 sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  color="dark"
                  size="sm"
                  onClick={onClose}
                  className="flex-1 sm:flex-initial"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="filled"
                  color="dark"
                  size="sm"
                  onClick={handleConfirm}
                  className="flex-1 sm:flex-initial"
                >
                  Confirm &amp; Add to Stay
                </Button>
              </div>
            </div>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
