// D11 output naming. Names are computed over the whole queue in queue order so
// single downloads and ZIP downloads agree. Collisions are compared
// case-insensitively and resolved with -2, -3, ... suffixes.
import { MAX_STEM_LENGTH } from "./config";
import type { OutputFormat } from "./types";

export type OutputNameInput = {
  originalName: string;
  keptOriginal: boolean;
  outputFormat: OutputFormat;
};

const RESERVED_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/g;
const TRAILING_DOTS_AND_SPACES = /[\s.]+$/g;
const FALLBACK_STEM = "image";

export function extensionForFormat(format: OutputFormat): string {
  switch (format) {
    case "jpeg":
      return "jpg";
    case "webp":
      return "webp";
    case "png":
      return "png";
  }
}

function splitOriginalName(originalName: string): { stem: string; extension: string } {
  const segments = originalName.split(/[\\/]/);
  const baseName = segments[segments.length - 1] ?? "";
  const lastDot = baseName.lastIndexOf(".");
  if (lastDot > 0 && lastDot < baseName.length - 1) {
    return { stem: baseName.slice(0, lastDot), extension: baseName.slice(lastDot + 1) };
  }
  return { stem: baseName, extension: "" };
}

function sanitizeStem(rawStem: string): string {
  const cleaned = rawStem
    .replace(RESERVED_CHARACTERS, "")
    .trim()
    .replace(TRAILING_DOTS_AND_SPACES, "");
  const capped = Array.from(cleaned).slice(0, MAX_STEM_LENGTH).join("");
  const trimmed = capped.replace(/^[\s]+/, "").replace(TRAILING_DOTS_AND_SPACES, "");
  return trimmed.length > 0 ? trimmed : FALLBACK_STEM;
}

function sanitizeExtension(rawExtension: string): string {
  return rawExtension.replace(RESERVED_CHARACTERS, "").trim();
}

/**
 * Computes output names for finished items in queue order. Collisions are
 * detected case-insensitively across both compressed and kept names.
 */
export function assignOutputNames(items: readonly OutputNameInput[]): string[] {
  const used = new Set<string>();
  const names: string[] = [];

  for (const item of items) {
    const { stem, extension } = splitOriginalName(item.originalName);
    const safeStem = sanitizeStem(stem);

    const base = item.keptOriginal ? safeStem : `${safeStem}_compressed`;
    const ext = item.keptOriginal
      ? sanitizeExtension(extension)
      : extensionForFormat(item.outputFormat);

    const build = (suffix: string): string =>
      ext.length > 0 ? `${base}${suffix}.${ext}` : `${base}${suffix}`;

    let suffix = "";
    let counter = 2;
    let candidate = build(suffix);
    while (used.has(candidate.toLowerCase())) {
      suffix = `-${counter}`;
      counter += 1;
      candidate = build(suffix);
    }
    used.add(candidate.toLowerCase());
    names.push(candidate);
  }

  return names;
}
