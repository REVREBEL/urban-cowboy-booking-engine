import * as React from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
import { IconCheck, IconChevronDown, IconChevronUp, IconSelector } from "@tabler/icons-react";

export type SelectSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

const TRIGGER_SIZE_CLASSES: Record<SelectSize, string> = {
  xs: "min-h-[calc(var(--_space-unit)*8)] rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-[calc(var(--_space-unit)*9)] rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default:
    "min-h-(--bk-control-height) rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-[calc(var(--_space-unit)*10.5)] rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-[calc(var(--_space-unit)*11.5)] rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-[calc(var(--_space-unit)*13)] rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

const BASE_TRIGGER_CLASSES =
  "flex w-full cursor-pointer items-center justify-between gap-2 border-(length:--bk-input-border-width) border-input bg-background px-(--bk-input-plr) py-(--bk-input-ptb) text-left font-body leading-normal text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:outline-destructive";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const SelectRoot = BaseSelect.Root;
export const SelectGroup = BaseSelect.Group;
export const SelectPortal = BaseSelect.Portal;
export const SelectPositioner = BaseSelect.Positioner;
export const SelectList = BaseSelect.List;
export const SelectIcon = BaseSelect.Icon;
export const SelectItemText = BaseSelect.ItemText;
export const SelectItemIndicator = BaseSelect.ItemIndicator;

export interface SelectTriggerProps extends BaseSelect.Trigger.Props {
  size?: SelectSize;
  rounded?: boolean;
}

export function SelectTrigger({
  size = "default",
  rounded = false,
  className,
  children,
  ...props
}: SelectTriggerProps) {
  const baseClasses = joinClasses(
    BASE_TRIGGER_CLASSES,
    TRIGGER_SIZE_CLASSES[size],
    rounded && "input-rounded",
  );

  const resolvedClassName: BaseSelect.Trigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseSelect.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={resolvedClassName}
      {...props}
    >
      {children}
      <BaseSelect.Icon className="inline-flex shrink-0 text-(--bk-muted-foreground)">
        <IconSelector data-slot="icon" aria-hidden="true" className="size-4" />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

export interface SelectValueProps extends BaseSelect.Value.Props {}

export function SelectValue({ className, ...props }: SelectValueProps) {
  const baseClasses = "truncate data-[placeholder]:text-(--bk-muted-foreground)";
  const resolvedClassName: BaseSelect.Value.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseSelect.Value data-slot="select-value" className={resolvedClassName} {...props} />;
}

export interface SelectPopupProps extends BaseSelect.Popup.Props {}

export function SelectPopup({ className, ...props }: SelectPopupProps) {
  const baseClasses =
    "z-50 min-w-(--anchor-width) origin-(--transform-origin) overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-1 text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseSelect.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseSelect.Popup data-slot="select-popup" className={resolvedClassName} {...props} />;
}

export interface SelectContentProps extends BaseSelect.Popup.Props {
  sideOffset?: number;
  alignItemWithTrigger?: boolean;
}

export function SelectContent({
  sideOffset = 4,
  alignItemWithTrigger = true,
  className,
  children,
  ...props
}: SelectContentProps) {
  return (
    <BaseSelect.Portal>
      <BaseSelect.Positioner
        sideOffset={sideOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        className="z-50"
      >
        <SelectPopup className={className} {...props}>
          <BaseSelect.ScrollUpArrow className="flex h-6 cursor-default items-center justify-center bg-popover text-(--bk-muted-foreground)">
            <IconChevronUp data-slot="icon" aria-hidden="true" className="size-3.5" />
          </BaseSelect.ScrollUpArrow>
          <BaseSelect.List className="max-h-72 overflow-y-auto">{children}</BaseSelect.List>
          <BaseSelect.ScrollDownArrow className="flex h-6 cursor-default items-center justify-center bg-popover text-(--bk-muted-foreground)">
            <IconChevronDown data-slot="icon" aria-hidden="true" className="size-3.5" />
          </BaseSelect.ScrollDownArrow>
        </SelectPopup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

export interface SelectItemProps extends BaseSelect.Item.Props {}

export function SelectItem({ className, children, ...props }: SelectItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-3 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[selected]:font-medium data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseSelect.Item.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseSelect.Item data-slot="select-item" className={resolvedClassName} {...props}>
      <BaseSelect.ItemIndicator
        data-slot="select-item-indicator"
        className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden"
      >
        <IconCheck data-slot="icon" aria-hidden="true" className="size-3.5" stroke={2.5} />
      </BaseSelect.ItemIndicator>
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
    </BaseSelect.Item>
  );
}

export interface SelectGroupLabelProps extends BaseSelect.GroupLabel.Props {}

export function SelectGroupLabel({ className, ...props }: SelectGroupLabelProps) {
  const baseClasses =
    "px-2 py-1.5 font-eyebrow text-(length:--text-xs) font-semibold uppercase tracking-wider text-(--bk-muted-foreground)";

  const resolvedClassName: BaseSelect.GroupLabel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseSelect.GroupLabel data-slot="select-group-label" className={resolvedClassName} {...props} />
  );
}

export interface SelectSeparatorProps extends BaseSelect.Separator.Props {}

export function SelectSeparator({ className, ...props }: SelectSeparatorProps) {
  const baseClasses = "my-1 h-px bg-(--bk-border)";
  const resolvedClassName: BaseSelect.Separator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseSelect.Separator data-slot="select-separator" className={resolvedClassName} {...props} />;
}

export interface SelectLabelProps extends BaseSelect.Label.Props {}

export function SelectLabel({ className, ...props }: SelectLabelProps) {
  const baseClasses = "font-label text-sm font-medium text-foreground";
  const resolvedClassName: BaseSelect.Label.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseSelect.Label data-slot="label" className={resolvedClassName} {...props} />;
}

export interface SelectProps<Value = string, Multiple extends boolean | undefined = false>
  extends BaseSelect.Root.Props<Value, Multiple> {
  options?: SelectOption[];
  placeholder?: string;
  size?: SelectSize;
  rounded?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  triggerClassName?: BaseSelect.Trigger.Props["className"];
  containerClassName?: string;
}

export function Select<Value = string, Multiple extends boolean | undefined = false>({
  id,
  options,
  placeholder = "Select an option...",
  size = "default",
  rounded = false,
  label,
  description,
  error,
  items,
  triggerClassName,
  containerClassName,
  children,
  ...props
}: SelectProps<Value, Multiple>) {
  const generatedId = React.useId();
  const selectId = id ?? generatedId;
  const descriptionId = description ? `${selectId}-description` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const isInvalid = Boolean(error);
  const describedBy = joinClasses(descriptionId, errorId) || undefined;

  const resolvedItems = items ?? (options ? options : undefined);

  const rootContent = (
    <BaseSelect.Root id={selectId} items={resolvedItems} {...props}>
      {children ?? (
        <>
          {label ? (
            <SelectLabel className="inline-flex items-center">
              {label}
              {props.required ? (
                <span aria-hidden="true" className="ml-1 text-destructive">
                  *
                </span>
              ) : null}
            </SelectLabel>
          ) : null}
          <SelectTrigger
            size={size}
            rounded={rounded}
            aria-invalid={isInvalid || undefined}
            aria-describedby={describedBy}
            className={triggerClassName}
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options?.map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </>
      )}
    </BaseSelect.Root>
  );

  if (!label && !description && !error && !containerClassName) {
    return rootContent;
  }

  return (
    <div
      data-slot="select-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {rootContent}
      {description ? (
        <p id={descriptionId} data-slot="description" className="font-body text-xs text-(--bk-muted-foreground)">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" data-slot="error" className="font-body text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

Select.displayName = "Select";
SelectTrigger.displayName = "SelectTrigger";
SelectValue.displayName = "SelectValue";
SelectPopup.displayName = "SelectPopup";
SelectContent.displayName = "SelectContent";
SelectItem.displayName = "SelectItem";
SelectGroupLabel.displayName = "SelectGroupLabel";
SelectSeparator.displayName = "SelectSeparator";
SelectLabel.displayName = "SelectLabel";
