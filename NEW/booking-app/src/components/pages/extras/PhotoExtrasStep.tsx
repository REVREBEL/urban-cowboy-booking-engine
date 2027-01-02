import { useMemo, useState } from "react";
import { money } from "@lib/formatting/format";
import { Button } from "@primitives";
import { IconArrowLeft, IconArrowRight } from "@tabler/icons-react";
import type { AddonSchedulePreference, MerchandisedAddOn } from "@/types/add-on-cms";
import { AddonCard } from "./AddonCard";
import { AddonCustomizerModal } from "./AddonCustomizerModal";

export interface PhotoExtrasStepProps {
  products: readonly MerchandisedAddOn[];
  selectedProductIds: readonly string[];
  selectedDisplayByProduct: Record<string, string>;
  lockedProductIds: ReadonlySet<string>;
  preferences: Record<string, AddonSchedulePreference>;
  imageBaseUrl: string;
  currency: string;
  total: number;
  roomName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestsCount: number;
  onToggle: (product: MerchandisedAddOn) => void;
  onSavePreference: (product: MerchandisedAddOn, preference: AddonSchedulePreference) => void;
  onNext: () => void;
  onBack: () => void;
}

export function PhotoExtrasStep({
  products,
  selectedProductIds,
  selectedDisplayByProduct,
  lockedProductIds,
  preferences,
  imageBaseUrl,
  currency,
  total,
  roomName,
  checkIn,
  checkOut,
  nights,
  guestsCount,
  onToggle,
  onSavePreference,
  onNext,
  onBack,
}: PhotoExtrasStepProps) {
  const [editing, setEditing] = useState<MerchandisedAddOn | null>(null);
  const criteria = { checkIn, checkOut, nights };

  const firstDisplayForProduct = useMemo(() => {
    const map = new Map<string, string>();
    for (const product of products) {
      if (!map.has(product.id)) map.set(product.id, product.displayId);
    }
    return map;
  }, [products]);

  const isSelected = (product: MerchandisedAddOn) =>
    selectedProductIds.includes(product.id) &&
    (selectedDisplayByProduct[product.id] ?? firstDisplayForProduct.get(product.id)) ===
      product.displayId;

  const displayedSelected = products.filter(isSelected).length;

  return (
    <section
      className="min-h-dvh bg-smoke pb-32 pt-24 text-paper"
      data-photo-extras-step
    >
      <div className="mx-auto max-w-400 px-5 sm:px-8">
        <p className="font-label text-xs uppercase tracking-widest text-alpine-linen">
          04 — Have it waiting
        </p>
        <h1 className="mt-2 max-w-[22ch] font-heading text-4xl leading-none sm:text-6xl">
          Little things, ready in {roomName.split(" ")[0]} when you are.
        </h1>
        <p className="mt-4 max-w-prose font-body text-sm text-paper/75 sm:text-base">
          Make your arrival your own. Everything optional can be added or skipped; customize gifts,
          scheduling, and special requests on each card.
        </p>
      </div>

      <div className="mx-auto mt-12 max-w-400 px-5 sm:px-8">
        <h2 className="border-b border-paper/15 pb-3 font-label text-xs uppercase leading-none tracking-widest text-paper/70">
          Available extras
        </h2>
        {products.length > 0 ? (
          <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => {
              const locked = lockedProductIds.has(product.id);
              return (
                <li key={product.displayId} className="flex min-w-0 justify-center">
                  <AddonCard
                    product={product}
                    imageBaseUrl={imageBaseUrl}
                    selected={isSelected(product)}
                    locked={locked}
                    nightsCount={nights}
                    guestsCount={guestsCount}
                    preference={preferences[product.displayId]}
                    onToggle={() => onToggle(product)}
                    onOpenCustomize={locked ? undefined : () => setEditing(product)}
                    className="max-w-none"
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-12 font-body text-sm text-paper/75">
            There are no additional extras available for this stay.
          </p>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-paper/15 bg-smoke/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-400 items-center justify-between gap-3 px-4 py-3 sm:px-8 sm:py-4">
          <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
            <Button
              type="button"
              variant="transparent"
              color="light"
              size="xs"
              onClick={onBack}
              leadingIcon={<IconArrowLeft className="size-4" aria-hidden="true" />}
              className="w-fit px-0 underline underline-offset-4"
            >
              Back to rate
            </Button>
            <p className="truncate font-number text-sm">
              {displayedSelected} {displayedSelected === 1 ? "extra" : "extras"} ·{" "}
              <strong>{money(total, currency)}</strong>
            </p>
          </div>
          <Button
            type="button"
            variant="filled"
            color="light"
            rounded
            size="sm"
            onClick={onNext}
            trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
            className="shrink-0 uppercase tracking-widest"
          >
            {displayedSelected > 0 ? "Review stay" : "Skip extras"}
          </Button>
        </div>
      </div>

      {editing ? (
        <AddonCustomizerModal
          isOpen
          addon={editing}
          imageBaseUrl={imageBaseUrl}
          searchCriteria={criteria}
          currentPreference={preferences[editing.displayId]}
          onSave={(value) => {
            onSavePreference(editing, value);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}
