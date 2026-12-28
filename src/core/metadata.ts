// D7 metadata handling:
// - JPEG to JPEG copies a sanitized EXIF segment: orientation set to 1, pixel
//   dimensions updated, embedded thumbnail dropped.
// - Metadata strip for JPEG, PNG, and WebP removes metadata chunks/segments;
//   JPEG strip can keep an upright orientation tag when pixels are not re-encoded.
// Pure TypeScript: operates on byte arrays only.

export type MetadataStripResult = {
  bytes: Uint8Array;
  removed: boolean;
};

export type JpegMetadataCopyResult = {
  /** APP1 Exif segment including its marker and length bytes, or null. */
  app1: Uint8Array | null;
  notes: string[];
};

export const NOTE_METADATA_DROPPED = "Metadata could not be kept and was removed.";

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
  13: 4, // IFD
};

const TAG_ORIENTATION = 0x0112;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_INTEROP_IFD = 0xa005;
const TAG_PIXEL_X = 0xa002;
const TAG_PIXEL_Y = 0xa003;
const TAG_THUMB_OFFSET = 0x0201;
const TAG_THUMB_LENGTH = 0x0202;

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16be(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, false);
}

function u32be(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false);
}

function u32le(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

function be16Bytes(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, false);
  return out;
}

// --- TIFF parse / sanitize / serialize --------------------------------------

type TiffInlineEntry = {
  kind: "inline";
  tag: number;
  type: number;
  count: number;
  raw: Uint8Array;
};

type TiffDataEntry = {
  kind: "data";
  tag: number;
  type: number;
  count: number;
  data: Uint8Array;
};

type TiffIfdEntry = {
  kind: "ifd";
  tag: number;
  type: number;
  count: number;
  child: TiffIfd;
};

type TiffEntry = TiffInlineEntry | TiffDataEntry | TiffIfdEntry;

type TiffIfd = {
  entries: TiffEntry[];
};

function parseIfd(
  bytes: Uint8Array,
  view: DataView,
  little: boolean,
  offset: number,
  depth: number,
): TiffIfd | null {
  if (depth > 8 || offset < 8 || offset + 2 > bytes.length) {
    return null;
  }
  const count = view.getUint16(offset, little);
  const tableEnd = offset + 2 + count * 12;
  if (tableEnd + 4 > bytes.length) {
    return null;
  }

  const entries: TiffEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    const entryOffset = offset + 2 + i * 12;
    const tag = view.getUint16(entryOffset, little);
    const type = view.getUint16(entryOffset + 2, little);
    const valueCount = view.getUint32(entryOffset + 4, little);
    const typeSize = TIFF_TYPE_SIZES[type];
    if (typeSize === undefined) {
      continue;
    }

    const isIfdPointer =
      tag === TAG_EXIF_IFD || tag === TAG_GPS_IFD || tag === TAG_INTEROP_IFD;
    if (isIfdPointer && valueCount === 1 && (type === 4 || type === 13)) {
      const childOffset = view.getUint32(entryOffset + 8, little);
      const child = parseIfd(bytes, view, little, childOffset, depth + 1);
      if (!child) {
        return null;
      }
      entries.push({ kind: "ifd", tag, type, count: valueCount, child });
      continue;
    }

    const byteLength = typeSize * valueCount;
    if (!Number.isSafeInteger(byteLength)) {
      return null;
    }
    if (byteLength > 4) {
      const dataOffset = view.getUint32(entryOffset + 8, little);
      if (dataOffset + byteLength > bytes.length) {
        return null;
      }
      entries.push({
        kind: "data",
        tag,
        type,
        count: valueCount,
        data: bytes.slice(dataOffset, dataOffset + byteLength),
      });
    } else {
      entries.push({
        kind: "inline",
        tag,
        type,
        count: valueCount,
        raw: bytes.slice(entryOffset + 8, entryOffset + 12),
      });
    }
  }
  return { entries };
}

function parseTiff(bytes: Uint8Array): { little: boolean; ifd0: TiffIfd } | null {
  if (bytes.length < 8) {
    return null;
  }
  const order = ascii(bytes, 0, 2);
  let little: boolean;
  if (order === "II") {
    little = true;
  } else if (order === "MM") {
    little = false;
  } else {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(2, little) !== 42) {
    return null;
  }
  const ifd0 = parseIfd(bytes, view, little, view.getUint32(4, little), 0);
  if (!ifd0) {
    return null;
  }
  return { little, ifd0 };
}

function inlineShort(value: number, little: boolean): Uint8Array {
  const raw = new Uint8Array(4);
  new DataView(raw.buffer).setUint16(0, value, little);
  return raw;
}

function inlineLong(value: number, little: boolean): Uint8Array {
  const raw = new Uint8Array(4);
  new DataView(raw.buffer).setUint32(0, value >>> 0, little);
  return raw;
}

function sanitizeExifIfd(ifd: TiffIfd, width: number, height: number, little: boolean): TiffIfd {
  const entries: TiffEntry[] = [];
  let sawX = false;
  let sawY = false;

  for (const entry of ifd.entries) {
    if (entry.tag === TAG_THUMB_OFFSET || entry.tag === TAG_THUMB_LENGTH) {
      continue;
    }
    if (entry.tag === TAG_PIXEL_X) {
      entries.push({ kind: "inline", tag: TAG_PIXEL_X, type: 4, count: 1, raw: inlineLong(width, little) });
      sawX = true;
    } else if (entry.tag === TAG_PIXEL_Y) {
      entries.push({ kind: "inline", tag: TAG_PIXEL_Y, type: 4, count: 1, raw: inlineLong(height, little) });
      sawY = true;
    } else if (entry.kind === "ifd" && entry.tag === TAG_INTEROP_IFD) {
      entries.push(entry);
    } else if (entry.kind !== "ifd") {
      entries.push(entry);
    }
  }

  if (!sawX) {
    entries.push({ kind: "inline", tag: TAG_PIXEL_X, type: 4, count: 1, raw: inlineLong(width, little) });
  }
  if (!sawY) {
    entries.push({ kind: "inline", tag: TAG_PIXEL_Y, type: 4, count: 1, raw: inlineLong(height, little) });
  }
  return { entries };
}

function sanitizeTiff(parsed: { little: boolean; ifd0: TiffIfd }, width: number, height: number): TiffIfd {
  const { little, ifd0 } = parsed;
  const entries: TiffEntry[] = [];
  let sawOrientation = false;
  let sawExifIfd = false;

  for (const entry of ifd0.entries) {
    if (entry.tag === TAG_THUMB_OFFSET || entry.tag === TAG_THUMB_LENGTH) {
      continue;
    }
    if (entry.tag === TAG_ORIENTATION) {
      entries.push({
        kind: "inline",
        tag: TAG_ORIENTATION,
        type: 3,
        count: 1,
        raw: inlineShort(1, little),
      });
      sawOrientation = true;
    } else if (entry.kind === "ifd" && entry.tag === TAG_EXIF_IFD) {
      entries.push({
        kind: "ifd",
        tag: TAG_EXIF_IFD,
        type: 4,
        count: 1,
        child: sanitizeExifIfd(entry.child, width, height, little),
      });
      sawExifIfd = true;
    } else if (entry.kind === "ifd" && entry.tag === TAG_GPS_IFD) {
      entries.push(entry);
    } else if (entry.kind !== "ifd") {
      entries.push(entry);
    }
  }

  if (!sawOrientation) {
    entries.push({
      kind: "inline",
      tag: TAG_ORIENTATION,
      type: 3,
      count: 1,
      raw: inlineShort(1, little),
    });
  }
  if (!sawExifIfd) {
    entries.push({
      kind: "ifd",
      tag: TAG_EXIF_IFD,
      type: 4,
      count: 1,
      child: sanitizeExifIfd({ entries: [] }, width, height, little),
    });
  }
  return { entries };
}

function serializeTiff(little: boolean, ifd0: TiffIfd): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const append = (bytes: Uint8Array): number => {
    const offset = length;
    chunks.push(bytes);
    length += bytes.length;
    return offset;
  };

  const header = new Uint8Array(8);
  append(header);

  const writeIfd = (ifd: TiffIfd): number => {
    const entries = [...ifd.entries].sort((a, b) => a.tag - b.tag);
    const table = new Uint8Array(2 + entries.length * 12 + 4);
    const view = new DataView(table.buffer);
    const offset = append(table);
    view.setUint16(0, entries.length, little);

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) {
        continue;
      }
      const base = 2 + i * 12;
      view.setUint16(base, entry.tag, little);
      view.setUint16(base + 2, entry.kind === "ifd" ? 4 : entry.type, little);
      view.setUint32(base + 4, entry.count, little);
      if (entry.kind === "inline") {
        table.set(entry.raw.subarray(0, 4), base + 8);
      } else if (entry.kind === "data") {
        const dataOffset = append(entry.data);
        view.setUint32(base + 8, dataOffset, little);
      } else {
        const childOffset = writeIfd(entry.child);
        view.setUint32(base + 8, childOffset, little);
      }
    }
    // Next IFD offset stays 0: the thumbnail IFD is intentionally dropped.
    view.setUint32(2 + entries.length * 12, 0, little);
    return offset;
  };

  const ifd0Offset = writeIfd(ifd0);
  const headerView = new DataView(header.buffer);
  header[0] = little ? 0x49 : 0x4d;
  header[1] = little ? 0x49 : 0x4d;
  headerView.setUint16(2, 42, little);
  headerView.setUint32(4, ifd0Offset, little);

  const out = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    out.set(chunk, position);
    position += chunk.length;
  }
  return out;
}

function buildMinimalOrientationTiff(orientation: number): Uint8Array {
  const bytes = new Uint8Array(26);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x49;
  bytes[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, 1, true);
  view.setUint16(10, TAG_ORIENTATION, true);
  view.setUint16(12, 3, true);
  view.setUint32(14, 1, true);
  view.setUint16(18, orientation, true);
  view.setUint32(22, 0, true);
  return bytes;
}

function buildExifApp1(tiff: Uint8Array): Uint8Array | null {
  const payload = concatBytes(new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0]), tiff);
  if (payload.length + 2 > 0xffff) {
    return null;
  }
  return concatBytes(new Uint8Array([0xff, 0xe1]), be16Bytes(payload.length + 2), payload);
}

// --- JPEG -------------------------------------------------------------------

function findJpegExifTiff(jpeg: Uint8Array): Uint8Array | null {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    return null;
  }
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  let offset = 2;
  while (offset + 2 <= jpeg.length) {
    if (jpeg[offset] !== 0xff) {
      return null;
    }
    let markerOffset = offset + 1;
    while (markerOffset < jpeg.length && jpeg[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= jpeg.length) {
      return null;
    }
    const marker = jpeg[markerOffset] ?? 0;
    offset = markerOffset + 1;
    if (marker === 0xda || marker === 0xd9) {
      return null;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > jpeg.length) {
      return null;
    }
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > jpeg.length) {
      return null;
    }
    const dataStart = offset + 2;
    if (
      marker === 0xe1 &&
      segmentLength >= 8 &&
      ascii(jpeg, dataStart, 6) === "Exif\u0000\u0000"
    ) {
      return jpeg.slice(dataStart + 6, offset + segmentLength);
    }
    offset += segmentLength;
  }
  return null;
}

function insertAfterJpegHeader(jpeg: Uint8Array, block: Uint8Array): Uint8Array {
  let insertAt = 2;
  if (jpeg.length >= 6 && jpeg[2] === 0xff && jpeg[3] === 0xe0) {
    const segmentLength = u16be(jpeg, 4);
    if (segmentLength >= 2 && 4 + segmentLength <= jpeg.length) {
      insertAt = 4 + segmentLength;
    }
  }
  return concatBytes(jpeg.slice(0, insertAt), block, jpeg.slice(insertAt));
}

export function copyJpegMetadata(
  original: Uint8Array,
  output: { width: number; height: number },
): JpegMetadataCopyResult {
  const tiff = findJpegExifTiff(original);
  if (!tiff) {
    return { app1: null, notes: [] };
  }
  const parsed = parseTiff(tiff);
  if (!parsed) {
    return { app1: null, notes: [NOTE_METADATA_DROPPED] };
  }
  const sanitized = sanitizeTiff(parsed, output.width, output.height);
  const serialized = serializeTiff(parsed.little, sanitized);
  const app1 = buildExifApp1(serialized);
  if (!app1) {
    return { app1: null, notes: [NOTE_METADATA_DROPPED] };
  }
  return { app1, notes: [] };
}

export function insertJpegMetadata(jpeg: Uint8Array, app1Segment: Uint8Array): Uint8Array {
  return insertAfterJpegHeader(jpeg, app1Segment);
}

function isJpegMetadataMarker(marker: number): boolean {
  if (marker === 0xfe) {
    return true;
  }
  // APP1-APP15 except APP14 (Adobe color transform); keep APP0 (JFIF).
  return marker >= 0xe1 && marker <= 0xef && marker !== 0xee;
}

export function hasJpegMetadata(jpeg: Uint8Array): boolean {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    return false;
  }
  let offset = 2;
  while (offset + 1 < jpeg.length) {
    if (jpeg[offset] !== 0xff) {
      return false;
    }
    let markerOffset = offset + 1;
    while (markerOffset < jpeg.length && jpeg[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= jpeg.length) {
      return false;
    }
    const marker = jpeg[markerOffset] ?? 0;
    if (marker === 0xda || marker === 0xd9) {
      return false;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset = markerOffset + 1;
      continue;
    }
    if (isJpegMetadataMarker(marker)) {
      return true;
    }
    const lengthPos = markerOffset + 1;
    if (lengthPos + 2 > jpeg.length) {
      return false;
    }
    const segmentLength = u16be(jpeg, lengthPos);
    if (segmentLength < 2 || lengthPos + segmentLength > jpeg.length) {
      return false;
    }
    offset = lengthPos + segmentLength;
  }
  return false;
}

export type JpegStripOptions = {
  /**
   * When pixels are not re-encoded, keep only this EXIF orientation (2-8) so
   * the stripped file still displays upright.
   */
  keepOrientation?: number;
};

export function stripJpegMetadata(
  jpeg: Uint8Array,
  options: JpegStripOptions = {},
): MetadataStripResult {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    return { bytes: jpeg.slice(), removed: false };
  }
  const parts: Uint8Array[] = [jpeg.slice(0, 2)];
  let removed = false;
  let offset = 2;
  let tailStart = jpeg.length;

  while (offset + 1 < jpeg.length) {
    if (jpeg[offset] !== 0xff) {
      tailStart = offset;
      break;
    }
    let markerOffset = offset + 1;
    while (markerOffset < jpeg.length && jpeg[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= jpeg.length) {
      tailStart = offset;
      break;
    }
    const marker = jpeg[markerOffset] ?? 0;
    if (marker === 0xda || marker === 0xd9) {
      tailStart = offset;
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(jpeg.slice(offset, markerOffset + 1));
      offset = markerOffset + 1;
      continue;
    }
    const lengthPos = markerOffset + 1;
    if (lengthPos + 2 > jpeg.length) {
      tailStart = offset;
      break;
    }
    const segmentLength = u16be(jpeg, lengthPos);
    const segmentEnd = lengthPos + segmentLength;
    if (segmentLength < 2 || segmentEnd > jpeg.length) {
      tailStart = offset;
      break;
    }
    if (isJpegMetadataMarker(marker)) {
      removed = true;
    } else {
      parts.push(jpeg.slice(offset, segmentEnd));
    }
    offset = segmentEnd;
  }

  if (tailStart < jpeg.length) {
    parts.push(jpeg.slice(tailStart));
  }

  let bytes = concatBytes(...parts);
  const orientation = options.keepOrientation;
  if (orientation !== undefined && Number.isInteger(orientation) && orientation >= 2 && orientation <= 8) {
    const app1 = buildExifApp1(buildMinimalOrientationTiff(orientation));
    if (app1) {
      bytes = insertAfterJpegHeader(bytes, app1);
    }
  }
  return { bytes, removed };
}

// --- PNG --------------------------------------------------------------------

const PNG_METADATA_CHUNKS = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP"]);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) {
    return false;
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return false;
    }
  }
  return true;
}

export function hasPngMetadata(png: Uint8Array): boolean {
  if (!hasPngSignature(png) || png.length < 20) {
    return false;
  }
  let offset = 8;
  while (offset + 12 <= png.length) {
    const chunkLength = u32be(png, offset);
    const total = 12 + chunkLength;
    if (offset + total > png.length) {
      return false;
    }
    if (PNG_METADATA_CHUNKS.has(ascii(png, offset + 4, 4))) {
      return true;
    }
    offset += total;
  }
  return false;
}

export function stripPngMetadata(png: Uint8Array): MetadataStripResult {
  if (!hasPngSignature(png) || png.length < 20) {
    return { bytes: png.slice(), removed: false };
  }
  const parts: Uint8Array[] = [png.slice(0, 8)];
  let removed = false;
  let offset = 8;

  while (offset + 12 <= png.length) {
    const chunkLength = u32be(png, offset);
    const total = 12 + chunkLength;
    if (offset + total > png.length) {
      return { bytes: png.slice(), removed: false };
    }
    const type = ascii(png, offset + 4, 4);
    if (PNG_METADATA_CHUNKS.has(type)) {
      removed = true;
    } else {
      parts.push(png.slice(offset, offset + total));
    }
    offset += total;
    if (type === "IEND") {
      break;
    }
  }
  if (offset < png.length) {
    parts.push(png.slice(offset));
  }
  if (!removed) {
    return { bytes: png.slice(), removed: false };
  }
  return { bytes: concatBytes(...parts), removed: true };
}

// --- WebP -------------------------------------------------------------------

const WEBP_METADATA_CHUNKS = new Set(["EXIF", "XMP ", "ICCP"]);
const WEBP_VP8X_METADATA_FLAGS = 0x20 | 0x08 | 0x04; // ICC | EXIF | XMP

export function hasWebpMetadata(webp: Uint8Array): boolean {
  if (webp.length < 20 || ascii(webp, 0, 4) !== "RIFF" || ascii(webp, 8, 4) !== "WEBP") {
    return false;
  }
  const riffEnd = 8 + u32le(webp, 4);
  if (riffEnd > webp.length) {
    return false;
  }
  let offset = 12;
  while (offset + 8 <= riffEnd) {
    const fourcc = ascii(webp, offset, 4);
    const chunkSize = u32le(webp, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > riffEnd) {
      return false;
    }
    if (WEBP_METADATA_CHUNKS.has(fourcc)) {
      return true;
    }
    if (fourcc === "VP8X" && chunkSize >= 10) {
      const flags = webp[dataStart] ?? 0;
      if ((flags & WEBP_VP8X_METADATA_FLAGS) !== 0) {
        return true;
      }
    }
    offset = dataEnd + (chunkSize & 1);
  }
  return false;
}

export function stripWebpMetadata(webp: Uint8Array): MetadataStripResult {
  if (
    webp.length < 20 ||
    ascii(webp, 0, 4) !== "RIFF" ||
    ascii(webp, 8, 4) !== "WEBP"
  ) {
    return { bytes: webp.slice(), removed: false };
  }
  const riffEnd = 8 + u32le(webp, 4);
  if (riffEnd > webp.length) {
    return { bytes: webp.slice(), removed: false };
  }

  const parts: Uint8Array[] = [];
  let removed = false;
  let offset = 12;
  while (offset + 8 <= riffEnd) {
    const fourcc = ascii(webp, offset, 4);
    const chunkSize = u32le(webp, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > riffEnd) {
      return { bytes: webp.slice(), removed: false };
    }
    const next = dataEnd + (chunkSize & 1);
    if (WEBP_METADATA_CHUNKS.has(fourcc)) {
      removed = true;
      offset = next;
      continue;
    }
    const chunkEnd = Math.min(next, riffEnd);
    if (fourcc === "VP8X" && chunkSize >= 10) {
      const chunk = webp.slice(offset, chunkEnd);
      const flags = chunk[8] ?? 0;
      if ((flags & WEBP_VP8X_METADATA_FLAGS) !== 0) {
        chunk[8] = flags & ~WEBP_VP8X_METADATA_FLAGS;
        removed = true;
      }
      parts.push(chunk);
    } else {
      parts.push(webp.slice(offset, chunkEnd));
    }
    offset = next;
  }

  if (!removed) {
    return { bytes: webp.slice(), removed: false };
  }
  const body = concatBytes(new Uint8Array([0x57, 0x45, 0x42, 0x50]), ...parts);
  const out = new Uint8Array(8 + body.length);
  out.set(new Uint8Array([0x52, 0x49, 0x46, 0x46]), 0);
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 8);
  return { bytes: out, removed: true };
}
