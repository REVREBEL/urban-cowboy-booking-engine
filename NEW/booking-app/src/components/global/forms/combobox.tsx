import * as React from "react";
import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { IconCheck, IconChevronDown, IconX } from "@tabler/icons-react";

export type ComboboxSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export interface ComboboxOption {
  value: string;
  label: string;
  disabled?: boolean;
}

const INPUT_GROUP_SIZE_CLASSES: Record<ComboboxSize, string> = {
  xs: "min-h-[calc(var(--_space-unit)*8)] rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-[calc(var(--_space-unit)*9)] rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default:
    "min-h-(--bk-control-height) rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-[calc(var(--_space-unit)*10.5)] rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-[calc(var(--_space-unit)*11.5)] rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-[calc(var(--_space-unit)*13)] rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const ComboboxRoot = BaseCombobox.Root;
export const ComboboxValue = BaseCombobox.Value;
export const ComboboxIcon = BaseCombobox.Icon;
export const ComboboxList = BaseCombobox.List;
export const ComboboxGroup = BaseCombobox.Group;
export const ComboboxCollection = BaseCombobox.Collection;
export const ComboboxStatus = BaseCombobox.Status;
export const ComboboxChips = BaseCombobox.Chips;

export interface ComboboxInputGroupProps extends BaseCombobox.InputGroup.Props {
  size?: ComboboxSize;
  rounded?: boolean;
  invalid?: boolean;
}

export function ComboboxInputGroup({
  size = "default",
  rounded = false,
  invalid = false,
  className,
  ...props
}: ComboboxInputGroupProps) {
  const baseClasses = joinClasses(
    "relative flex w-full items-center gap-1 border-(length:--bk-input-border-width) border-input bg-background px-(--bk-input-plr) py-1 shadow-2xs transition-[border-color,box-shadow] duration-150 has-[input:focus-visible]:border-ring has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ring has-[input:focus-visible]:outline-offset-2",
    invalid && "border-destructive",
    INPUT_GROUP_SIZE_CLASSES[size],
    rounded && "input-rounded",
  );

  const resolvedClassName: BaseCombobox.InputGroup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.InputGroup
      data-slot="combobox-input-group"
      data-size={size}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ComboboxInputProps extends BaseCombobox.Input.Props {}

export function ComboboxInput({ className, ...props }: ComboboxInputProps) {
  const baseClasses =
    "min-w-0 flex-1 bg-transparent font-body text-foreground outline-none placeholder:text-(--bk-muted-foreground) disabled:cursor-not-allowed disabled:opacity-55";

  const resolvedClassName: BaseCombobox.Input.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseCombobox.Input data-slot="combobox-input" className={resolvedClassName} {...props} />;
}

export interface ComboboxTriggerProps extends BaseCombobox.Trigger.Props {}

export function ComboboxTrigger({ className, children, ...props }: ComboboxTriggerProps) {
  const baseClasses =
    "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50";

  const resolvedClassName: BaseCombobox.Trigger.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.Trigger
      data-slot="combobox-trigger"
      aria-label="Toggle options"
      className={resolvedClassName}
      {...props}
    >
      {children ?? <IconChevronDown data-slot="icon" aria-hidden="true" className="size-4" />}
    </BaseCombobox.Trigger>
  );
}

export interface ComboboxClearProps extends BaseCombobox.Clear.Props {}

export function ComboboxClear({ className, children, ...props }: ComboboxClearProps) {
  const baseClasses =
    "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground";

  const resolvedClassName: BaseCombobox.Clear.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.Clear
      data-slot="combobox-clear"
      aria-label="Clear selection"
      className={resolvedClassName}
      {...props}
    >
      {children ?? <IconX data-slot="icon" aria-hidden="true" className="size-3.5" />}
    </BaseCombobox.Clear>
  );
}

export interface ComboboxContentProps extends BaseCombobox.Popup.Props {
  sideOffset?: number;
}

export function ComboboxContent({
  sideOffset = 4,
  className,
  children,
  ...props
}: ComboboxContentProps) {
  const baseClasses =
    "z-50 min-w-(--anchor-width) origin-(--transform-origin) overflow-hidden rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-1 text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseCombobox.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.Portal>
      <BaseCombobox.Positioner sideOffset={sideOffset} className="z-50">
        <BaseCombobox.Popup data-slot="combobox-popup" className={resolvedClassName} {...props}>
          {children}
        </BaseCombobox.Popup>
      </BaseCombobox.Positioner>
    </BaseCombobox.Portal>
  );
}

export interface ComboboxEmptyProps extends BaseCombobox.Empty.Props {}

export function ComboboxEmpty({ className, children, ...props }: ComboboxEmptyProps) {
  const baseClasses =
    "py-6 text-center font-body text-(length:--text-xs) text-(--bk-muted-foreground)";

  const resolvedClassName: BaseCombobox.Empty.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.Empty data-slot="combobox-empty" className={resolvedClassName} {...props}>
      {children ?? "No matching options."}
    </BaseCombobox.Empty>
  );
}

export interface ComboboxItemProps extends BaseCombobox.Item.Props {}

export function ComboboxItem({ className, children, ...props }: ComboboxItemProps) {
  const baseClasses =
    "relative flex cursor-pointer items-center gap-2 rounded-field py-1.5 pr-3 pl-8 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[highlighted]:bg-muted data-[highlighted]:text-foreground data-[selected]:font-medium data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

  const resolvedClassName: BaseCombobox.Item.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.Item data-slot="combobox-item" className={resolvedClassName} {...props}>
      <BaseCombobox.ItemIndicator
        data-slot="combobox-item-indicator"
        className="absolute left-2 inline-flex size-4 items-center justify-center text-primary data-[unchecked]:hidden"
      >
        <IconCheck data-slot="icon" aria-hidden="true" className="size-3.5" stroke={2.5} />
      </BaseCombobox.ItemIndicator>
      {children}
    </BaseCombobox.Item>
  );
}

export interface ComboboxGroupLabelProps extends BaseCombobox.GroupLabel.Props {}

export function ComboboxGroupLabel({ className, ...props }: ComboboxGroupLabelProps) {
  const baseClasses =
    "px-2 py-1.5 font-eyebrow text-(length:--text-xs) font-semibold uppercase tracking-wider text-(--bk-muted-foreground)";

  const resolvedClassName: BaseCombobox.GroupLabel.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.GroupLabel
      data-slot="combobox-group-label"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ComboboxSeparatorProps extends BaseCombobox.Separator.Props {}

export function ComboboxSeparator({ className, ...props }: ComboboxSeparatorProps) {
  const baseClasses = "my-1 h-px bg-(--bk-border)";
  const resolvedClassName: BaseCombobox.Separator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.Separator
      data-slot="combobox-separator"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface ComboboxChipProps extends BaseCombobox.Chip.Props {}

export function ComboboxChip({ className, ...props }: ComboboxChipProps) {
  const baseClasses =
    "inline-flex items-center gap-1 rounded-pill-xs bg-muted px-2 py-0.5 font-label text-(length:--text-xs) font-medium text-foreground";

  const resolvedClassName: BaseCombobox.Chip.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseCombobox.Chip data-slot="combobox-chip" className={resolvedClassName} {...props} />;
}

export interface ComboboxChipRemoveProps extends BaseCombobox.ChipRemove.Props {}

export function ComboboxChipRemove({ className, children, ...props }: ComboboxChipRemoveProps) {
  const baseClasses =
    "inline-flex cursor-pointer items-center justify-center rounded-full p-0.5 text-(--bk-muted-foreground) hover:text-foreground";

  const resolvedClassName: BaseCombobox.ChipRemove.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseCombobox.ChipRemove
      data-slot="combobox-chip-remove"
      aria-label="Remove item"
      className={resolvedClassName}
      {...props}
    >
      {children ?? <IconX data-slot="icon" aria-hidden="true" className="size-3" />}
    </BaseCombobox.ChipRemove>
  );
}

export interface ComboboxProps<
  Value = ComboboxOption,
  Multiple extends boolean | undefined = false,
  Item = Value,
> extends BaseCombobox.Root.Props<Value, Multiple, Item> {
  options?: ComboboxOption[];
  placeholder?: string;
  emptyText?: React.ReactNode;
  size?: ComboboxSize;
  rounded?: boolean;
  clearable?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  containerClassName?: string;
}

export function Combobox<
  Value = ComboboxOption,
  Multiple extends boolean | undefined = false,
  Item = Value,
>({
  options,
  placeholder = "Search...",
  emptyText = "No results found.",
  size = "default",
  rounded = false,
  clearable = true,
  label,
  description,
  error,
  required = false,
  items,
  containerClassName,
  children,
  ...props
}: ComboboxProps<Value, Multiple, Item>) {
  const inputId = React.useId();
  const descriptionId = description ? `${inputId}-description` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const isInvalid = Boolean(error);
  const describedBy = joinClasses(descriptionId, errorId) || undefined;

  const resolvedItems = items ?? (options as unknown as Item[]);

  const root = (
    <BaseCombobox.Root items={resolvedItems} {...props}>
      {children ?? (
        <>
          <ComboboxInputGroup size={size} rounded={rounded} invalid={isInvalid}>
            <ComboboxInput
              id={inputId}
              placeholder={placeholder}
              aria-invalid={isInvalid || undefined}
              aria-describedby={describedBy}
            />
            <div className="flex shrink-0 items-center gap-0.5">
              {clearable ? <ComboboxClear /> : null}
              <ComboboxTrigger />
            </div>
          </ComboboxInputGroup>
          <ComboboxContent>
            <ComboboxEmpty>{emptyText}</ComboboxEmpty>
            <ComboboxList className="max-h-64 overflow-y-auto">
              {(item: ComboboxOption) => (
                <ComboboxItem key={item.value} value={item} disabled={item.disabled}>
                  {item.label}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </>
      )}
    </BaseCombobox.Root>
  );

  if (!label && !description && !error && !containerClassName) {
    return root;
  }

  return (
    <div
      data-slot="combobox-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {label ? (
        <label
          htmlFor={inputId}
          data-slot="label"
          className="font-label text-sm font-medium text-foreground"
        >
          {label}
          {required ? (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {root}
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

Combobox.displayName = "Combobox";
ComboboxInputGroup.displayName = "ComboboxInputGroup";
ComboboxInput.displayName = "ComboboxInput";
ComboboxTrigger.displayName = "ComboboxTrigger";
ComboboxClear.displayName = "ComboboxClear";
ComboboxContent.displayName = "ComboboxContent";
ComboboxEmpty.displayName = "ComboboxEmpty";
ComboboxItem.displayName = "ComboboxItem";
ComboboxGroupLabel.displayName = "ComboboxGroupLabel";
ComboboxSeparator.displayName = "ComboboxSeparator";
ComboboxChip.displayName = "ComboboxChip";
ComboboxChipRemove.displayName = "ComboboxChipRemove";
