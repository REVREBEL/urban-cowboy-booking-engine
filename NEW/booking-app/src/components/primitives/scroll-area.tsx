import * as React from "react";
import { ScrollArea as BaseScrollArea } from "@base-ui/react/scroll-area";

export type ScrollAreaOrientation = "vertical" | "horizontal" | "both";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

const SCROLLBAR_BASE_CLASSES =
  "flex touch-none p-0.5 select-none transition-opacity duration-150 opacity-0 data-[hovering]:opacity-100 data-[scrolling]:opacity-100";

const VERTICAL_SCROLLBAR_CLASSES = joinClasses(
  SCROLLBAR_BASE_CLASSES,
  "w-2.5 justify-center",
);

const HORIZONTAL_SCROLLBAR_CLASSES = joinClasses(
  SCROLLBAR_BASE_CLASSES,
  "h-2.5 flex-col justify-center",
);

const THUMB_CLASSES =
  "relative flex-1 rounded-full bg-border transition-colors hover:bg-(--bk-muted-foreground)/60";

export interface ScrollAreaProps extends BaseScrollArea.Root.Props {
  orientation?: ScrollAreaOrientation;
  fadeEdges?: boolean;
  viewportClassName?: BaseScrollArea.Viewport.Props["className"];
  contentClassName?: BaseScrollArea.Content.Props["className"];
}

export function ScrollArea({
  orientation = "vertical",
  fadeEdges = false,
  viewportClassName,
  contentClassName,
  className,
  children,
  ...props
}: ScrollAreaProps) {
  const rootBaseClasses = "relative overflow-hidden";

  const resolvedRootClassName: BaseScrollArea.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  const fadeMaskClasses = fadeEdges
    ? "[mask-image:linear-gradient(to_bottom,transparent_0,black_min(32px,var(--scroll-area-overflow-y-start,0px)),black_calc(100%-min(32px,var(--scroll-area-overflow-y-end,32px))),transparent_100%)]"
    : "";

  const resolvedViewportClassName: BaseScrollArea.Viewport.Props["className"] =
    typeof viewportClassName === "function"
      ? (state) =>
          joinClasses(
            "size-full overscroll-contain focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
            fadeMaskClasses,
            viewportClassName(state),
          )
      : joinClasses(
          "size-full overscroll-contain focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
          fadeMaskClasses,
          viewportClassName,
        );

  const showVertical = orientation === "vertical" || orientation === "both";
  const showHorizontal = orientation === "horizontal" || orientation === "both";

  return (
    <BaseScrollArea.Root
      data-slot="scroll-area"
      data-orientation={orientation}
      className={resolvedRootClassName}
      {...props}
    >
      <BaseScrollArea.Viewport
        data-slot="scroll-area-viewport"
        className={resolvedViewportClassName}
      >
        <BaseScrollArea.Content
          data-slot="scroll-area-content"
          className={contentClassName}
        >
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      {showVertical ? (
        <BaseScrollArea.Scrollbar
          orientation="vertical"
          data-slot="scroll-area-scrollbar"
          className={VERTICAL_SCROLLBAR_CLASSES}
        >
          <BaseScrollArea.Thumb data-slot="scroll-area-thumb" className={THUMB_CLASSES} />
        </BaseScrollArea.Scrollbar>
      ) : null}
      {showHorizontal ? (
        <BaseScrollArea.Scrollbar
          orientation="horizontal"
          data-slot="scroll-area-scrollbar"
          className={HORIZONTAL_SCROLLBAR_CLASSES}
        >
          <BaseScrollArea.Thumb data-slot="scroll-area-thumb" className={THUMB_CLASSES} />
        </BaseScrollArea.Scrollbar>
      ) : null}
      {showVertical && showHorizontal ? (
        <BaseScrollArea.Corner data-slot="scroll-area-corner" />
      ) : null}
    </BaseScrollArea.Root>
  );
}

export const ScrollAreaRoot = BaseScrollArea.Root;
export const ScrollAreaViewport = BaseScrollArea.Viewport;
export const ScrollAreaContent = BaseScrollArea.Content;
export const ScrollAreaScrollbar = BaseScrollArea.Scrollbar;
export const ScrollAreaThumb = BaseScrollArea.Thumb;
export const ScrollAreaCorner = BaseScrollArea.Corner;

ScrollArea.displayName = "ScrollArea";
