import { money } from "@lib/formatting/format";
import { Badge, Button, Card } from "@primitives";
import { IconMinus, IconPlus } from "@tabler/icons-react";

export interface BasicRateCardProps {
  eyebrow: string;
  name: string;
  description?: string | null;
  policy: string;
  roomSummary: string;
  total: number | null | undefined;
  currency: string;
  variant?: "default" | "member" | "package";
  perks?: readonly string[];
  isSelected?: boolean;
  isDetailsOpen?: boolean;
  onDetails: () => void;
  onConfirm: () => void;
  detailsLabel?: string;
  confirmLabel?: string;
  disabled?: boolean;
}

export function BasicRateCard({
  eyebrow,
  name,
  description,
  policy,
  roomSummary,
  total,
  currency,
  variant = "default",
  perks,
  isSelected = false,
  isDetailsOpen = false,
  onDetails,
  onConfirm,
  detailsLabel = "View Details",
  confirmLabel,
  disabled = false,
}: BasicRateCardProps) {
  const ctaLabel = isSelected
    ? "Selected"
    : confirmLabel ?? (variant === "member" ? "Unlock this rate" : "Confirm rate");

  return (
    <Card
      data-rate-variant={variant}
      className={`flex min-h-96 w-full min-w-0 flex-col gap-5 rounded-card border-(length:--bk-card-border-width) bg-card p-6 text-card-foreground shadow-sm transition-shadow sm:p-7 ${
        isSelected || isDetailsOpen
          ? "border-accent ring-2 ring-accent/30"
          : "border-(--bk-border)/25"
      }`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-label text-xs uppercase tracking-widest text-card-foreground/65">
            {eyebrow}
          </p>
          <h3 className="mt-1 font-heading text-3xl leading-none tracking-wide wrap-break-word sm:text-4xl">
            {name}
          </h3>
        </div>
        {variant === "member" ? (
          <Badge variant="filled" color="primary" className="shrink-0 uppercase tracking-wider">
            Member Rate
          </Badge>
        ) : null}
      </header>

      {description ? (
        <p className="font-body text-base leading-relaxed text-card-foreground/80">
          {description}
        </p>
      ) : null}

      {variant === "package" && perks && perks.length > 0 ? (
        <div>
          <p className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
            Included Perks
          </p>
          <ul className="mt-2 space-y-1 font-body text-sm text-card-foreground/85">
            {perks.map((perk) => (
              <li key={perk}>· {perk}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex-1" />

      <p className="font-body text-sm font-bold text-lake-forest">{policy}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--bk-border)/20 pt-3">
        <span className="min-w-0 font-number text-sm text-card-foreground/75">
          {roomSummary}
        </span>
        <strong className="font-number text-2xl">
          {total == null ? "Rate unavailable" : money(total, currency, { decimals: 2 })}
        </strong>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="transparent"
          color="primary"
          size="sm"
          onClick={onDetails}
          aria-label={`${detailsLabel} for ${name}`}
          aria-expanded={isDetailsOpen}
          trailingIcon={
            isDetailsOpen ? (
              <IconMinus className="size-4" aria-hidden="true" />
            ) : (
              <IconPlus className="size-4" aria-hidden="true" />
            )
          }
          className="px-0 underline underline-offset-4"
        >
          {detailsLabel}
        </Button>

        <Button
          type="button"
          variant="filled"
          color="dark"
          size="sm"
          onClick={onConfirm}
          disabled={disabled || total == null}
        >
          {ctaLabel}
        </Button>
      </footer>
    </Card>
  );
}
