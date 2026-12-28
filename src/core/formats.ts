// Content-based format detection and header parsing (D5): dimensions,
// orientation, alpha hints, and animation markers without decoding pixels.
import type { InputFormat } from "./types";

export type HeaderErrorCode = "unsupported-format" | "invalid-header";

export type ImageHeader = {
  format: InputFormat;
  width: number;
  height: number;
  /** EXIF orientation 1-8; 1 means upright or no orientation metadata. */
  orientation: number;
  /** Header hint only; pixels are scanned for alpha in the worker. */
  hasAlpha: boolean | undefined;
  animated: boolean;
};

export type ParseHeaderResult =
  | { ok: true; header: ImageHeader }
  | { ok: false; error: HeaderErrorCode; message: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

function matches(bytes: Uint8Array, offset: number, pattern: readonly number[]): boolean {
  if (offset < 0 || offset + pattern.length > bytes.length) {
    return false;
  }
  for (let i = 0; i < pattern.length; i += 1) {
    if (bytes[offset + i] !== pattern[i]) {
      return false;
    }
  }
  return true;
}

function u16(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint16(offset, littleEndian);
}

function u32(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint32(offset, littleEndian);
}

function u24le(view: DataView, offset: number): number {
  return (
    (view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16)) >>>
    0
  );
}

function invalid(message: string): ParseHeaderResult {
  return { ok: false, error: "invalid-header", message };
}

function okHeader(header: ImageHeader): ParseHeaderResult {
  return { ok: true, header };
}

function isAvif(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || ascii(bytes, 4, 4) !== "ftyp") {
    return false;
  }
  const view = viewOf(bytes);
  const boxSize = u32(view, 0, false);
  if (boxSize < 16) {
    return false;
  }
  const end = Math.min(boxSize, bytes.length);
  for (let offset = 8; offset + 4 <= end; offset += 4) {
    const brand = ascii(bytes, offset, 4);
    if (brand === "avif" || brand === "avis") {
      return true;
    }
  }
  return false;
}

export function detectFormat(bytes: Uint8Array): InputFormat | null {
  if (matches(bytes, 0, JPEG_SIGNATURE)) {
    return "jpeg";
  }
  if (matches(bytes, 0, PNG_SIGNATURE)) {
    return "png";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "webp";
  }
  if (isAvif(bytes)) {
    return "avif";
  }
  return null;
}

export function mimeTypeFor(format: InputFormat): string {
  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "avif":
      return "image/avif";
  }
}

// --- EXIF orientation -------------------------------------------------------

function readTiffOrientation(bytes: Uint8Array, tiffStart: number, end: number): number | null {
  if (tiffStart + 8 > end) {
    return null;
  }
  const view = viewOf(bytes);
  const order = ascii(bytes, tiffStart, 2);
  const little = order === "II";
  if (!little && order !== "MM") {
    return null;
  }
  if (u16(view, tiffStart + 2, little) !== 42) {
    return null;
  }
  const ifdStart = tiffStart + u32(view, tiffStart + 4, little);
  if (ifdStart < tiffStart || ifdStart + 2 > end) {
    return null;
  }
  const count = u16(view, ifdStart, little);
  for (let i = 0; i < count; i += 1) {
    const entry = ifdStart + 2 + i * 12;
    if (entry + 12 > end) {
      return null;
    }
    if (u16(view, entry, little) !== 0x0112) {
      continue;
    }
    const type = u16(view, entry + 2, little);
    const valueCount = u32(view, entry + 4, little);
    if (type !== 3 || valueCount !== 1) {
      return null;
    }
    const orientation = u16(view, entry + 8, little);
    return orientation >= 1 && orientation <= 8 ? orientation : null;
  }
  return null;
}

function readExifOrientation(bytes: Uint8Array, start: number, end: number): number | null {
  if (start + 6 <= end && ascii(bytes, start, 6) === "Exif\u0000\u0000") {
    return readTiffOrientation(bytes, start + 6, end);
  }
  return null;
}

function readExifChunkOrientation(bytes: Uint8Array, start: number, end: number): number | null {
  if (start + 6 <= end && ascii(bytes, start, 6) === "Exif\u0000\u0000") {
    return readTiffOrientation(bytes, start + 6, end);
  }
  return readTiffOrientation(bytes, start, end);
}

// --- JPEG -------------------------------------------------------------------

function isSofMarker(marker: number): boolean {
  return (
    marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
  );
}

function parseJpeg(bytes: Uint8Array): ParseHeaderResult {
  const view = viewOf(bytes);
  const length = bytes.length;
  let offset = 2;
  let orientation = 1;
  let width: number | null = null;
  let height: number | null = null;

  while (offset + 1 < length) {
    if (bytes[offset] !== 0xff) {
      return invalid("Invalid JPEG marker.");
    }
    let markerOffset = offset + 1;
    while (markerOffset < length && bytes[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= length) {
      return invalid("Truncated JPEG marker.");
    }
    const marker = bytes[markerOffset] ?? 0;
    offset = markerOffset + 1;

    if (marker === 0xda || marker === 0xd9) {
      break;
    }
    if (marker === 0x00) {
      return invalid("Invalid JPEG marker.");
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > length) {
      return invalid("Truncated JPEG segment.");
    }
    const segmentLength = u16(view, offset, false);
    if (segmentLength < 2) {
      return invalid("Invalid JPEG segment length.");
    }
    const segmentEnd = offset + segmentLength;
    if (segmentEnd > length) {
      return invalid("Truncated JPEG segment.");
    }
    const dataStart = offset + 2;

    if (isSofMarker(marker)) {
      if (width === null || height === null) {
        if (segmentLength < 8) {
          return invalid("Invalid JPEG frame header.");
        }
        height = u16(view, dataStart + 1, false);
        width = u16(view, dataStart + 3, false);
        if (width === 0 || height === 0) {
          return invalid("Invalid JPEG dimensions.");
        }
      }
    } else if (marker === 0xe1) {
      const parsed = readExifOrientation(bytes, dataStart, segmentEnd);
      if (parsed !== null) {
        orientation = parsed;
      }
    }
    offset = segmentEnd;
  }

  if (width === null || height === null) {
    return invalid("JPEG dimensions not found.");
  }
  return okHeader({ format: "jpeg", width, height, orientation, hasAlpha: false, animated: false });
}

// --- PNG --------------------------------------------------------------------

function isValidPngColorType(colorType: number): boolean {
  return colorType === 0 || colorType === 2 || colorType === 3 || colorType === 4 || colorType === 6;
}

function isValidPngBitDepth(bitDepth: number, colorType: number): boolean {
  if (colorType === 0) {
    return bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8 || bitDepth === 16;
  }
  if (colorType === 3) {
    return bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8;
  }
  return bitDepth === 8 || bitDepth === 16;
}

function parsePng(bytes: Uint8Array): ParseHeaderResult {
  const view = viewOf(bytes);
  const length = bytes.length;
  if (length < 33) {
    return invalid("Truncated PNG header.");
  }
  if (ascii(bytes, 12, 4) !== "IHDR" || u32(view, 8, false) !== 13) {
    return invalid("Invalid PNG IHDR chunk.");
  }
  const width = u32(view, 16, false);
  const height = u32(view, 20, false);
  if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) {
    return invalid("Invalid PNG dimensions.");
  }
  const bitDepth = bytes[24] ?? 0;
  const colorType = bytes[25] ?? 0;
  if (!isValidPngColorType(colorType) || !isValidPngBitDepth(bitDepth, colorType)) {
    return invalid("Invalid PNG color type or bit depth.");
  }

  let hasAlpha = colorType === 4 || colorType === 6;
  let animated = false;
  let orientation = 1;
  let sawIdat = false;

  let offset = 8;
  while (offset + 8 <= length) {
    const chunkLength = u32(view, offset, false);
    const type = ascii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLength;
    if (dataEnd + 4 > length) {
      return invalid("Truncated PNG chunk.");
    }
    if (type === "tRNS") {
      hasAlpha = true;
    } else if (type === "acTL") {
      animated = true;
    } else if (type === "eXIf") {
      const parsed = readTiffOrientation(bytes, dataStart, dataEnd);
      if (parsed !== null) {
        orientation = parsed;
      }
    } else if (type === "IDAT") {
      sawIdat = true;
      break;
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!sawIdat) {
    return invalid("PNG image data not found.");
  }
  return okHeader({ format: "png", width, height, orientation, hasAlpha, animated });
}

// --- WebP -------------------------------------------------------------------

function webpVp8ChunkOk(bytes: Uint8Array, dataStart: number): boolean {
  return (
    ((bytes[dataStart] ?? 1) & 1) === 0 &&
    bytes[dataStart + 3] === 0x9d &&
    bytes[dataStart + 4] === 0x01 &&
    bytes[dataStart + 5] === 0x2a
  );
}

function parseWebp(bytes: Uint8Array): ParseHeaderResult {
  const view = viewOf(bytes);
  const length = bytes.length;
  if (length < 20) {
    return invalid("Truncated WebP file.");
  }
  const riffEnd = 8 + u32(view, 4, true);
  if (riffEnd > length) {
    return invalid("Truncated WebP file.");
  }

  let width = 0;
  let height = 0;
  let hasAlpha = false;
  let animated = false;
  let orientation = 1;
  let sawImageData = false;

  let offset = 12;
  while (offset + 8 <= riffEnd) {
    const fourcc = ascii(bytes, offset, 4);
    const chunkSize = u32(view, offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > riffEnd) {
      return invalid("Truncated WebP chunk.");
    }

    if (fourcc === "VP8X") {
      if (chunkSize < 10) {
        return invalid("Invalid WebP VP8X chunk.");
      }
      const flags = bytes[dataStart] ?? 0;
      hasAlpha = (flags & 0x10) !== 0;
      animated = (flags & 0x02) !== 0;
      width = u24le(view, dataStart + 4) + 1;
      height = u24le(view, dataStart + 7) + 1;
    } else if (fourcc === "VP8 ") {
      if (chunkSize < 10 || !webpVp8ChunkOk(bytes, dataStart)) {
        return invalid("Invalid WebP VP8 chunk.");
      }
      if (width === 0 || height === 0) {
        width = u16(view, dataStart + 6, true) & 0x3fff;
        height = u16(view, dataStart + 8, true) & 0x3fff;
      }
      sawImageData = true;
    } else if (fourcc === "VP8L") {
      if (chunkSize < 5 || bytes[dataStart] !== 0x2f) {
        return invalid("Invalid WebP VP8L chunk.");
      }
      const bits = u32(view, dataStart + 1, true);
      if (width === 0 || height === 0) {
        width = (bits & 0x3fff) + 1;
        height = ((bits >>> 14) & 0x3fff) + 1;
      }
      if (((bits >>> 28) & 1) === 1) {
        hasAlpha = true;
      }
      sawImageData = true;
    } else if (fourcc === "ANIM" || fourcc === "ANMF") {
      animated = true;
      if (fourcc === "ANMF") {
        sawImageData = true;
      }
    } else if (fourcc === "ALPH") {
      hasAlpha = true;
    } else if (fourcc === "EXIF") {
      const parsed = readExifChunkOrientation(bytes, dataStart, dataEnd);
      if (parsed !== null) {
        orientation = parsed;
      }
    }
    offset = dataEnd + (chunkSize & 1);
  }

  if (width <= 0 || height <= 0 || !sawImageData) {
    return invalid("WebP dimensions not found.");
  }
  return okHeader({ format: "webp", width, height, orientation, hasAlpha, animated });
}

// --- AVIF -------------------------------------------------------------------

type Box = { type: string; dataStart: number; end: number };

function readBoxes(bytes: Uint8Array, start: number, end: number): Box[] | null {
  const view = viewOf(bytes);
  const boxes: Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = u32(view, offset, false);
    const type = ascii(bytes, offset + 4, 4);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) {
        return null;
      }
      const high = u32(view, offset + 8, false);
      const low = u32(view, offset + 12, false);
      if (high !== 0) {
        return null;
      }
      size = low;
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize) {
      return null;
    }
    const boxEnd = offset + size;
    if (boxEnd > end) {
      return null;
    }
    boxes.push({ type, dataStart: offset + headerSize, end: boxEnd });
    offset = boxEnd;
  }
  return offset === end ? boxes : null;
}

function parseAvif(bytes: Uint8Array): ParseHeaderResult {
  const view = viewOf(bytes);
  const top = readBoxes(bytes, 0, bytes.length);
  if (!top) {
    return invalid("Invalid AVIF box structure.");
  }
  const ftyp = top.find((box) => box.type === "ftyp");
  if (!ftyp || ftyp.end - ftyp.dataStart < 8) {
    return invalid("AVIF is missing its ftyp box.");
  }

  let sawAvifBrand = false;
  let animated = false;
  const major = ascii(bytes, ftyp.dataStart, 4);
  if (major === "avif") {
    sawAvifBrand = true;
  } else if (major === "avis") {
    sawAvifBrand = true;
    animated = true;
  }
  for (let offset = ftyp.dataStart + 8; offset + 4 <= ftyp.end; offset += 4) {
    const brand = ascii(bytes, offset, 4);
    if (brand === "avif") {
      sawAvifBrand = true;
    } else if (brand === "avis") {
      sawAvifBrand = true;
      animated = true;
    }
  }
  if (!sawAvifBrand) {
    return { ok: false, error: "unsupported-format", message: "Unsupported image format." };
  }

  let width = 0;
  let height = 0;
  const meta = top.find((box) => box.type === "meta");
  if (meta) {
    if (meta.dataStart + 4 > meta.end) {
      return invalid("Invalid AVIF meta box.");
    }
    const metaChildren = readBoxes(bytes, meta.dataStart + 4, meta.end);
    if (!metaChildren) {
      return invalid("Invalid AVIF meta box.");
    }
    const iprp = metaChildren.find((box) => box.type === "iprp");
    if (iprp) {
      const iprpChildren = readBoxes(bytes, iprp.dataStart, iprp.end);
      if (!iprpChildren) {
        return invalid("Invalid AVIF iprp box.");
      }
      const ipco = iprpChildren.find((box) => box.type === "ipco");
      if (ipco) {
        const properties = readBoxes(bytes, ipco.dataStart, ipco.end);
        if (!properties) {
          return invalid("Invalid AVIF ipco box.");
        }
        const ispe = properties.find((box) => box.type === "ispe");
        if (ispe) {
          if (ispe.end - ispe.dataStart < 12) {
            return invalid("Invalid AVIF ispe box.");
          }
          width = u32(view, ispe.dataStart + 4, false);
          height = u32(view, ispe.dataStart + 8, false);
        }
      }
    }
  }

  if (width === 0 || height === 0) {
    return invalid("AVIF dimensions not found.");
  }
  return okHeader({
    format: "avif",
    width,
    height,
    orientation: 1,
    hasAlpha: undefined,
    animated,
  });
}

export function parseImageHeader(bytes: Uint8Array): ParseHeaderResult {
  const format = detectFormat(bytes);
  if (!format) {
    return { ok: false, error: "unsupported-format", message: "Unsupported image format." };
  }
  switch (format) {
    case "jpeg":
      return parseJpeg(bytes);
    case "png":
      return parsePng(bytes);
    case "webp":
      return parseWebp(bytes);
    case "avif":
      return parseAvif(bytes);
  }
}
