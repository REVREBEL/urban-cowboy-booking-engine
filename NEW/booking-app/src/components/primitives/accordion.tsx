import * as React from "react";
import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { IconChevronDown } from "@tabler/icons-react";

export type AccordionVariant = "default" | "bordered" | "separated";

export type AccordionSize = "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<AccordionVariant, string> = {
  default: "divide-y divide-(--bk-border)",
  bordered:
    "divide-y divide-(--bk-border) overflow-hidden rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-card text-card-foreground shadow-2xs",
  separated: "flex flex-col gap-(--bk-form-label-gap)",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface AccordionProps extends BaseAccordion.Root.Props {
  variant?: AccordionVariant;
  size?: AccordionSize;
}

export function Accordion({
  variant = "default",
  size = "md",
  className,
  ...props
}: AccordionProps) {
  const baseClasses = joinClasses("group/accordion w-full", VARIANT_CLASSES[variant]);

  const resolvedClassName: BaseAccordion.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAccordion.Root
      data-slot="accordion"
      data-variant={variant}
      data-size={size}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AccordionItemProps extends BaseAccordion.Item.Props {}

export function AccordionItem({ className, ...props }: AccordionItemProps) {
  const baseClasses =
    "group-data-[variant=separated]/accordion:rounded-card-sm group-data-[variant=separated]/accordion:border-(length:--bk-card-border-width) group-data-[variant=separated]/accordion:border-(--bk-border) group-data-[variant=separated]/accordion:bg-card group-data-[variant=separated]/accordion:px-(--bk-card-plr-compact) group-data-[variant=bordered]/accordion:px-(--bk-card-plr-compact)";

  const resolvedClassName: BaseAccordion.Item.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAccordion.Item data-slot="accordion-item" className={resolvedClassName} {...props} />
  );
}

export interface AccordionHeaderProps extends BaseAccordion.Header.Props {}

export function AccordionHeader({ className, ...props }: AccordionHeaderProps) {
  const baseClasses = "flex";
  const resolvedClassName: BaseAccordion.Header.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAccordion.Header data-slot="accordion-header" className={resolvedClassName} {...props} />
  );
}

export interface AccordionTriggerProps extends BaseAccordion.Trigger.Props {}

export function AccordionTrigger({
  className,
  children,
  ...props
}: AccordionTriggerProps) {
  const baseClasses =
    "group/trigger flex flex-1 cursor-pointer items-center justify-between gap-3 py-3 text-left font-label font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55 group-data-[size=sm]/accordion:py-2.5 group-data-[size=sm]/accordion:text-(length:--bk-input-font-size-sm) group-data-[size=md]/accordion:text-(length:--bk-input-font-size) group-data-[size=lg]/accordion:py-4 group-data-[size=lg]/accordion:text-(length:--bk-input-font-size-lg)";

  const resolvedClassName: BaseAccordion.Trigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAccordion.Trigger
      data-slot="accordion-trigger"
      className={resolvedClassName}
      {...props}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <IconChevronDown
        data-slot="icon"
        aria-hidden="true"
        className="size-4 shrink-0 text-(--bk-muted-foreground) transition-transform duration-200 group-data-[panel-open]/trigger:rotate-180"
      />
    </BaseAccordion.Trigger>
  );
}

export interface AccordionPanelProps extends BaseAccordion.Panel.Props {}

export function AccordionPanel({ className, children, ...props }: AccordionPanelProps) {
  const baseClasses =
    "h-(--accordion-panel-height) overflow-hidden font-body text-(--bk-muted-foreground) transition-[height,opacity] duration-200 ease-out data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0 group-data-[size=sm]/accordion:text-(length:--text-xs) group-data-[size=md]/accordion:text-(length:--text-sm) group-data-[size=lg]/accordion:text-(length:--text-base)";

  const resolvedClassName: BaseAccordion.Panel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAccordion.Panel data-slot="accordion-panel" className={resolvedClassName} {...props}>
      <div className="pb-3.5 leading-relaxed">{children}</div>
    </BaseAccordion.Panel>
  );
}

Accordion.displayName = "Accordion";
AccordionItem.displayName = "AccordionItem";
AccordionHeader.displayName = "AccordionHeader";
AccordionTrigger.displayName = "AccordionTrigger";
AccordionPanel.displayName = "AccordionPanel";
