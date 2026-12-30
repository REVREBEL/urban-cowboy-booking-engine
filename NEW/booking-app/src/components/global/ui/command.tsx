import * as React from "react";
import { Command as Cmdk } from "cmdk";
import { IconSearch } from "@tabler/icons-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@components/primitives";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface CommandProps extends React.ComponentPropsWithoutRef<typeof Cmdk> {}

export function Command({ className, ...props }: CommandProps) {
  return (
    <Cmdk
      data-slot="command"
      className={joinClasses(
        "flex h-full w-full flex-col overflow-hidden rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-popover text-popover-foreground shadow-float",
        className,
      )}
      {...props}
    />
  );
}

export interface CommandDialogProps extends React.ComponentPropsWithoutRef<typeof Dialog> {
  title?: string;
  description?: string;
  commandProps?: CommandProps;
}

export function CommandDialog({
  title = "Command Palette",
  description = "Search for a command or jump to a section.",
  commandProps,
  children,
  ...props
}: CommandDialogProps) {
  const renderContent = (content: React.ReactNode) => (
      <DialogContent size="md" showCloseButton={false} className="overflow-hidden p-0 gap-0">
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Command
          {...commandProps}
          className={joinClasses(
            "border-0 shadow-none [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5",
            commandProps?.className,
          )}
        >
          {content}
        </Command>
      </DialogContent>
  );
  return (
    <Dialog {...props}>
      {typeof children === "function" ? (payload) => renderContent(children(payload)) : renderContent(children)}
    </Dialog>
  );
}

export interface CommandInputProps extends React.ComponentPropsWithoutRef<typeof Cmdk.Input> {}

export function CommandInput({ className, ...props }: CommandInputProps) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex h-11 items-center gap-2.5 border-b border-(--bk-border) px-3"
    >
      <IconSearch
        data-slot="icon"
        aria-hidden="true"
        className="size-4 shrink-0 text-(--bk-muted-foreground)"
      />
      <Cmdk.Input
        data-slot="command-input"
        className={joinClasses(
          "flex h-full w-full bg-transparent font-body text-(length:--bk-input-font-size-sm) text-foreground outline-none placeholder:text-(--bk-muted-foreground) disabled:cursor-not-allowed disabled:opacity-55",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export interface CommandListProps extends React.ComponentPropsWithoutRef<typeof Cmdk.List> {}

export function CommandList({ className, ...props }: CommandListProps) {
  return (
    <Cmdk.List
      data-slot="command-list"
      className={joinClasses("max-h-72 overflow-x-hidden overflow-y-auto p-1", className)}
      {...props}
    />
  );
}

export interface CommandEmptyProps extends React.ComponentPropsWithoutRef<typeof Cmdk.Empty> {}

export function CommandEmpty({ className, ...props }: CommandEmptyProps) {
  return (
    <Cmdk.Empty
      data-slot="command-empty"
      className={joinClasses(
        "py-8 text-center font-body text-(length:--text-sm) text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

export interface CommandGroupProps extends React.ComponentPropsWithoutRef<typeof Cmdk.Group> {}

export function CommandGroup({ className, ...props }: CommandGroupProps) {
  return (
    <Cmdk.Group
      data-slot="command-group"
      className={joinClasses(
        "overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-eyebrow [&_[cmdk-group-heading]]:text-(length:--text-xs) [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

export interface CommandSeparatorProps extends React.ComponentPropsWithoutRef<typeof Cmdk.Separator> {}

export function CommandSeparator({ className, ...props }: CommandSeparatorProps) {
  return (
    <Cmdk.Separator
      data-slot="command-separator"
      className={joinClasses("-mx-1 my-1 h-px bg-(--bk-border)", className)}
      {...props}
    />
  );
}

export interface CommandItemProps extends React.ComponentPropsWithoutRef<typeof Cmdk.Item> {}

export function CommandItem({ className, ...props }: CommandItemProps) {
  return (
    <Cmdk.Item
      data-slot="command-item"
      className={joinClasses(
        "relative flex cursor-pointer items-center gap-2.5 rounded-field px-2.5 py-2 font-body text-(length:--text-sm) outline-none select-none transition-colors data-[selected=true]:bg-muted data-[selected=true]:text-foreground data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

export interface CommandShortcutProps extends React.ComponentPropsWithoutRef<"span"> {}

export function CommandShortcut({ className, ...props }: CommandShortcutProps) {
  return (
    <span
      data-slot="command-shortcut"
      className={joinClasses(
        "ml-auto font-eyebrow text-(length:--text-xs) tracking-widest text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

export interface CommandLoadingProps extends React.ComponentPropsWithoutRef<typeof Cmdk.Loading> {}

export function CommandLoading({ className, ...props }: CommandLoadingProps) {
  return (
    <Cmdk.Loading
      data-slot="command-loading"
      className={joinClasses(
        "py-4 text-center font-body text-(length:--text-xs) text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

Command.displayName = "Command";
CommandDialog.displayName = "CommandDialog";
CommandInput.displayName = "CommandInput";
CommandList.displayName = "CommandList";
CommandEmpty.displayName = "CommandEmpty";
CommandGroup.displayName = "CommandGroup";
CommandSeparator.displayName = "CommandSeparator";
CommandItem.displayName = "CommandItem";
CommandShortcut.displayName = "CommandShortcut";
CommandLoading.displayName = "CommandLoading";
