// D6/D7 compression pipeline. Decoding, encoding, and canvas work happen only
// inside the worker. Returns typed outcomes; one failed image never throws a
// string at the caller.
import decodeJpeg from "@jsquash/jpeg/decode";
import encodeJpeg from "@jsquash/jpeg/encode";
// Use the single-threaded OxiPNG codec directly: the package's default entry
// pulls in the threaded build (needs COOP/COEP, which FitPix does not use) and
// stalls Turbopack's worker bundling.
import initOxipng, {
  optimise as optimisePngBytes,
  optimise_raw as optimisePngPixels,
} from "@jsquash/oxipng/codec/pkg/squoosh_oxipng.js";
import decodeWebp from "@jsquash/webp/decode";
import encodeWebp from "@jsquash/webp/encode";
import { cssRgb, parseHexColor, type RgbColor } from "@/core/color";
import {
  metadataBudget,
  nextResizeScale,
  resolveOutputFormat,
  scaleDimensions,
  displayedDimensions,
} from "@/core/compression-plan";
import { MAX_ENCODE_ATTEMPTS, MAX_RESIZE_ROUNDS, OXIPNG_LEVEL } from "@/core/config";
import { mimeTypeFor, parseImageHeader } from "@/core/formats";
import {
  copyJpegMetadata,
  hasJpegMetadata,
  hasPngMetadata,
  hasWebpMetadata,
  insertJpegMetadata,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
} from "@/core/metadata";
import { resolveMinQuality, searchQuality } from "@/core/quality-search";
import type { InputFormat, LossyFormat, OutputFormat, Settings } from "@/core/types";
import type { WorkerErrorCode } from "./protocol";

export const NOTE_METADATA_REMOVED = "Metadata was removed.";
export const NOTE_CONVERTED_TO_WEBP = "Converted to WebP to reach the target.";
export const NOTE_RESIZED = "Resized to reach the target.";

export type CompressProgress = {
  attempt: number;
  maxAttempts: number;
  bytes: number;
  quality: number;
};

export type CompressOutcome =
  | {
      kind: "done";
      blob: Blob;
      format: OutputFormat;
      bytes: number;
      width: number;
      height: number;
      notes: string[];
      keptOriginal: boolean;
    }
  | { kind: "unreachable"; smallestBytes: number; format: OutputFormat }
  | { kind: "attention"; reason: "background-required" }
  | { kind: "error"; code: WorkerErrorCode; message: string };

class PipelineError extends Error {
  readonly code: WorkerErrorCode;

  constructor(code: WorkerErrorCode, message: string) {
    super(message);
    this.name = "PipelineError";
    this.code = code;
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function blobOf(bytes: Uint8Array, type: string): Blob {
  return new Blob([toArrayBuffer(bytes)], { type });
}

function hasOffscreenCanvas(): boolean {
  return typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function";
}

function hasMetadata(format: InputFormat, bytes: Uint8Array): boolean {
  switch (format) {
    case "jpeg":
      return hasJpegMetadata(bytes);
    case "png":
      return hasPngMetadata(bytes);
    case "webp":
      return hasWebpMetadata(bytes);
    case "avif":
      return false;
  }
}

function stripForKeep(
  format: InputFormat,
  bytes: Uint8Array,
  orientation: number,
): { bytes: Uint8Array; removed: boolean } {
  switch (format) {
    case "jpeg":
      return orientation >= 2 && orientation <= 8
        ? stripJpegMetadata(bytes, { keepOrientation: orientation })
        : stripJpegMetadata(bytes);
    case "png":
      return stripPngMetadata(bytes);
    case "webp":
      return stripWebpMetadata(bytes);
    case "avif":
      return { bytes, removed: false };
  }
}

function imageDataHasAlpha(image: ImageData): boolean {
  const data = image.data;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 255) < 255) {
      return true;
    }
  }
  return false;
}

function drawImageData(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  background: RgbColor | null,
): ImageData {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new PipelineError("decode-failed", "Offscreen 2D canvas is not available in this worker.");
  }
  if (background !== null) {
    context.fillStyle = cssRgb(background);
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

let oxipngReady: Promise<void> | null = null;

async function ensureOxipng(): Promise<void> {
  if (oxipngReady === null) {
    oxipngReady = initOxipng().then(() => undefined);
  }
  await oxipngReady;
}

function flattenImageData(source: ImageData, background: RgbColor | null): ImageData {
  if (background === null) {
    return source;
  }
  const data = new Uint8ClampedArray(source.data);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = (data[i + 3] ?? 255) / 255;
    if (alpha >= 1) {
      continue;
    }
    data[i] = Math.round((data[i] ?? 0) * alpha + background.r * (1 - alpha));
    data[i + 1] = Math.round((data[i + 1] ?? 0) * alpha + background.g * (1 - alpha));
    data[i + 2] = Math.round((data[i + 2] ?? 0) * alpha + background.b * (1 - alpha));
    data[i + 3] = 255;
  }
  return new ImageData(data, source.width, source.height);
}

function resampleImageData(source: ImageData, width: number, height: number): ImageData {
  const out = new ImageData(width, height);
  const sw = source.width;
  const sh = source.height;
  const src = source.data;
  const dst = out.data;
  for (let y = 0; y < height; y += 1) {
    const sy = ((y + 0.5) * sh) / height - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < width; x += 1) {
      const sx = ((x + 0.5) * sw) / width - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        const top = (src[i00 + c] ?? 0) * (1 - fx) + (src[i10 + c] ?? 0) * fx;
        const bottom = (src[i01 + c] ?? 0) * (1 - fx) + (src[i11 + c] ?? 0) * fx;
        dst[o + c] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }
  return out;
}

export async function encodePngBytes(source: ArrayBuffer | ImageData): Promise<Uint8Array> {
  try {
    await ensureOxipng();
    const optimised =
      source instanceof ImageData
        ? optimisePngPixels(
            source.data,
            source.width,
            source.height,
            OXIPNG_LEVEL,
            false,
            false,
          )
        : optimisePngBytes(new Uint8Array(source), OXIPNG_LEVEL, false, false);
    return new Uint8Array(optimised);
  } catch (error: unknown) {
    throw new PipelineError(
      "encode-failed",
      error instanceof Error && error.message
        ? error.message
        : "PNG encoding failed in this browser.",
    );
  }
}

async function encodeLossy(image: ImageData, format: LossyFormat, quality: number): Promise<ArrayBuffer> {
  try {
    return format === "jpeg"
      ? await encodeJpeg(image, { quality })
      : await encodeWebp(image, { quality });
  } catch (error: unknown) {
    throw new PipelineError(
      "encode-failed",
      error instanceof Error && error.message
        ? error.message
        : "Encoding failed in this browser.",
    );
  }
}

type LossySearchOutcome =
  | { ok: true; buffer: ArrayBuffer; quality: number; attempts: number }
  | { ok: false; smallestBytes: number; attempts: number };

async function runLossySearch(
  image: ImageData,
  format: LossyFormat,
  budgetBytes: number,
  minQuality: number,
  onProgress?: (progress: CompressProgress) => void,
): Promise<LossySearchOutcome> {
  let attempt = 0;
  const result = await searchQuality<ArrayBuffer>({
    targetBytes: budgetBytes,
    minQuality,
    encode: async (quality) => {
      const buffer = await encodeLossy(image, format, quality);
      attempt += 1;
      onProgress?.({
        attempt,
        maxAttempts: MAX_ENCODE_ATTEMPTS,
        bytes: buffer.byteLength,
        quality,
      });
      return { value: buffer, bytes: buffer.byteLength };
    },
  });
  if (result.ok) {
    return { ok: true, buffer: result.value, quality: result.quality, attempts: result.attempts };
  }
  return { ok: false, smallestBytes: result.smallestBytes, attempts: result.attempts };
}

export async function compressImage(
  file: Blob,
  settings: Settings,
  onProgress?: (progress: CompressProgress) => void,
): Promise<CompressOutcome> {
  let inputBytes: Uint8Array;
  try {
    inputBytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { kind: "error", code: "decode-failed", message: "The image file could not be read." };
  }

  const parsed = parseImageHeader(inputBytes);
  if (!parsed.ok) {
    return parsed.error === "unsupported-format"
      ? { kind: "error", code: "unsupported-format", message: parsed.message }
      : { kind: "error", code: "decode-failed", message: parsed.message };
  }
  const header = parsed.header;
  if (header.animated) {
    return { kind: "error", code: "animated", message: "Animated images are not supported." };
  }
  if (!Number.isSafeInteger(settings.targetBytes) || settings.targetBytes <= 0) {
    return { kind: "error", code: "unknown", message: "Enter a target size larger than zero bytes." };
  }

  const inputFormat = header.format;
  const outputFormat = resolveOutputFormat(inputFormat, settings.format);
  const display = displayedDimensions(header.width, header.height, header.orientation);
  const targetBytes = settings.targetBytes;
  const notes: string[] = [];
  const originalHasMetadata = hasMetadata(inputFormat, inputBytes);

  // D6 step 1: keep the original bytes when they already fit and the format
  // does not change. With stripMetadata, strip blocks without re-encoding.
  if (outputFormat === inputFormat && inputBytes.byteLength <= targetBytes) {
    let outBytes = inputBytes;
    if (settings.stripMetadata) {
      const stripped = stripForKeep(inputFormat, inputBytes, header.orientation);
      outBytes = stripped.bytes;
      if (stripped.removed) {
        notes.push(NOTE_METADATA_REMOVED);
      }
    }
    if (outBytes.byteLength <= targetBytes) {
      return {
        kind: "done",
        blob: outBytes === inputBytes ? file : blobOf(outBytes, mimeTypeFor(outputFormat)),
        format: outputFormat,
        bytes: outBytes.byteLength,
        width: display.width,
        height: display.height,
        notes,
        keptOriginal: true,
      };
    }
  }

  const openBitmaps: ImageBitmap[] = [];
  type DecodedImage = { imageData: ImageData; bitmap: ImageBitmap | null };
  let decodedPromise: Promise<DecodedImage> | null = null;

  const decodeFull = (): Promise<DecodedImage> => {
    if (decodedPromise !== null) {
      return decodedPromise;
    }
    decodedPromise = (async (): Promise<DecodedImage> => {
      const decodeFailed = (): PipelineError =>
        new PipelineError(
          "decode-failed",
          "This image could not be decoded. It may be corrupt or use a format this browser cannot read.",
        );
      if (hasOffscreenCanvas()) {
        try {
          const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
          openBitmaps.push(bitmap);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext("2d");
          if (!context) {
            throw new PipelineError(
              "decode-failed",
              "Offscreen 2D canvas is not available in this worker.",
            );
          }
          context.drawImage(bitmap, 0, 0);
          return {
            imageData: context.getImageData(0, 0, bitmap.width, bitmap.height),
            bitmap,
          };
        } catch (error: unknown) {
          if (error instanceof PipelineError) {
            throw error;
          }
          throw decodeFailed();
        }
      }
      // Browsers without OffscreenCanvas fall back to the jSquash WASM decoders
      // for JPEG and WebP. PNG and AVIF still require the canvas decode path.
      try {
        if (header.format === "jpeg") {
          return { imageData: await decodeJpeg(toArrayBuffer(inputBytes)), bitmap: null };
        }
        if (header.format === "webp") {
          return { imageData: await decodeWebp(toArrayBuffer(inputBytes)), bitmap: null };
        }
        throw new PipelineError(
          "decode-failed",
          "This browser cannot decode this image format in a worker.",
        );
      } catch (error: unknown) {
        if (error instanceof PipelineError) {
          throw error;
        }
        throw decodeFailed();
      }
    })();
    return decodedPromise;
  };

  const renderAt = async (
    width: number,
    height: number,
    background: RgbColor | null,
  ): Promise<ImageData> => {
    const decoded = await decodeFull();
    if (decoded.bitmap !== null) {
      return drawImageData(decoded.bitmap, width, height, background);
    }
    const base =
      decoded.imageData.width === width && decoded.imageData.height === height
        ? decoded.imageData
        : resampleImageData(decoded.imageData, width, height);
    return flattenImageData(base, background);
  };

  const doneOutcome = (
    bytes: Uint8Array,
    format: OutputFormat,
    width: number,
    height: number,
    outNotes: string[],
    keptOriginal: boolean,
  ): CompressOutcome => ({
    kind: "done",
    blob: blobOf(bytes, mimeTypeFor(format)),
    format,
    bytes: bytes.byteLength,
    width,
    height,
    notes: [...outNotes],
    keptOriginal,
  });

  const pngResizeRounds = async (
    initialSmallest: number,
    startWidth: number,
    startHeight: number,
  ): Promise<CompressOutcome> => {
    let currentSmallest = initialSmallest;
    let smallestSeen = initialSmallest;
    let width = startWidth;
    let height = startHeight;
    for (let round = 0; round < MAX_RESIZE_ROUNDS; round += 1) {
      const scale = nextResizeScale(targetBytes, currentSmallest);
      const next = scaleDimensions(width, height, scale);
      if (next.width === width && next.height === height) {
        break;
      }
      const resized = await renderAt(next.width, next.height, null);
      const encoded = await encodePngBytes(resized);
      width = next.width;
      height = next.height;
      if (encoded.byteLength <= targetBytes) {
        return doneOutcome(encoded, "png", width, height, [...notes, NOTE_RESIZED], false);
      }
      currentSmallest = encoded.byteLength;
      if (encoded.byteLength < smallestSeen) {
        smallestSeen = encoded.byteLength;
      }
    }
    return { kind: "unreachable", smallestBytes: smallestSeen, format: "png" };
  };

  const compressLossy = async (format: LossyFormat): Promise<CompressOutcome> => {
    const background: RgbColor | null =
      format === "jpeg" && settings.background !== undefined
        ? parseHexColor(settings.background)
        : null;
    const flattenTo: RgbColor | null = format === "jpeg" ? background : null;
    let image = await renderAt(display.width, display.height, flattenTo);

    if (format === "jpeg" && background === null && imageDataHasAlpha(image)) {
      return { kind: "attention", reason: "background-required" };
    }

    let metadataSegment: Uint8Array | null = null;
    if (inputFormat === "jpeg" && format === "jpeg") {
      if (settings.stripMetadata) {
        if (originalHasMetadata) {
          notes.push(NOTE_METADATA_REMOVED);
        }
      } else {
        const copy = copyJpegMetadata(inputBytes, {
          width: display.width,
          height: display.height,
        });
        for (const note of copy.notes) {
          if (!notes.includes(note)) {
            notes.push(note);
          }
        }
        metadataSegment = copy.app1;
      }
    } else if (originalHasMetadata) {
      notes.push(NOTE_METADATA_REMOVED);
    }

    const budget = metadataBudget(targetBytes, metadataSegment ? metadataSegment.byteLength : 0);
    const keepMetadata = budget.keepMetadata;
    if (metadataSegment !== null && !keepMetadata) {
      const dropped = "Metadata could not be kept and was removed.";
      if (!notes.includes(dropped)) {
        notes.push(dropped);
      }
      metadataSegment = null;
    }

    const minQuality = resolveMinQuality(format, settings.minQuality);
    let width = display.width;
    let height = display.height;
    let smallestSeen = Number.POSITIVE_INFINITY;

    for (let round = 0; ; round += 1) {
      const search = await runLossySearch(
        image,
        format,
        budget.budgetBytes,
        minQuality,
        onProgress,
      );

      if (search.ok) {
        let finalBytes: Uint8Array = new Uint8Array(search.buffer);
        let finalNotes = notes;
        if (keepMetadata && format === "jpeg" && metadataSegment !== null) {
          const finalCopy = copyJpegMetadata(inputBytes, { width, height });
          const finalSegment = finalCopy.app1 ?? metadataSegment;
          const withMeta = insertJpegMetadata(finalBytes, finalSegment);
          if (withMeta.byteLength <= targetBytes) {
            finalBytes = withMeta;
          } else {
            finalNotes = [...notes, "Metadata could not be kept and was removed."];
          }
        }
        if (round > 0) {
          finalNotes = [...finalNotes, NOTE_RESIZED];
        }
        return doneOutcome(finalBytes, format, width, height, finalNotes, false);
      }

      const totalSmallest =
        search.smallestBytes + (keepMetadata && metadataSegment ? metadataSegment.byteLength : 0);
      if (totalSmallest < smallestSeen) {
        smallestSeen = totalSmallest;
      }
      if (!settings.allowResize || round >= MAX_RESIZE_ROUNDS) {
        break;
      }
      const scale = nextResizeScale(budget.budgetBytes, search.smallestBytes);
      const next = scaleDimensions(width, height, scale);
      if (next.width === width && next.height === height) {
        break;
      }
      width = next.width;
      height = next.height;
      image = await renderAt(width, height, flattenTo);
    }

    return {
      kind: "unreachable",
      smallestBytes: Number.isFinite(smallestSeen) ? smallestSeen : targetBytes + 1,
      format,
    };
  };

  try {
    if (outputFormat === "png") {
      if (inputFormat === "png") {
        const optimized = await encodePngBytes(toArrayBuffer(inputBytes));
        const stripped = stripPngMetadata(optimized);
        const strippedBytes = stripped.bytes;
        const metadataNoteNeeded = originalHasMetadata || stripped.removed;

        if (strippedBytes.byteLength <= targetBytes) {
          if (metadataNoteNeeded) {
            notes.push(NOTE_METADATA_REMOVED);
          }
          return doneOutcome(strippedBytes, "png", display.width, display.height, notes, false);
        }
        if (settings.format === "png") {
          if (metadataNoteNeeded) {
            notes.push(NOTE_METADATA_REMOVED);
          }
          if (settings.allowResize) {
            return await pngResizeRounds(
              strippedBytes.byteLength,
              display.width,
              display.height,
            );
          }
          return { kind: "unreachable", smallestBytes: strippedBytes.byteLength, format: "png" };
        }
        // Auto PNG fallback: convert to WebP when lossless optimization is not enough.
        notes.push(NOTE_CONVERTED_TO_WEBP);
        return await compressLossy("webp");
      }

      // Converting another format to PNG is lossless and may be unreachable.
      const full = await renderAt(display.width, display.height, null);
      const encoded = await encodePngBytes(full);
      if (originalHasMetadata) {
        notes.push(NOTE_METADATA_REMOVED);
      }
      if (encoded.byteLength <= targetBytes) {
        return doneOutcome(encoded, "png", display.width, display.height, notes, false);
      }
      if (settings.allowResize) {
        return await pngResizeRounds(encoded.byteLength, display.width, display.height);
      }
      return { kind: "unreachable", smallestBytes: encoded.byteLength, format: "png" };
    }

    return await compressLossy(outputFormat);
  } catch (error: unknown) {
    if (error instanceof PipelineError) {
      return { kind: "error", code: error.code, message: error.message };
    }
    return {
      kind: "error",
      code: "unknown",
      message: error instanceof Error && error.message ? error.message : "Image processing failed.",
    };
  } finally {
    for (const bitmap of openBitmaps) {
      bitmap.close();
    }
  }
}
