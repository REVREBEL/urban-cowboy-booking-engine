import * as React from "react";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconInfoCircle,
  IconX,
} from "@tabler/icons-react";

export type AlertVariant =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "destructive"
  | "primary"
  | "secondary";

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  neutral:
    "border-(--bk-border) bg-card text-card-foreground [&_[data-slot=alert-icon]]:text-(--bk-muted-foreground)",
  primary:
    "primary border-(--_ctrl-border) bg-[color-mix(in_oklch,var(--_ctrl-bg)_10%,var(--background))] text-foreground [&_[data-slot=alert-icon]]:text-(--_ctrl-bg)",
  secondary:
    "secondary border-(--_ctrl-border) bg-[color-mix(in_oklch,var(--_ctrl-bg)_35%,var(--background))] text-foreground [&_[data-slot=alert-icon]]:text-(--_ctrl-fg)",
  info:
    "control-color-oxidized-teal border-(--_ctrl-border) bg-[color-mix(in_oklch,var(--_ctrl-bg)_10%,var(--background))] text-foreground [&_[data-slot=alert-icon]]:text-(--_ctrl-bg)",
  success:
    "control-color-lake-forest border-(--_ctrl-border) bg-[color-mix(in_oklch,var(--_ctrl-bg)_10%,var(--background))] text-foreground [&_[data-slot=alert-icon]]:text-(--_ctrl-bg)",
  warning:
    "control-color-whiskey-sour border-(--_ctrl-border) bg-[color-mix(in_oklch,var(--_ctrl-bg)_24%,var(--background))] text-foreground [&_[data-slot=alert-icon]]:text-(--copper)",
  destructive:
    "border-destructive/45 bg-[color-mix(in_oklch,var(--destructive)_10%,var(--background))] text-foreground [&_[data-slot=alert-icon]]:text-destructive",
};

function getDefaultIcon(variant: AlertVariant): React.ReactNode {
  switch (variant) {
    case "success":
      return <IconCircleCheck data-slot="icon" aria-hidden="true" className="size-4.5" />;
    case "warning":
      return <IconAlertTriangle data-slot="icon" aria-hidden="true" className="size-4.5" />;
    case "destructive":
      return <IconAlertCircle data-slot="icon" aria-hidden="true" className="size-4.5" />;
    default:
      return <IconInfoCircle data-slot="icon" aria-hidden="true" className="size-4.5" />;
  }
}

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface AlertProps extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  variant?: AlertVariant;
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode | null;
  action?: React.ReactNode;
  dismissible?: boolean;
  onDismiss?: () => void;
}

export function Alert({
  variant = "neutral",
  title,
  description,
  icon,
  action,
  dismissible = false,
  onDismiss,
  role,
  className,
  children,
  ...props
}: AlertProps) {
  const resolvedRole =
    role ?? (variant === "destructive" || variant === "warning" ? "alert" : "status");
  const resolvedIcon = icon === undefined ? getDefaultIcon(variant) : icon;

  return (
    <div
      role={resolvedRole}
      data-slot="alert"
      data-variant={variant}
      className={joinClasses(
        "relative flex w-full items-start gap-3 rounded-card-sm border-(length:--bk-card-border-width) px-(--bk-card-plr-compact) py-(--bk-card-ptb-compact) shadow-2xs",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {resolvedIcon ? (
        <span data-slot="alert-icon" className="mt-0.5 inline-flex shrink-0">
          {resolvedIcon}
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title ? <AlertTitle>{title}</AlertTitle> : null}
        {description ? <AlertDescription>{description}</AlertDescription> : null}
        {children}
      </div>
      {action ? <AlertAction>{action}</AlertAction> : null}
      {dismissible ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-field p-1 text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
        >
          <IconX data-slot="icon" aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

export interface AlertTitleProps extends React.ComponentPropsWithoutRef<"h5"> {}

export function AlertTitle({ className, ...props }: AlertTitleProps) {
  return (
    <h5
      data-slot="alert-title"
      className={joinClasses(
        "font-label text-(length:--bk-input-font-size) font-semibold leading-snug tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

export interface AlertDescriptionProps extends React.ComponentPropsWithoutRef<"div"> {}

export function AlertDescription({ className, ...props }: AlertDescriptionProps) {
  return (
    <div
      data-slot="alert-description"
      className={joinClasses("font-body text-(length:--text-sm) leading-relaxed text-(--bk-muted-foreground)", className)}
      {...props}
    />
  );
}

export interface AlertActionProps extends React.ComponentPropsWithoutRef<"div"> {}

export function AlertAction({ className, ...props }: AlertActionProps) {
  return (
    <div
      data-slot="alert-action"
      className={joinClasses("ml-auto flex shrink-0 items-center gap-2", className)}
      {...props}
    />
  );
}

Alert.displayName = "Alert";
AlertTitle.displayName = "AlertTitle";
AlertDescription.displayName = "AlertDescription";
AlertAction.displayName = "AlertAction";
