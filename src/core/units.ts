// Byte size parsing. Rule: 1 KB = 1,000 bytes and 1 MB = 1,000,000 bytes.

export type ByteUnit = "KB" | "MB";

export const BYTES_PER_KB = 1_000;
export const BYTES_PER_MB = 1_000_000;

export type ParseByteSizeError =
  | "empty"
  | "invalid"
  | "not-positive"
  | "too-small"
  | "too-large";

export type ParseByteSizeResult =
  | { ok: true; bytes: number }
  | { ok: false; error: ParseByteSizeError };

// Plain decimal numbers only: no units, exponents, separators, or letters.
const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

export function parseByteSize(input: string, unit: ByteUnit): ParseByteSizeResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "empty" };
  }
  if (!NUMBER_PATTERN.test(trimmed)) {
    return { ok: false, error: "invalid" };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { ok: false, error: "invalid" };
  }
  if (value <= 0) {
    return { ok: false, error: "not-positive" };
  }
  const multiplier = unit === "MB" ? BYTES_PER_MB : BYTES_PER_KB;
  const bytes = Math.round(value * multiplier);
  if (!Number.isSafeInteger(bytes)) {
    return { ok: false, error: "too-large" };
  }
  if (bytes <= 0) {
    return { ok: false, error: "too-small" };
  }
  return { ok: true, bytes };
}
