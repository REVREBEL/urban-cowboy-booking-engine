import { useCallback, useEffect, useState, type ReactNode } from "react";
import useEmblaCarousel from "embla-carousel-react";
import { SmartImage } from "@components/global/ui";
import { Button } from "@primitives";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";

const PHOTO_GALLERY_STYLES = `
.photo-gallery {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--smoke);
}
.photo-gallery_viewport {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.photo-gallery_track {
  display: flex;
  height: 100%;
}
.photo-gallery_slide {
  position: relative;
  flex: 0 0 100%;
  min-width: 0;
  height: 100%;
}
.photo-gallery_image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.photo-gallery_fx-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    to top,
    color-mix(in oklch, var(--smoke) 72%, transparent) 0%,
    color-mix(in oklch, var(--smoke) 16%, transparent) 40%,
    color-mix(in oklch, var(--smoke) 34%, transparent) 100%
  );
}
.photo-gallery_fx-grain {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0.06;
  background-image: radial-gradient(
    color-mix(in oklch, var(--paper) 50%, transparent) 0.5px,
    transparent 0.5px
  );
  background-size: 3px 3px;
}
@media (prefers-reduced-motion: reduce) {
  .photo-gallery_track {
    transition: none !important;
  }
}
`;

export interface PhotoGalleryProps {
  images: readonly string[];
  roomName: string;
  activeIndex: number;
  onIndexChange: (index: number) => void;
  isDetailsOpen?: boolean;
  overlay?: ReactNode;
}

export function PhotoGallery({
  images,
  roomName,
  activeIndex,
  onIndexChange,
  isDetailsOpen = false,
  overlay,
}: PhotoGalleryProps) {
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: images.length > 1, align: "start" });
  const [canNav, setCanNav] = useState(images.length > 1);

  useEffect(() => {
    setCanNav(images.length > 1);
  }, [images.length]);

  useEffect(() => {
    if (!emblaApi) return;
    const onSelect = () => {
      onIndexChange(emblaApi.selectedScrollSnap());
    };
    emblaApi.on("select", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
    };
  }, [emblaApi, onIndexChange]);

  useEffect(() => {
    if (!emblaApi) return;
    if (emblaApi.selectedScrollSnap() !== activeIndex) {
      emblaApi.scrollTo(activeIndex);
    }
  }, [emblaApi, activeIndex]);

  const goPrev = useCallback(() => {
    if (emblaApi) emblaApi.scrollPrev();
    else onIndexChange((activeIndex - 1 + images.length) % Math.max(1, images.length));
  }, [emblaApi, activeIndex, images.length, onIndexChange]);

  const goNext = useCallback(() => {
    if (emblaApi) emblaApi.scrollNext();
    else onIndexChange((activeIndex + 1) % Math.max(1, images.length));
  }, [emblaApi, activeIndex, images.length, onIndexChange]);

  return (
    <>
      <style>{PHOTO_GALLERY_STYLES}</style>
      <div className="photo-gallery" data-details-open={isDetailsOpen ? "true" : "false"}>
        <div ref={emblaRef} className="photo-gallery_viewport">
          <div className="photo-gallery_track">
            {images.length > 0 ? (
              images.map((src, index) => (
                <div key={`${src}-${index}`} className="photo-gallery_slide">
                  <SmartImage
                    src={src}
                    alt={`${roomName} photo ${index + 1}`}
                    loading={index === 0 ? "eager" : "lazy"}
                    sizes="100vw"
                    className="photo-gallery_image"
                  />
                </div>
              ))
            ) : (
              <div className="photo-gallery_slide grid place-items-center bg-smoke text-paper">
                <p className="font-label text-xs uppercase tracking-widest">
                  Room imagery unavailable
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="photo-gallery_fx-scrim" aria-hidden="true" />
        <div className="photo-gallery_fx-grain" aria-hidden="true" />

        {overlay}

        {canNav && !isDetailsOpen ? (
          <>
            <div className="pointer-events-auto absolute left-4 top-1/2 z-30 -translate-y-1/2">
              <Button
                type="button"
                variant="translucent"
                color="light"
                size="sm"
                aria-label={`Previous photo of ${roomName}`}
                onClick={goPrev}
                className="size-10 rounded-full p-0!"
              >
                <IconChevronLeft className="size-5" aria-hidden="true" />
              </Button>
            </div>
            <div className="pointer-events-auto absolute right-4 top-1/2 z-30 -translate-y-1/2">
              <Button
                type="button"
                variant="translucent"
                color="light"
                size="sm"
                aria-label={`Next photo of ${roomName}`}
                onClick={goNext}
                className="size-10 rounded-full p-0!"
              >
                <IconChevronRight className="size-5" aria-hidden="true" />
              </Button>
            </div>
            <span
              className="pointer-events-none absolute right-5 top-5 z-30 rounded-full bg-smoke/75 px-3 py-1 font-number text-xs uppercase tracking-wider text-paper backdrop-blur-xs"
              role="status"
              aria-live="polite"
            >
              {activeIndex + 1} / {images.length}
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}
