export type ImageContrastRegion = "left-center" | "right-center" | "bottom-right" | "full";

const REGION_MAP: Record<ImageContrastRegion, { x: number; y: number; width: number; height: number }> = {
  full: { x: 0, y: 0, width: 1, height: 1 },
  "left-center": { x: 0, y: 0.32, width: 0.22, height: 0.36 },
  "right-center": { x: 0.78, y: 0.32, width: 0.22, height: 0.36 },
  "bottom-right": { x: 0.68, y: 0.72, width: 0.32, height: 0.28 },
};

const srgbToLinear = (value: number): number => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

export function imageContrastColor(
  image: HTMLImageElement,
  region: ImageContrastRegion = "full",
  { threshold = 0.34, sampleSize = 64, objectFit = "cover" as "cover" | "contain" } = {},
): string {
  if (!image.naturalWidth || !image.naturalHeight) return "var(--paper)";
  const canvas = document.createElement("canvas");
  canvas.width = sampleSize;
  canvas.height = sampleSize;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return "var(--paper)";
  const sourceAspect = image.naturalWidth / image.naturalHeight;
  const renderedWidth = image.clientWidth || image.naturalWidth;
  const renderedHeight = image.clientHeight || image.naturalHeight;
  const targetAspect = renderedWidth / renderedHeight;
  let sx = 0;
  let sy = 0;
  let sw = image.naturalWidth;
  let sh = image.naturalHeight;
  if (objectFit === "cover") {
    if (sourceAspect > targetAspect) {
      sw = image.naturalHeight * targetAspect;
      sx = (image.naturalWidth - sw) / 2;
    } else {
      sh = image.naturalWidth / targetAspect;
      sy = (image.naturalHeight - sh) / 2;
    }
  }
  context.drawImage(image, sx, sy, sw, sh, 0, 0, sampleSize, sampleSize);
  const target = REGION_MAP[region];
  const x = Math.floor(target.x * sampleSize);
  const y = Math.floor(target.y * sampleSize);
  const w = Math.max(1, Math.ceil(target.width * sampleSize));
  const h = Math.max(1, Math.ceil(target.height * sampleSize));
  let data: Uint8ClampedArray;
  try {
    data = context.getImageData(x, y, Math.min(w, sampleSize - x), Math.min(h, sampleSize - y)).data;
  } catch {
    return "var(--paper)";
  }
  let total = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    total += 0.2126 * srgbToLinear(data[i]) + 0.7152 * srgbToLinear(data[i + 1]) + 0.0722 * srgbToLinear(data[i + 2]);
    count += 1;
  }
  const lum = count ? total / count : 0;
  return lum > threshold ? "var(--smoke)" : "var(--paper)";
}
