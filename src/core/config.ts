// Tunable values from openspec/changes/add-image-compressor-mvp/design.md.
// Keep all tunables here so later tasks and performance runs can adjust them.
import type { LossyFormat } from "./types";

// D6: compression pipeline
export const QUALITY_MAX = 95;
export const QUALITY_FLOOR_MIN = 30;
export const DEFAULT_MIN_QUALITY: Record<LossyFormat, number> = {
  jpeg: 60,
  webp: 65,
};
export const QUALITY_IN_BAND_RATIO = 0.95;
export const MAX_ENCODE_ATTEMPTS = 7;
export const RESIZE_SCALE_MARGIN = 0.95;
export const MAX_RESIZE_ROUNDS = 3;

// D8: scheduler
export const PIXEL_BUDGET_DESKTOP = 100_000_000;
export const PIXEL_BUDGET_MOBILE = 40_000_000;
export const MAX_PIXELS_DESKTOP = 100_000_000;
export const MAX_PIXELS_MOBILE = 50_000_000;
export const MAX_WORKERS_DESKTOP = 4;
export const MAX_WORKERS_MOBILE = 1;
export const WORKER_RECYCLE_AFTER_PIXELS = 24_000_000;
export const WORKER_RECYCLE_AFTER_JOBS = 20;

// D9: results and ZIP downloads
export const ZIP_SPLIT_BYTES_DESKTOP = 1_000_000_000;
export const ZIP_SPLIT_BYTES_MOBILE = 500_000_000;
export const RESULT_WARNING_BYTES = 1_000_000_000;

// D11: output naming
export const MAX_STEM_LENGTH = 100;

// Queue UI defaults
export const DEFAULT_TARGET_BYTES = 1_000_000;
export const THUMBNAIL_MAX_EDGE = 200;

// D6 step 3: lossless PNG optimization level (pixels stay exact).
export const OXIPNG_LEVEL = 2;
