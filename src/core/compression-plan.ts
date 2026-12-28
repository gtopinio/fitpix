// Pure planning helpers for the D6/D7 compression pipeline.
import { RESIZE_SCALE_MARGIN } from "./config";
import type { FormatPreference, InputFormat, OutputFormat } from "./types";

/** D6 step 2: Auto keeps JPEG, WebP, PNG; converts AVIF to WebP. */
export function resolveOutputFormat(
  inputFormat: InputFormat,
  preference: FormatPreference,
): OutputFormat {
  if (preference !== "auto") {
    return preference;
  }
  switch (inputFormat) {
    case "jpeg":
      return "jpeg";
    case "webp":
      return "webp";
    case "png":
      return "png";
    case "avif":
      return "webp";
  }
}

/** D6 step 6: scale factor from the previous smallest encoded size. */
export function nextResizeScale(budgetBytes: number, smallestBytes: number): number {
  if (smallestBytes <= 0 || budgetBytes <= 0) {
    return 0;
  }
  return Math.sqrt(budgetBytes / smallestBytes) * RESIZE_SCALE_MARGIN;
}

export function scaleDimensions(
  width: number,
  height: number,
  scale: number,
): { width: number; height: number } {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return {
    width: Math.max(1, Math.round(width * safeScale)),
    height: Math.max(1, Math.round(height * safeScale)),
  };
}

/** EXIF orientations 5-8 swap the displayed width and height. */
export function displayedDimensions(
  width: number,
  height: number,
  orientation: number,
): { width: number; height: number } {
  if (orientation >= 5 && orientation <= 8) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * D7: metadata size is subtracted from the budget; if it alone reaches or
 * exceeds the target it is dropped and the full target is available.
 */
export function metadataBudget(
  targetBytes: number,
  metadataBytes: number,
): { keepMetadata: boolean; budgetBytes: number } {
  if (metadataBytes <= 0) {
    return { keepMetadata: false, budgetBytes: targetBytes };
  }
  const remaining = targetBytes - metadataBytes;
  if (remaining <= 0) {
    return { keepMetadata: false, budgetBytes: targetBytes };
  }
  return { keepMetadata: true, budgetBytes: remaining };
}
