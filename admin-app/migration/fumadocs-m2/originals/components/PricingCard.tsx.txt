import type { HTMLAttributes } from "react";

export interface PricingCardProps extends HTMLAttributes<HTMLElement> {
  name: string;
  features: readonly string[];
  ctaLabel: string;
  ctaHref: string;
}

/** Pricing tier card built from the verified mux.com/pricing component anatomy. */
export function PricingCard({
  name,
  features,
  ctaLabel,
  ctaHref,
  className = "",
  ...rest
}: PricingCardProps) {
  return (
    <article className={`ap-pricing-card ${className}`.trim()} {...rest}>
      <h3 className="ap-pricing-card__title">{name}</h3>
      <ul className="ap-pricing-features">
        {features.map((feature) => (
          <li className="ap-feature-row" key={feature}>
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <a className="ap-mux-button ap-mux-button--full" href={ctaHref}>
        {ctaLabel}
      </a>
    </article>
  );
}
