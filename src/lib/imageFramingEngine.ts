/**
 * Image Framing & Composition Engine for Shree AI Messenger.
 * 
 * Provides broadcast-quality aspect ratio adaptation:
 * - Smart Contain (Default): 100% full original image preserved without cropping;
 *   fills remaining canvas space with an enlarged, blurred ambient background.
 * - Smart Auto Crop: Intelligently calculates focal framing; automatically falls back
 *   to Smart Contain if cropping exceeds safe content thresholds (>35% content loss).
 * - Clean Letterbox: Solid studio dark padding.
 */

import { type ImageAspectRatio, IMAGE_ASPECT_RATIOS } from "./imageAspectRatio";

export type FramingMode = "contain_blur" | "smart_crop" | "fit_black";

export interface FramingModeOption {
  id: FramingMode;
  label: string;
  badge: string;
  description: string;
}

export const FRAMING_MODE_OPTIONS: FramingModeOption[] = [
  {
    id: "contain_blur",
    label: "Smart Contain",
    badge: "Recommended • Zero Crop",
    description: "Preserves 100% of headlines, text & logos. Fills empty canvas with dynamic ambient background blur.",
  },
  {
    id: "smart_crop",
    label: "Smart Auto Crop",
    badge: "Focal Aligned",
    description: "Aligns to key focal area; automatically falls back to Smart Contain if cropping cuts off content.",
  },
  {
    id: "fit_black",
    label: "Clean Letterbox",
    badge: "No Crop • Dark Studio",
    description: "Fits full original image centered against clean solid studio dark background.",
  },
];

export interface CompositionResult {
  canvas: HTMLCanvasElement;
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  aspectRatio: ImageAspectRatio;
  framingMode: FramingMode;
  effectiveMode: FramingMode;
  isFallbackApplied: boolean;
  cropLossPct: number;
}

export interface ComposeOptions {
  aspectRatio: ImageAspectRatio;
  framingMode?: FramingMode;
  resolution?: "720p" | "1080p";
  safeMargin?: number; // default 0.94 (6% margin to guarantee zero clipping during dynamic camera zoom/motion)
}

/**
 * Loads an HTMLImageElement from a URL, Blob, or File with cross-origin safety.
 */
export function loadHtmlImage(source: string | Blob | File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error("Failed to load image for framing: " + e));

    if (typeof source === "string") {
      img.src = source;
    } else {
      img.src = URL.createObjectURL(source);
    }
  });
}

/**
 * Calculates target pixel resolution based on selected aspect ratio and resolution tier.
 */
export function getTargetDimensions(
  aspectRatio: ImageAspectRatio,
  resolution: "720p" | "1080p" = "1080p"
): { width: number; height: number } {
  if (resolution === "1080p") {
    if (aspectRatio === "9:16") return { width: 1080, height: 1920 };
    if (aspectRatio === "16:9") return { width: 1920, height: 1080 };
    return { width: 1080, height: 1080 };
  } else {
    // 720p tier
    if (aspectRatio === "9:16") return { width: 720, height: 1280 };
    if (aspectRatio === "16:9") return { width: 1280, height: 720 };
    return { width: 720, height: 720 };
  }
}

/**
 * Composes an image onto a target aspect-ratio canvas with Smart Contain or Smart Auto Crop.
 */
export async function composeFramedImage(
  imageSource: HTMLImageElement | string | Blob | File,
  options: ComposeOptions
): Promise<CompositionResult> {
  const {
    aspectRatio,
    framingMode = "contain_blur",
    resolution = "1080p",
    safeMargin = 0.94,
  } = options;

  const img = imageSource instanceof HTMLImageElement ? imageSource : await loadHtmlImage(imageSource);
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;

  if (!imgW || !imgH) {
    throw new Error("Invalid image dimensions (width or height is 0)");
  }

  const { width: targetW, height: targetH } = getTargetDimensions(aspectRatio, resolution);
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Could not initialize 2D canvas context");

  const sourceAspect = imgW / imgH;
  const targetAspect = targetW / targetH;
  const isAspectMatched = Math.abs(sourceAspect - targetAspect) < 0.025;

  let effectiveMode: FramingMode = framingMode;
  let isFallbackApplied = false;
  let cropLossPct = 0;

  // Calculate potential crop loss if cropped
  if (sourceAspect > targetAspect) {
    // Landscape into portrait: width must be cropped
    cropLossPct = Math.round((1 - targetAspect / sourceAspect) * 100);
  } else if (sourceAspect < targetAspect) {
    // Portrait into landscape: height must be cropped
    cropLossPct = Math.round((1 - sourceAspect / targetAspect) * 100);
  }

  // Smart Auto Crop evaluation:
  // If user selected smart_crop, but crop loss exceeds 35% (e.g. 16:9 to 9:16 cuts 68%),
  // cropping would destroy headlines, sidebars, logos and text.
  // We automatically fall back to Smart Contain (contain_blur) to preserve all content.
  if (framingMode === "smart_crop") {
    if (cropLossPct > 35) {
      effectiveMode = "contain_blur";
      isFallbackApplied = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Case A: Aspect ratios already match (< 2.5% delta)
  // ---------------------------------------------------------------------------
  if (isAspectMatched) {
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }
  // ---------------------------------------------------------------------------
  // Case B: Smart Auto Crop (only when crop loss is safely bounded <= 35%)
  // ---------------------------------------------------------------------------
  else if (effectiveMode === "smart_crop") {
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, targetW, targetH);

    let srcX = 0;
    let srcY = 0;
    let srcW = imgW;
    let srcH = imgH;

    if (sourceAspect > targetAspect) {
      // Crop horizontal sides: center-aligned with slight bias to center
      srcW = imgH * targetAspect;
      srcX = (imgW - srcW) / 2;
    } else {
      // Crop vertical sides: top-weighted (heads, titles and headlines sit in upper 65%)
      srcH = imgW / targetAspect;
      srcY = Math.max(0, (imgH - srcH) * 0.35);
    }

    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, targetW, targetH);
  }
  // ---------------------------------------------------------------------------
  // Case C: Smart Contain (Blurred Ambient Fill - Default) or Clean Letterbox
  // ---------------------------------------------------------------------------
  else {
    if (effectiveMode === "contain_blur") {
      // 1. Ambient Background Layer (Blurred, enlarged, edge-bleed)
      ctx.save();
      const bgCoverScale = Math.max(targetW / imgW, targetH / imgH) * 1.08;
      const bgW = imgW * bgCoverScale;
      const bgH = imgH * bgCoverScale;
      const bgX = (targetW - bgW) / 2;
      const bgY = (targetH - bgH) / 2;

      // Blur & saturation boost for radiant ambient fill
      ctx.filter = "blur(36px) brightness(0.38) saturate(1.3)";
      ctx.drawImage(img, bgX, bgY, bgW, bgH);
      ctx.restore();

      // Ambient dark vignette wash so background stays softly in the background
      const vignette = ctx.createRadialGradient(
        targetW / 2,
        targetH / 2,
        Math.min(targetW, targetH) * 0.3,
        targetW / 2,
        targetH / 2,
        Math.max(targetW, targetH) * 0.75
      );
      vignette.addColorStop(0, "rgba(8, 10, 18, 0.3)");
      vignette.addColorStop(1, "rgba(5, 7, 14, 0.75)");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, targetW, targetH);
    } else {
      // Solid clean studio dark letterbox
      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, targetW, targetH);
    }

    // 2. Foreground Image Layer (100% complete, uncropped, sharp)
    const scaleX = targetW / imgW;
    const scaleY = targetH / imgH;
    const baseScale = Math.min(scaleX, scaleY) * safeMargin;
    const fgW = imgW * baseScale;
    const fgH = imgH * baseScale;
    const fgX = (targetW - fgW) / 2;
    const fgY = (targetH - fgH) / 2;

    ctx.save();
    // Elevation drop shadow to separate foreground cleanly from background
    ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8;

    // Draw full original image
    ctx.drawImage(img, fgX, fgY, fgW, fgH);

    // Subtle edge border to give screenshot a refined, crisp presentation
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 1;
    ctx.strokeRect(fgX, fgY, fgW, fgH);
    ctx.restore();
  }

  const dataUrl = canvas.toDataURL("image/png");
  const blob = await new Promise<Blob>((resolve) => {
    canvas.toBlob((b) => resolve(b || new Blob()), "image/png");
  });

  return {
    canvas,
    blob,
    dataUrl,
    width: targetW,
    height: targetH,
    aspectRatio,
    framingMode,
    effectiveMode,
    isFallbackApplied,
    cropLossPct,
  };
}
