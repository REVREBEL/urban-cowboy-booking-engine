import * as React from "react";
import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import { IconChevronDown } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface CollapsibleProps extends Omit<BaseCollapsible.Root.Props, "title"> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  hiddenUntilFound?: boolean;
  keepMounted?: boolean;
  triggerClassName?: BaseCollapsible.Trigger.Props["className"];
  panelClassName?: BaseCollapsible.Panel.Props["className"];
}

export function Collapsible({
  title,
  description,
  hiddenUntilFound = false,
  keepMounted = false,
  triggerClassName,
  panelClassName,
  className,
  children,
  ...props
}: CollapsibleProps) {
  const rootBaseClasses = "flex w-full flex-col";

  const resolvedRootClassName: BaseCollapsible.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  const resolvedTriggerClassName: BaseCollapsible.Trigger.Props["className"] =
    typeof triggerClassName === "function"
      ? (state) =>
          joinClasses(
            "group/trigger flex w-full cursor-pointer items-center justify-between gap-3 rounded-card-sm py-2 text-left font-label text-(length:--bk-input-font-size) font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55",
            triggerClassName(state),
          )
      : joinClasses(
          "group/trigger flex w-full cursor-pointer items-center justify-between gap-3 rounded-card-sm py-2 text-left font-label text-(length:--bk-input-font-size) font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55",
          triggerClassName,
        );

  const resolvedPanelClassName: BaseCollapsible.Panel.Props["className"] =
    typeof panelClassName === "function"
      ? (state) =>
          joinClasses(
            "h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-out data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0",
            panelClassName(state),
          )
      : joinClasses(
          "h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-out data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0",
          panelClassName,
        );

  return (
    <BaseCollapsible.Root
      data-slot="collapsible"
      className={resolvedRootClassName}
      {...props}
    >
      {title !== undefined ? (
        <>
          <BaseCollapsible.Trigger
            data-slot="collapsible-trigger"
            className={resolvedTriggerClassName}
          >
            <span className="flex flex-col gap-0.5">
              <span>{title}</span>
              {description ? (
                <span className="font-body text-(length:--text-xs) font-normal text-(--bk-muted-foreground)">
                  {description}
                </span>
              ) : null}
            </span>
            <IconChevronDown
              data-slot="icon"
              aria-hidden="true"
              className="size-4 shrink-0 text-(--bk-muted-foreground) transition-transform duration-200 group-data-[panel-open]/trigger:rotate-180"
            />
          </BaseCollapsible.Trigger>
          <BaseCollapsible.Panel
            data-slot="collapsible-panel"
            hiddenUntilFound={hiddenUntilFound}
            keepMounted={keepMounted}
            className={resolvedPanelClassName}
          >
            <div className="pt-2 pb-1">{children}</div>
          </BaseCollapsible.Panel>
        </>
      ) : (
        children
      )}
    </BaseCollapsible.Root>
  );
}

export const CollapsibleRoot = BaseCollapsible.Root;
export const CollapsibleTrigger = BaseCollapsible.Trigger;
export const CollapsiblePanel = BaseCollapsible.Panel;

Collapsible.displayName = "Collapsible";
