import * as React from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { IconGripVertical } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ResizablePanelGroupProps extends React.ComponentPropsWithoutRef<typeof Group> {}

export function ResizablePanelGroup({
  orientation = "horizontal",
  className,
  ...props
}: ResizablePanelGroupProps) {
  return (
    <Group
      data-slot="resizable-panel-group"
      orientation={orientation}
      className={joinClasses(
        "flex h-full w-full data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

export interface ResizablePanelProps extends React.ComponentPropsWithoutRef<typeof Panel> {}

export function ResizablePanel({ className, ...props }: ResizablePanelProps) {
  return <Panel data-slot="resizable-panel" className={className} {...props} />;
}

export interface ResizableHandleProps extends React.ComponentPropsWithoutRef<typeof Separator> {
  withHandle?: boolean;
}

export function ResizableHandle({
  withHandle = false,
  className,
  ...props
}: ResizableHandleProps) {
  return (
    <Separator
      data-slot="resizable-handle"
      className={joinClasses(
        "group/handle relative flex w-px items-center justify-center bg-(--bk-border) after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:top-1/2 aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-2 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2",
        className,
      )}
      {...props}
    >
      {withHandle ? (
        <div className="z-10 flex h-5 w-3.5 items-center justify-center rounded-hairline border-(length:--bk-input-border-width) border-(--bk-border) bg-card text-(--bk-muted-foreground) shadow-2xs group-aria-[orientation=horizontal]/handle:rotate-90">
          <IconGripVertical data-slot="icon" aria-hidden="true" className="size-3" />
        </div>
      ) : null}
    </Separator>
  );
}

ResizablePanelGroup.displayName = "ResizablePanelGroup";
ResizablePanel.displayName = "ResizablePanel";
ResizableHandle.displayName = "ResizableHandle";
