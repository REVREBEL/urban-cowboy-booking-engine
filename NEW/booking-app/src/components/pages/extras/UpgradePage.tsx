import { useEffect, useMemo, useState } from "react";
import { SmartImage } from "@components/global/ui";
import { useBooking } from "@lib/booking/bookingContext";
import { t } from "@lib/content/i18n";
import { spaceLabel, upgradeBenefits, upgradeRooms } from "@lib/extras/extrasFiltering";
import { imgUrl, money } from "@lib/formatting/format";
import type { ShapedRate, ShapedRoom } from "@/types/mews";
import { Badge, Button, Card } from "@primitives";
import {
  IconArrowLeft,
  IconArrowRight,
  IconBed,
  IconCheck,
  IconSparkles,
  IconUsers,
} from "@tabler/icons-react";

export function UpgradePage() {
  const {
    hydrating,
    availableRooms,
    selectedRoom,
    selectedRate,
    selectRoomRate,
    imageBaseUrl,
    nightsCount,
    currency,
    goTo,
  } = useBooking();

  useEffect(() => {
    if (!hydrating && (!selectedRoom || !selectedRate)) {
      goTo("results");
    }
  }, [hydrating, selectedRoom, selectedRate, goTo]);

  // Freeze baseline choice once hydration settles so selecting an upgrade keeps the comparison list stable.
  const [base, setBase] = useState<{
    room: ShapedRoom;
    rate: ShapedRate;
    total: number;
  } | null>(() =>
    selectedRoom && selectedRate
      ? {
          room: selectedRoom,
          rate: selectedRate,
          total: selectedRate.totalGross ?? selectedRoom.fromGross ?? 0,
        }
      : null,
  );

  useEffect(() => {
    if (!base && !hydrating && selectedRoom && selectedRate) {
      setBase({
        room: selectedRoom,
        rate: selectedRate,
        total: selectedRate.totalGross ?? selectedRoom.fromGross ?? 0,
      });
    }
  }, [base, hydrating, selectedRoom, selectedRate]);

  const baseRoomForList = base?.room ?? selectedRoom;
  const baseTotalForList = base ? base.total : selectedRate?.totalGross ?? selectedRoom?.fromGross ?? 0;

  const ups = useMemo(
    () => upgradeRooms(availableRooms, baseRoomForList, baseTotalForList),
    [availableRooms, baseRoomForList, baseTotalForList],
  );

  if (hydrating || !selectedRoom || !selectedRate) return null;

  const baseRoom = base?.room ?? selectedRoom;
  const baseRate = base?.rate ?? selectedRate;
  const baseTotal = base ? base.total : selectedRate.totalGross ?? selectedRoom.fromGross ?? 0;
  const upgraded = selectedRoom.roomTypeId !== baseRoom.roomTypeId;
  const currentImg = imgUrl(imageBaseUrl, selectedRoom.imageIds[0], 300);

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <Button
        type="button"
        variant="transparent"
        color="dark"
        size="xs"
        onClick={() => goTo("guest")}
        leadingIcon={<IconArrowLeft className="size-4" aria-hidden="true" />}
        className="mb-6 px-0 uppercase tracking-widest text-smoke-fade hover:text-cowboy-umber"
      >
        {t("upgrade.backLabel")}
      </Button>

      <header className="mb-8 border-b border-alpine-linen pb-6">
        <h1 className="font-heading text-3xl uppercase text-smoke sm:text-4xl">
          {t("upgrade.title")}
        </h1>
        <p className="mt-2 font-body text-sm text-alpine-linen-900 sm:text-base">
          {t("upgrade.subtitle")}
        </p>
      </header>

      <div className="space-y-5">
        <Card className="flex items-center gap-4 border border-cowboy-umber/15 bg-paper p-4">
          <div className="h-14 w-16 shrink-0 overflow-hidden rounded-lg bg-smoke/10">
            {currentImg ? (
              <SmartImage
                src={currentImg}
                alt={selectedRoom.name}
                className="h-full w-full object-cover"
              />
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-label text-xs uppercase tracking-wider text-smoke-fade">
              {t("upgrade.currentChoice")}
            </p>
            <p className="truncate font-heading text-base uppercase text-smoke">
              {selectedRoom.name}
            </p>
            <p className="font-body text-xs text-smoke-fade">{selectedRate.name}</p>
          </div>
          <p className="shrink-0 font-number text-lg font-bold text-smoke">
            {money(selectedRate.totalGross, currency)}
          </p>
        </Card>

        {ups.length === 0 ? (
          <Card className="border border-cowboy-umber/15 bg-paper p-8 text-center">
            <IconCheck className="mx-auto size-8 text-lake-forest" aria-hidden="true" />
            <p className="mt-2 font-heading text-lg uppercase text-smoke">
              {t("upgrade.bestAlready")}
            </p>
            <p className="mt-1 font-body text-sm text-smoke-fade">{t("upgrade.noneAvailable")}</p>
          </Card>
        ) : (
          <>
            <p className="inline-flex items-center gap-2 font-label text-xs font-bold uppercase tracking-wider text-copper">
              <IconSparkles className="size-4" aria-hidden="true" />
              {t("upgrade.countAvailable", { count: ups.length })}
            </p>

            <div className="space-y-4">
              {ups.map((room) => {
                const diff = (room.fromGross ?? 0) - baseTotal;
                const isSelected = selectedRoom.roomTypeId === room.roomTypeId;
                const benefits = upgradeBenefits(baseRoom, room);
                const roomImg = imgUrl(imageBaseUrl, room.imageIds[0], 600);
                return (
                  <Card
                    key={room.roomTypeId}
                    className={`flex flex-col overflow-hidden border bg-paper transition sm:flex-row ${
                      isSelected ? "border-lake-forest ring-2 ring-lake-forest" : "border-cowboy-umber/15"
                    }`}
                  >
                    <div className="relative h-52 w-full shrink-0 overflow-hidden bg-smoke/10 sm:h-auto sm:w-64">
                      {roomImg ? (
                        <SmartImage
                          src={roomImg}
                          alt={room.name}
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                      <Badge
                        variant="filled"
                        className="absolute left-3 top-3 bg-smoke/85 text-paper uppercase tracking-wider"
                      >
                        {spaceLabel(room.roomClass)}
                      </Badge>
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-heading text-xl uppercase text-smoke">{room.name}</h3>
                        <div className="shrink-0 text-right">
                          <p className="font-number text-xl font-bold text-copper">
                            +{money(diff, currency)}
                          </p>
                          <p className="font-body text-xs text-smoke-fade">{t("upgrade.perStay")}</p>
                        </div>
                      </div>
                      <ul className="mt-3 space-y-1.5">
                        {benefits.map((benefit) => (
                          <li
                            key={benefit}
                            className="flex items-center gap-2 font-body text-sm text-smoke/80"
                          >
                            <IconCheck className="size-4 shrink-0 text-lake-forest" aria-hidden="true" />
                            {benefit}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-body text-xs text-smoke-fade">
                        <span className="inline-flex items-center gap-1">
                          <IconUsers className="size-3.5 text-copper" aria-hidden="true" />
                          {t("upgrade.persons", { count: room.capacity })}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <IconBed className="size-3.5 text-copper" aria-hidden="true" />
                          {t("upgrade.beds", { count: room.normalBedCount })}
                          {room.extraBedCount > 0 ? ` +${room.extraBedCount}` : ""}
                        </span>
                        <span className="font-number">
                          {t("upgrade.soit")} {money(room.fromGross, room.rates[0]?.currency ?? currency)} ·{" "}
                          {t("upgrade.nights", { count: nightsCount })}
                        </span>
                      </div>
                      <div className="mt-auto pt-4">
                        {isSelected ? (
                          <Button
                            type="button"
                            variant="outline"
                            color="dark"
                            size="sm"
                            onClick={() => selectRoomRate(baseRoom, baseRate)}
                            leadingIcon={<IconCheck className="size-4" aria-hidden="true" />}
                            className="w-full"
                          >
                            {t("upgrade.selectedRemove")}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="filled"
                            color="primary"
                            size="sm"
                            onClick={() => room.rates[0] && selectRoomRate(room, room.rates[0])}
                            trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
                            className="w-full"
                          >
                            {t("upgrade.upgradeFor")} +{money(diff, currency)}
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}

        <div className="flex flex-col-reverse items-center justify-between gap-3 pt-4 sm:flex-row">
          <Button
            type="button"
            variant="transparent"
            color="dark"
            size="sm"
            onClick={() => goTo("extras")}
            className="underline underline-offset-4"
          >
            {upgraded ? t("upgrade.continueWith") : t("upgrade.noThanks")}
          </Button>
          <Button
            type="button"
            variant="filled"
            color="dark"
            size="sm"
            onClick={() => goTo("extras")}
            trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
            className="w-full sm:w-auto"
          >
            {t("upgrade.continueToExtras")}
          </Button>
        </div>
      </div>
    </section>
  );
}
