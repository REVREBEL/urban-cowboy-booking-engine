import { useState } from "react";
import { Badge, Button, Card } from "@primitives";
import { IconCheck, IconShare } from "@tabler/icons-react";
import type { TopMatchCopy } from "@lib/rooms/topMatch";

export interface MatchBenefitsCardProps {
  copy: TopMatchCopy;
  className?: string;
}

export function MatchBenefitsCard({ copy, className = "" }: MatchBenefitsCardProps) {
  const [saved, setSaved] = useState(false);

  const handleShare = async () => {
    const shareData = { title: copy.room_type, text: copy.top_match_reason, url: window.location.href };
    if (typeof navigator !== "undefined" && navigator.share) {
      await navigator.share(shareData).catch(() => undefined);
      return;
    }
    await navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
  };

  return (
    <Card className={`flex h-full flex-col gap-5 border-2 border-accent bg-card p-6 text-card-foreground ${className}`}>
      <div className="space-y-2">
        <Badge variant="filled">{copy.match_badge}</Badge>
        <h2 className="font-heading text-2xl uppercase leading-tight">{copy.room_type}</h2>
        <p className="font-body text-sm text-card-foreground/80">
          Tailored for {copy.party_summary} focused on {copy.interest_summary}, chosen for {copy.top_match_reason}.
        </p>
      </div>

      <div className="space-y-3 border-t border-(--bk-border)/20 pt-4 font-body text-sm text-card-foreground/85">
        <p>{copy.benefit_1}</p>
        {copy.benefit_2 ? <p>{copy.benefit_2}</p> : null}
        <p>{copy.benefit_3}</p>
      </div>

      <div className="mt-auto flex flex-wrap justify-end gap-2 pt-3">
        <Button type="button" variant="outline" color="dark" size="xs" onClick={() => void handleShare()} className="gap-1.5">
          <IconShare className="size-3.5" aria-hidden="true" />
          Share
        </Button>
        <Button
          type="button"
          variant={saved ? "filled" : "outline"}
          color="primary"
          size="xs"
          aria-pressed={saved}
          onClick={() => setSaved((cur) => !cur)}
          className="gap-1.5"
        >
          {saved ? <IconCheck className="size-3.5" aria-hidden="true" /> : null}
          {saved ? "Saved" : "Save"}
        </Button>
      </div>
    </Card>
  );
}
