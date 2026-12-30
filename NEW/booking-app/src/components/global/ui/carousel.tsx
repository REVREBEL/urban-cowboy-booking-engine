import * as React from "react";
import useEmblaCarousel, { type UseEmblaCarouselType } from "embla-carousel-react";
import { IconArrowLeft, IconArrowRight } from "@tabler/icons-react";
import { IconButton } from "@components/primitives";

export type CarouselApi = UseEmblaCarouselType[1];
type UseCarouselParameters = Parameters<typeof useEmblaCarousel>;
export type CarouselOptions = UseCarouselParameters[0];
export type CarouselPlugin = UseCarouselParameters[1];

export type CarouselOrientation = "horizontal" | "vertical";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

interface CarouselContextValue {
  carouselRef: UseEmblaCarouselType[0];
  api: CarouselApi;
  scrollPrev: () => void;
  scrollNext: () => void;
  canScrollPrev: boolean;
  canScrollNext: boolean;
  selectedIndex: number;
  scrollSnaps: number[];
  orientation: CarouselOrientation;
}

const CarouselContext = React.createContext<CarouselContextValue | null>(null);

export function useCarousel(): CarouselContextValue {
  const ctx = React.useContext(CarouselContext);
  if (!ctx) {
    throw new Error("useCarousel must be used within a <Carousel />");
  }
  return ctx;
}

export interface CarouselProps extends React.ComponentPropsWithoutRef<"div"> {
  opts?: CarouselOptions;
  plugins?: CarouselPlugin;
  orientation?: CarouselOrientation;
  setApi?: (api: CarouselApi) => void;
}

export function Carousel({
  orientation = "horizontal",
  opts,
  setApi,
  plugins,
  className,
  children,
  onKeyDown,
  ...props
}: CarouselProps) {
  const [carouselRef, api] = useEmblaCarousel(
    {
      ...opts,
      axis: orientation === "horizontal" ? "x" : "y",
    },
    plugins,
  );
  const [canScrollPrev, setCanScrollPrev] = React.useState(false);
  const [canScrollNext, setCanScrollNext] = React.useState(false);
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const [scrollSnaps, setScrollSnaps] = React.useState<number[]>([]);

  const onSelect = React.useCallback((emblaApi: CarouselApi) => {
    if (!emblaApi) return;
    setCanScrollPrev(emblaApi.canScrollPrev());
    setCanScrollNext(emblaApi.canScrollNext());
    setSelectedIndex(emblaApi.selectedScrollSnap());
    setScrollSnaps(emblaApi.scrollSnapList());
  }, []);

  const scrollPrev = React.useCallback(() => {
    api?.scrollPrev();
  }, [api]);

  const scrollNext = React.useCallback(() => {
    api?.scrollNext();
  }, [api]);

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (orientation === "horizontal") {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          scrollPrev();
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          scrollNext();
        }
      } else {
        if (event.key === "ArrowUp") {
          event.preventDefault();
          scrollPrev();
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          scrollNext();
        }
      }
      onKeyDown?.(event);
    },
    [orientation, scrollPrev, scrollNext, onKeyDown],
  );

  React.useEffect(() => {
    if (!api || !setApi) return;
    setApi(api);
  }, [api, setApi]);

  React.useEffect(() => {
    if (!api) return;
    onSelect(api);
    api.on("reInit", onSelect);
    api.on("select", onSelect);
    return () => {
      api.off("reInit", onSelect);
      api.off("select", onSelect);
    };
  }, [api, onSelect]);

  return (
    <CarouselContext.Provider
      value={{
        carouselRef,
        api,
        scrollPrev,
        scrollNext,
        canScrollPrev,
        canScrollNext,
        selectedIndex,
        scrollSnaps,
        orientation,
      }}
    >
      <div
        role="region"
        aria-roledescription="carousel"
        data-slot="carousel"
        data-orientation={orientation}
        onKeyDown={handleKeyDown}
        className={joinClasses("relative", className)}
        {...props}
      >
        {children}
      </div>
    </CarouselContext.Provider>
  );
}

export interface CarouselContentProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CarouselContent({ className, ...props }: CarouselContentProps) {
  const { carouselRef, orientation } = useCarousel();
  return (
    <div ref={carouselRef} data-slot="carousel-viewport" className="overflow-hidden">
      <div
        data-slot="carousel-content"
        className={joinClasses(
          "flex",
          orientation === "horizontal" ? "-ml-4" : "-mt-4 flex-col",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export interface CarouselItemProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CarouselItem({ className, ...props }: CarouselItemProps) {
  const { orientation } = useCarousel();
  return (
    <div
      role="group"
      aria-roledescription="slide"
      data-slot="carousel-item"
      className={joinClasses(
        "min-w-0 shrink-0 grow-0 basis-full",
        orientation === "horizontal" ? "pl-4" : "pt-4",
        className,
      )}
      {...props}
    />
  );
}

export type CarouselPreviousProps = Partial<React.ComponentPropsWithoutRef<typeof IconButton>>;

export function CarouselPrevious({
  variant = "outline",
  size = "sm",
  color = "secondary",
  rounded = true,
  className,
  ...props
}: CarouselPreviousProps) {
  const { orientation, scrollPrev, canScrollPrev } = useCarousel();
  return (
    <IconButton
      variant={variant}
      size={size}
      color={color}
      rounded={rounded}
      ariaLabel="Previous slide"
      disabled={!canScrollPrev}
      onClick={scrollPrev}
      icon={<IconArrowLeft className="size-4" />}
      className={(state) => joinClasses(
        "absolute z-10",
        orientation === "horizontal"
          ? "top-1/2 -left-4 -translate-y-1/2"
          : "-top-4 left-1/2 -translate-x-1/2 rotate-90",
        typeof className === "function" ? className(state) : className,
      )}
      {...props}
    />
  );
}

export type CarouselNextProps = Partial<React.ComponentPropsWithoutRef<typeof IconButton>>;

export function CarouselNext({
  variant = "outline",
  size = "sm",
  color = "secondary",
  rounded = true,
  className,
  ...props
}: CarouselNextProps) {
  const { orientation, scrollNext, canScrollNext } = useCarousel();
  return (
    <IconButton
      variant={variant}
      size={size}
      color={color}
      rounded={rounded}
      ariaLabel="Next slide"
      disabled={!canScrollNext}
      onClick={scrollNext}
      icon={<IconArrowRight className="size-4" />}
      className={(state) => joinClasses(
        "absolute z-10",
        orientation === "horizontal"
          ? "top-1/2 -right-4 -translate-y-1/2"
          : "-bottom-4 left-1/2 -translate-x-1/2 rotate-90",
        typeof className === "function" ? className(state) : className,
      )}
      {...props}
    />
  );
}

export interface CarouselDotsProps extends React.ComponentPropsWithoutRef<"div"> {}

export function CarouselDots({ className, ...props }: CarouselDotsProps) {
  const { api, scrollSnaps, selectedIndex } = useCarousel();
  if (scrollSnaps.length <= 1) return null;

  return (
    <div
      data-slot="carousel-dots"
      className={joinClasses("mt-3 flex items-center justify-center gap-1.5", className)}
      {...props}
    >
      {scrollSnaps.map((_, idx) => {
        const isActive = idx === selectedIndex;
        return (
          <button
            key={idx}
            type="button"
            aria-label={`Go to slide ${idx + 1}`}
            aria-current={isActive ? "true" : undefined}
            onClick={() => api?.scrollTo(idx)}
            className={joinClasses(
              "h-2 cursor-pointer rounded-full transition-all duration-150 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
              isActive ? "w-5 bg-primary" : "w-2 bg-border hover:bg-(--bk-muted-foreground)",
            )}
          />
        );
      })}
    </div>
  );
}

Carousel.displayName = "Carousel";
CarouselContent.displayName = "CarouselContent";
CarouselItem.displayName = "CarouselItem";
CarouselPrevious.displayName = "CarouselPrevious";
CarouselNext.displayName = "CarouselNext";
CarouselDots.displayName = "CarouselDots";
