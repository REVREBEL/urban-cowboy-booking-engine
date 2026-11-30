import React from "react";

export type FeatureCardProps = React.HTMLAttributes<HTMLElement> & {
  title: string;
  icon?: React.ReactNode;
};

/** Feature block from the mux.com/ai-sdk card anatomy: icon, heading, body. */
export const FeatureCard = React.forwardRef<HTMLElement, FeatureCardProps>(
  ({ title, icon, className = "", children, ...props }, ref) => (
    <article ref={ref} className={`ap-feature-card ${className}`.trim()} {...props}>
      {icon ? <div className="ap-feature-card__icon">{icon}</div> : null}
      <h3 className="ap-feature-card__title">{title}</h3>
      <div className="ap-feature-card__body">{children}</div>
    </article>
  )
);
FeatureCard.displayName = "FeatureCard";

export type FeatureCardGridProps = React.HTMLAttributes<HTMLDivElement> & {
  columns?: 1 | 2 | 3;
};

/** Flush row of feature cards on the verified gridded canvas. */
export const FeatureCardGrid = React.forwardRef<HTMLDivElement, FeatureCardGridProps>(
  ({ columns = 3, className = "", children, ...props }, ref) => (
    <div
      ref={ref}
      className={`ap-feature-card-grid ap-feature-card-grid--${columns} ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  )
);
FeatureCardGrid.displayName = "FeatureCardGrid";
