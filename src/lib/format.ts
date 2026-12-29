// Display helpers for byte sizes and format labels. Uses decimal units.
import type { FormatPreference, InputFormat } from "@/core/types";
import {
  BYTES_PER_KB,
  BYTES_PER_MB,
  type ByteUnit,
  type ParseByteSizeError,
} from "@/core/units";

const BYTE_ERROR_MESSAGES: Record<ParseByteSizeError, string> = {
  empty: "Enter a target size.",
  invalid: "Enter a number, like 500 KB or 1.5 MB.",
  "not-positive": "Target size must be greater than zero.",
  "too-small": "Target size is too small. Use at least 1 byte.",
  "too-large": "Target size is too large.",
};

export function byteSizeErrorMessage(error: ParseByteSizeError): string {
  return BYTE_ERROR_MESSAGES[error];
}

function trimValue(value: number): string {
  if (value >= 100) {
    return String(Math.round(value));
  }
  if (value >= 10) {
    return String(Math.round(value * 10) / 10);
  }
  return String(Math.round(value * 100) / 100);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < BYTES_PER_KB) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < BYTES_PER_MB) {
    return `${trimValue(bytes / BYTES_PER_KB)} KB`;
  }
  return `${trimValue(bytes / BYTES_PER_MB)} MB`;
}

export function formatTargetValue(bytes: number, unit: ByteUnit): string {
  const factor = unit === "MB" ? BYTES_PER_MB : BYTES_PER_KB;
  const value = bytes / factor;
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(Number(value.toFixed(4)));
}

export function formatLabel(format: FormatPreference | InputFormat): string {
  switch (format) {
    case "auto":
      return "Auto";
    case "jpeg":
      return "JPEG";
    case "webp":
      return "WebP";
    case "png":
      return "PNG";
    case "avif":
      return "AVIF";
  }
}
