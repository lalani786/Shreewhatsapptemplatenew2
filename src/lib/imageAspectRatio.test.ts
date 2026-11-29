import { describe, expect, it } from "vitest";
import {
  getImageProviderDimensions,
  hasExactImageAspectRatio,
  IMAGE_ASPECT_RATIOS,
  IMAGE_ASPECT_RATIO_OPTIONS,
} from "./imageAspectRatio";

describe("image aspect ratio configuration", () => {
  it.each(IMAGE_ASPECT_RATIO_OPTIONS)("keeps %s dimensions at the selected ratio", (ratio) => {
    const { width, height } = IMAGE_ASPECT_RATIOS[ratio];
    expect(hasExactImageAspectRatio(width, height, ratio)).toBe(true);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
  });

  it("uses the requested output dimensions for each selection", () => {
    expect(IMAGE_ASPECT_RATIOS).toMatchObject({
      "9:16": { width: 1080, height: 1920 },
      "16:9": { width: 1920, height: 1080 },
      "1:1": { width: 1080, height: 1080 },
    });
  });

  it.each(IMAGE_ASPECT_RATIO_OPTIONS)("maps %s to native provider dimensions", (ratio) => {
    const dimensions = getImageProviderDimensions(ratio);
    expect(hasExactImageAspectRatio(dimensions.width, dimensions.height, ratio)).toBe(true);
  });

  it("maps provider sizes without changing any selected ratio", () => {
    expect(getImageProviderDimensions("9:16")).toEqual({ width: 576, height: 1024 });
    expect(getImageProviderDimensions("16:9")).toEqual({ width: 1024, height: 576 });
    expect(getImageProviderDimensions("1:1")).toEqual({ width: 1024, height: 1024 });
  });

  it("rejects images whose generated dimensions do not match the requested ratio", () => {
    expect(hasExactImageAspectRatio(1024, 1024, "9:16")).toBe(false);
    expect(hasExactImageAspectRatio(1024, 1024, "16:9")).toBe(false);
    expect(hasExactImageAspectRatio(1024, 1024, "1:1")).toBe(true);
  });
});
