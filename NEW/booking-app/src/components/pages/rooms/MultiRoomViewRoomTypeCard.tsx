import { SmartImage } from "@components/global/ui";
import { Button, Card } from "@primitives";

export interface MultiRoomViewRoomTypeCardProps {
  id?: string;
  className?: string;
  buildingName: string;
  roomTypeName: string;
  numberOfBeds: string;
  price: string;
  priceCaption?: string;
  imageUrl?: string | null;
  fit?: "content" | "row";
  onSelect?: () => void;
  onOpenDetails?: () => void;
}

export function MultiRoomViewRoomTypeCard({
  className = "",
  buildingName,
  roomTypeName,
  numberOfBeds,
  price,
  priceCaption,
  imageUrl,
  fit = "content",
  onSelect,
  onOpenDetails,
}: MultiRoomViewRoomTypeCardProps) {
  return (
    <Card
      className={[
        "flex w-full flex-col overflow-hidden border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-3 text-card-foreground",
        fit === "row" ? "h-full" : "max-w-sm",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="relative aspect-[3/2] w-full overflow-hidden rounded-card bg-smoke/10">
        {imageUrl ? (
          <SmartImage
            src={imageUrl}
            alt={roomTypeName}
            sizes="(max-width: 768px) 100vw, 25vw"
            className="size-full object-cover"
          />
        ) : (
          <div className="grid size-full place-items-center font-label text-xs uppercase tracking-wider text-card-foreground/65">
            Imagery unavailable
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-heading text-base uppercase leading-tight text-card-foreground">
            {roomTypeName}
          </h3>
          <div className="shrink-0 text-right">
            <p className="font-number text-sm font-semibold text-card-foreground">{price}</p>
            {priceCaption ? (
              <p className="font-label text-xs uppercase text-card-foreground/65">
                {priceCaption}
              </p>
            ) : null}
          </div>
        </div>

        <p className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
          {buildingName} · {numberOfBeds}
        </p>

        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          {onSelect ? (
            <Button type="button" variant="filled" color="primary" size="xs" onClick={onSelect} className="grow">
              Select Room
            </Button>
          ) : null}
          {onOpenDetails ? (
            <Button type="button" variant="outline" color="dark" size="xs" onClick={onOpenDetails} className="grow">
              Details
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
