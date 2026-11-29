export type ImageAspectRatio = "9:16" | "16:9" | "1:1";

export const IMAGE_ASPECT_RATIOS: Record<
  ImageAspectRatio,
  {
    label: string;
    width: number;
    height: number;
  }
> = {
  "9:16": {
    label: "Portrait (9:16)",
    width: 1080,
    height: 1920,
  },
  "16:9": {
    label: "Landscape (16:9)",
    width: 1920,
    height: 1080,
  },
  "1:1": {
    label: "Square (1:1)",
    width: 1080,
    height: 1080,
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
