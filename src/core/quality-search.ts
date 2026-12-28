// D6 quality search: binary search over integer quality with an injected
// encoder. Pure TypeScript so the search policy is testable without codecs.
import {
  DEFAULT_MIN_QUALITY,
  MAX_ENCODE_ATTEMPTS,
  QUALITY_FLOOR_MIN,
  QUALITY_IN_BAND_RATIO,
  QUALITY_MAX,
} from "./config";
import type { LossyFormat } from "./types";

export type QualityEncoderCandidate<T> = {
  value: T;
  bytes: number;
};

export type QualitySearchOptions<T> = {
  /** Budget in bytes after any metadata overhead has been subtracted. */
  targetBytes: number;
  minQuality: number;
  encode: (quality: number) => Promise<QualityEncoderCandidate<T>>;
  maxQuality?: number;
  maxAttempts?: number;
  inBandRatio?: number;
};

export type QualitySearchResult<T> =
  | {
      ok: true;
      quality: number;
      bytes: number;
      value: T;
      attempts: number;
    }
  | {
      ok: false;
      reason: "unreachable";
      smallestBytes: number;
      smallestQuality: number;
      attempts: number;
    };

function clampQuality(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

export async function searchQuality<T>(
  options: QualitySearchOptions<T>,
): Promise<QualitySearchResult<T>> {
  const minQuality = clampQuality(options.minQuality);
  const maxQuality = Math.max(minQuality, clampQuality(options.maxQuality ?? QUALITY_MAX));
  const maxAttempts = Math.max(1, Math.trunc(options.maxAttempts ?? MAX_ENCODE_ATTEMPTS));
  const inBandRatio = options.inBandRatio ?? QUALITY_IN_BAND_RATIO;

  let low = minQuality;
  let high = maxQuality;
  let attempts = 0;
  let best: { quality: number; bytes: number; value: T } | null = null;
  let smallest: { quality: number; bytes: number } | null = null;

  while (low <= high && attempts < maxAttempts) {
    const quality = Math.floor((low + high) / 2);
    const candidate = await options.encode(quality);
    attempts += 1;
    const bytes = Math.max(0, Math.trunc(candidate.bytes));

    if (smallest === null || bytes < smallest.bytes) {
      smallest = { quality, bytes };
    }

    if (bytes <= options.targetBytes) {
      best = { quality, bytes, value: candidate.value };
      if (bytes >= options.targetBytes * inBandRatio) {
        break;
      }
      low = quality + 1;
    } else {
      high = quality - 1;
    }
  }

  if (best !== null) {
    return {
      ok: true,
      quality: best.quality,
      bytes: best.bytes,
      value: best.value,
      attempts,
    };
  }

  const fallback = smallest ?? { quality: minQuality, bytes: 0 };
  return {
    ok: false,
    reason: "unreachable",
    smallestBytes: fallback.bytes,
    smallestQuality: fallback.quality,
    attempts,
  };
}

/**
 * Default quality floor per lossy format; user values are clamped to the
 * allowed range [30, 95].
 */
export function resolveMinQuality(format: LossyFormat, requested?: number): number {
  const fallback = DEFAULT_MIN_QUALITY[format];
  if (requested === undefined || !Number.isFinite(requested)) {
    return fallback;
  }
  return clampQuality(Math.min(QUALITY_MAX, Math.max(QUALITY_FLOOR_MIN, requested)));
}
