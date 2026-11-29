export type ImageAspectRatio = "9:16" | "16:9" | "1:1";

export const IMAGE_ASPECT_RATIOS: Record<
  ImageAspectRatio,
  {
    label: string;
    width: number;
    height: number;
    description: string;
  }
> = {
  "9:16": {
    label: "9:16 Portrait",
    width: 1080,
    height: 1920,
    description: "Reels / Shorts / TikTok",
  },
  "16:9": {
    label: "16:9 Landscape",
    width: 1920,
    height: 1080,
    description: "YouTube / Desktop / TV",
  },
  "1:1": {
    label: "1:1 Square",
    width: 1080,
    height: 1080,
    description: "Feed / Square Post",
  },
};

export const IMAGE_ASPECT_RATIO_OPTIONS: ImageAspectRatio[] = ["9:16", "16:9", "1:1"];

export function isImageAspectRatio(value: unknown): value is ImageAspectRatio {
  return typeof value === "string" && IMAGE_ASPECT_RATIO_OPTIONS.includes(value as ImageAspectRatio);
}

export function hasExactImageAspectRatio(
  width: number,
  height: number,
  aspectRatio: ImageAspectRatio,
): boolean {
  const [ratioWidth, ratioHeight] = aspectRatio.split(":").map(Number);
  return width * ratioHeight === height * ratioWidth;
}

export function getImageProviderDimensions(
  aspectRatio: ImageAspectRatio,
): { width: number; height: number } {
  if (aspectRatio === "9:16") return { width: 576, height: 1024 };
  if (aspectRatio === "16:9") return { width: 1024, height: 576 };
  return { width: 1024, height: 1024 };
}
