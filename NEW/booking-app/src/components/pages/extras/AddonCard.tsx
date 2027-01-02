import { SmartImage } from "@components/global/ui";
import { imgUrl, money } from "@lib/formatting/format";
import { addOnPreferenceSummary } from "@lib/extras/addonSmartLogic";
import { chargingLabel, productLineTotal } from "@lib/extras/extrasFiltering";
import { Badge, Button, Card } from "@primitives";
import { IconCheck, IconClock, IconEdit, IconMinus, IconPlus } from "@tabler/icons-react";
import type { AddonSchedulePreference, MerchandisedAddOn } from "@/types/add-on-cms";

export interface AddonCardProps {
  product: MerchandisedAddOn;
  imageBaseUrl: string;
  selected: boolean;
  locked?: boolean;
  nightsCount: number;
  guestsCount: number;
  preference?: AddonSchedulePreference;
  onToggle: () => void;
  onOpenCustomize?: () => void;
  className?: string;
}

export function AddonCard({
  product,
  imageBaseUrl,
  selected,
  locked = false,
  nightsCount,
  guestsCount,
  preference,
  onToggle,
  onOpenCustomize,
  className = "",
}: AddonCardProps) {
  const lineTotal = productLineTotal(product, nightsCount, guestsCount);
  const mode = chargingLabel(product.chargingMode);
  const preferenceSummary = addOnPreferenceSummary(preference);
  const resolvedImage = product.imageUrl ?? imgUrl(imageBaseUrl, product.imageId, 900);

  const handleAdd = () => {
    if (!selected && !locked) onToggle();
    onOpenCustomize?.();
  };

  return (
    <Card
      className={`group flex min-h-104 w-full max-w-md flex-col rounded-card border-(length:--bk-card-border-width) bg-alpine-linen p-4 text-smoke transition-all duration-300 sm:p-5 ${
        selected || locked
          ? "border-cowboy-umber ring-2 ring-cowboy-umber"
          : "border-cowboy-umber/15 hover:-translate-y-0.5 hover:shadow-lg"
      } ${className}`}
    >
      <div className="flex flex-1 flex-col gap-3">
        <div className="relative h-56 overflow-hidden rounded-2xl bg-smoke/15">
          {resolvedImage ? (
            <SmartImage
              src={resolvedImage}
              alt={product.name}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="grid h-full w-full place-items-center bg-linear-to-br from-cowboy-umber/20 via-alpine-linen to-copper/20 font-heading text-xs uppercase tracking-widest text-cowboy-umber/65">
              Urban Cowboy
            </div>
          )}
          <Badge
            variant="filled"
            className="absolute right-4 top-4 rounded-sm bg-paper px-3 py-1.5 font-number text-lg font-bold tracking-tight text-smoke shadow-sm"
          >
            {money(product.price, product.currency)}
          </Badge>
        </div>

        <div className="px-1">
          <h3
            className="truncate font-label text-2xl font-normal uppercase leading-tight text-smoke"
            title={product.name}
          >
            {product.name}
          </h3>
          {product.description ? (
            <p className="mt-2 line-clamp-3 font-body text-sm leading-relaxed text-alpine-linen-900">
              {product.description}
            </p>
          ) : null}
          {mode || lineTotal !== product.price ? (
            <p className="mt-2 font-number text-xs text-smoke-fade">
              {mode}
              {mode && lineTotal !== product.price ? " · " : ""}
              {lineTotal !== product.price
                ? `${money(lineTotal, product.currency)} stay total`
                : ""}
            </p>
          ) : null}
          {preference?.requestedUnits && preference.requestedUnits > 1 ? (
            <p className="mt-1 font-body text-xs text-smoke-fade">
              {preference.requestedUnits} units requested · extra units billed by the front desk
            </p>
          ) : null}
        </div>
      </div>

      <div
        className={`mt-4 flex min-h-12 items-center gap-3 ${
          selected && !locked && onOpenCustomize ? "justify-between" : "justify-end"
        }`}
      >
        {selected && !locked && onOpenCustomize ? (
          <Button
            type="button"
            variant="transparent"
            color="dark"
            size="xs"
            onClick={onOpenCustomize}
            aria-label={`Customize ${product.name}. Current preference: ${preferenceSummary}`}
            leadingIcon={<IconClock className="size-4 text-copper" aria-hidden="true" />}
            className="h-auto min-w-0 px-0 text-left"
          >
            <span className="flex min-w-0 flex-col items-start leading-tight">
              <span className="max-w-44 truncate font-bold text-cowboy-umber">
                {preferenceSummary}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-copper underline">
                Customize <IconEdit className="size-3" aria-hidden="true" />
              </span>
            </span>
          </Button>
        ) : null}

        {!selected && !locked ? (
          <Button
            type="button"
            variant="filled"
            color="dark"
            rounded
            size="sm"
            onClick={handleAdd}
            leadingIcon={<IconPlus className="size-4" aria-hidden="true" />}
            aria-label={`Add ${product.name} to stay`}
            className="min-h-11 px-5"
          >
            Add to stay
          </Button>
        ) : locked ? (
          <Badge
            variant="filled"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-lake-forest px-5 font-label text-xs uppercase tracking-wider text-paper"
          >
            <IconCheck className="size-4 text-nude-ember" aria-hidden="true" />
            Included
          </Badge>
        ) : (
          <Button
            type="button"
            variant="filled"
            color="dark"
            rounded
            size="sm"
            onClick={onToggle}
            leadingIcon={<IconMinus className="size-4" aria-hidden="true" />}
            aria-label={`Remove ${product.name} from stay`}
            className="min-h-11 bg-lake-forest px-5 text-paper hover:bg-lake-forest/90"
          >
            Added
          </Button>
        )}
      </div>
    </Card>
  );
}
