// Tiny in-memory image fixtures for header and metadata tests. Fixtures are
// built by code instead of committing binary files (design D14).

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

export function u16beBytes(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, false);
  return out;
}

export function u32beBytes(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, false);
  return out;
}

export function u32leBytes(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

// --- EXIF / TIFF ------------------------------------------------------------

export function buildTiffOrientation(orientation: number, endian: "little" | "big"): Uint8Array {
  const little = endian === "little";
  const bytes = new Uint8Array(26);
  const view = new DataView(bytes.buffer);
  bytes[0] = little ? 0x49 : 0x4d;
  bytes[1] = little ? 0x49 : 0x4d;
  view.setUint16(2, 42, little);
  view.setUint32(4, 8, little);
  view.setUint16(8, 1, little);
  view.setUint16(10, 0x0112, little);
  view.setUint16(12, 3, little);
  view.setUint32(14, 1, little);
  view.setUint16(18, orientation, little);
  view.setUint32(22, 0, little);
  return bytes;
}

// --- Full EXIF fixture (GPS, Exif IFD, IFD1 thumbnail) ----------------------

export type ExifFixtureOptions = {
  orientation?: number;
  pixelWidth?: number;
  pixelHeight?: number;
  make?: string;
  gps?: boolean;
  thumbnail?: Uint8Array;
};

/**
 * Builds a little-endian TIFF block with IFD0, an Exif IFD holding pixel
 * dimensions, an optional GPS IFD, and an optional IFD1 thumbnail.
 */
export function buildExifTiffWithMetadata(options: ExifFixtureOptions): Uint8Array {
  const orientation = options.orientation ?? 6;
  const pixelWidth = options.pixelWidth ?? 4000;
  const pixelHeight = options.pixelHeight ?? 3000;
  const thumbnail = options.thumbnail ?? null;
  const make = options.make ?? null;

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

  const ifd0Tags: number[] = [];
  if (make !== null) ifd0Tags.push(0x010f);
  ifd0Tags.push(0x0112, 0x8769);
  if (options.gps === true) ifd0Tags.push(0x8825);

  const ifd0Table = new Uint8Array(2 + ifd0Tags.length * 12 + 4);
  const ifd0View = new DataView(ifd0Table.buffer);
  const ifd0Offset = append(ifd0Table);
  ifd0View.setUint16(0, ifd0Tags.length, true);
  const setEntry = (
    table: Uint8Array,
    index: number,
    tag: number,
    type: number,
    count: number,
  ): number => {
    const base = 2 + index * 12;
    const view = new DataView(table.buffer);
    view.setUint16(base, tag, true);
    view.setUint16(base + 2, type, true);
    view.setUint32(base + 4, count, true);
    return base + 8;
  };

  let index = 0;
  let makeEntryOffset = 0;
  if (make !== null) {
    makeEntryOffset = setEntry(ifd0Table, index, 0x010f, 2, make.length + 1);
    index += 1;
  }
  const orientationEntryOffset = setEntry(ifd0Table, index, 0x0112, 3, 1);
  ifd0View.setUint16(orientationEntryOffset, orientation, true);
  index += 1;
  const exifPointerOffset = setEntry(ifd0Table, index, 0x8769, 4, 1);
  index += 1;
  let gpsPointerOffset = 0;
  if (options.gps === true) {
    gpsPointerOffset = setEntry(ifd0Table, index, 0x8825, 4, 1);
    index += 1;
  }

  if (make !== null) {
    const makeBytes = asciiBytes(`${make}\u0000`);
    const makeOffset = append(makeBytes);
    ifd0View.setUint32(makeEntryOffset, makeOffset, true);
  }

  // Exif IFD: PixelXDimension, PixelYDimension.
  const exifTable = new Uint8Array(2 + 2 * 12 + 4);
  const exifView = new DataView(exifTable.buffer);
  const exifOffset = append(exifTable);
  exifView.setUint16(0, 2, true);
  const xEntry = setEntry(exifTable, 0, 0xa002, 4, 1);
  exifView.setUint32(xEntry, pixelWidth, true);
  const yEntry = setEntry(exifTable, 1, 0xa003, 4, 1);
  exifView.setUint32(yEntry, pixelHeight, true);
  ifd0View.setUint32(exifPointerOffset, exifOffset, true);

  if (options.gps === true) {
    const gpsTable = new Uint8Array(2 + 3 * 12 + 4);
    const gpsView = new DataView(gpsTable.buffer);
    const gpsOffset = append(gpsTable);
    gpsView.setUint16(0, 3, true);
    const versionEntry = setEntry(gpsTable, 0, 0x0000, 1, 4);
    gpsTable.set([2, 3, 0, 0], versionEntry);
    const latRefEntry = setEntry(gpsTable, 1, 0x0001, 2, 2);
    gpsTable.set(asciiBytes("N\u0000"), latRefEntry);
    const latEntry = setEntry(gpsTable, 2, 0x0002, 5, 3);
    const rationals = new Uint8Array(24);
    const rv = new DataView(rationals.buffer);
    const values = [37, 46, 30];
    for (let i = 0; i < values.length; i += 1) {
      rv.setUint32(i * 8, values[i] ?? 0, true);
      rv.setUint32(i * 8 + 4, 1, true);
    }
    const rationalsOffset = append(rationals);
    gpsView.setUint32(latEntry, rationalsOffset, true);
    ifd0View.setUint32(gpsPointerOffset, gpsOffset, true);
  }

  if (thumbnail !== null) {
    const ifd1Table = new Uint8Array(2 + 3 * 12 + 4);
    const ifd1View = new DataView(ifd1Table.buffer);
    const ifd1Offset = append(ifd1Table);
    ifd1View.setUint16(0, 3, true);
    const compressionEntry = setEntry(ifd1Table, 0, 0x0103, 3, 1);
    ifd1View.setUint16(compressionEntry, 6, true);
    const thumbOffsetEntry = setEntry(ifd1Table, 1, 0x0201, 4, 1);
    const thumbLengthEntry = setEntry(ifd1Table, 2, 0x0202, 4, 1);
    const thumbOffset = append(thumbnail);
    ifd1View.setUint32(thumbOffsetEntry, thumbOffset, true);
    ifd1View.setUint32(thumbLengthEntry, thumbnail.length, true);
    ifd0View.setUint32(2 + ifd0Tags.length * 12, ifd1Offset, true);
  }

  header[0] = 0x49;
  header[1] = 0x49;
  const headerView = new DataView(header.buffer);
  headerView.setUint16(2, 42, true);
  headerView.setUint32(4, ifd0Offset, true);

  return concatBytes(...chunks);
}

// --- JPEG -------------------------------------------------------------------

export type JpegFixtureOptions = {
  width: number;
  height: number;
  orientation?: number;
  endian?: "little" | "big";
};

export function buildJpeg(options: JpegFixtureOptions): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  if (options.orientation !== undefined) {
    const tiff = buildTiffOrientation(options.orientation, options.endian ?? "little");
    const payload = concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0]), tiff);
    parts.push(new Uint8Array([0xff, 0xe1]), u16beBytes(payload.length + 2), payload);
  }
  const sof = new Uint8Array(17);
  const view = new DataView(sof.buffer);
  view.setUint16(0, 17, false);
  sof[2] = 8;
  view.setUint16(3, options.height, false);
  view.setUint16(5, options.width, false);
  sof[7] = 3;
  sof.set([1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1], 8);
  parts.push(new Uint8Array([0xff, 0xc0]), sof, new Uint8Array([0xff, 0xd9]));
  return concatBytes(...parts);
}

// --- PNG --------------------------------------------------------------------

export type PngChunk = { type: string; data: Uint8Array };

export function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  return concatBytes(
    u32beBytes(data.length),
    asciiBytes(type),
    data,
    new Uint8Array(4), // CRC is not validated by header parsing
  );
}

export type PngFixtureOptions = {
  width: number;
  height: number;
  bitDepth?: number;
  colorType?: number;
  chunks?: PngChunk[];
  includeIdat?: boolean;
};

export function buildPng(options: PngFixtureOptions): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, options.width, false);
  view.setUint32(4, options.height, false);
  ihdr[8] = options.bitDepth ?? 8;
  ihdr[9] = options.colorType ?? 2;
  const parts: Uint8Array[] = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    buildPngChunk("IHDR", ihdr),
  ];
  for (const chunk of options.chunks ?? []) {
    parts.push(buildPngChunk(chunk.type, chunk.data));
  }
  if (options.includeIdat !== false) {
    parts.push(buildPngChunk("IDAT", new Uint8Array([0])));
  }
  parts.push(buildPngChunk("IEND", new Uint8Array(0)));
  return concatBytes(...parts);
}

export function pngAnimatedControl(): PngChunk {
  // acTL: num_frames = 2, num_plays = 0
  return { type: "acTL", data: concatBytes(u32beBytes(2), u32beBytes(0)) };
}

// --- WebP -------------------------------------------------------------------

function webpChunk(fourcc: string, data: Uint8Array): Uint8Array {
  const padded = data.length + (data.length & 1);
  const out = new Uint8Array(8 + padded);
  out.set(asciiBytes(fourcc), 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function riffWebp(...chunks: Uint8Array[]): Uint8Array {
  const body = concatBytes(asciiBytes("WEBP"), ...chunks);
  const out = new Uint8Array(8 + body.length);
  out.set(asciiBytes("RIFF"), 0);
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 8);
  return out;
}

function vp8Payload(width: number, height: number): Uint8Array {
  const payload = new Uint8Array(10);
  payload[0] = 0x10; // key frame: bit 0 is clear
  payload[3] = 0x9d;
  payload[4] = 0x01;
  payload[5] = 0x2a;
  const view = new DataView(payload.buffer);
  view.setUint16(6, width & 0x3fff, true);
  view.setUint16(8, height & 0x3fff, true);
  return payload;
}

function vp8lPayload(width: number, height: number, alpha: boolean): Uint8Array {
  const payload = new Uint8Array(5);
  payload[0] = 0x2f;
  const bits =
    ((width - 1) & 0x3fff) |
    (((height - 1) & 0x3fff) << 14) |
    (alpha ? 1 << 28 : 0);
  new DataView(payload.buffer).setUint32(1, bits >>> 0, true);
  return payload;
}

export function buildWebpLossy(options: { width: number; height: number }): Uint8Array {
  return riffWebp(webpChunk("VP8 ", vp8Payload(options.width, options.height)));
}

export function buildWebpLossless(options: {
  width: number;
  height: number;
  alpha?: boolean;
}): Uint8Array {
  return riffWebp(
    webpChunk("VP8L", vp8lPayload(options.width, options.height, options.alpha ?? false)),
  );
}

export type WebpExtendedOptions = {
  width: number;
  height: number;
  alpha?: boolean;
  animated?: boolean;
  image?: "lossy" | "lossless";
  exifOrientation?: number;
  icc?: boolean;
  xmp?: boolean;
  exif?: boolean;
  extraChunks?: { fourcc: string; data: Uint8Array }[];
};

export function buildWebpExtended(options: WebpExtendedOptions): Uint8Array {
  const hasExif = options.exifOrientation !== undefined || options.exif === true;
  const vp8x = new Uint8Array(10);
  vp8x[0] =
    (options.icc ? 0x20 : 0) |
    (options.alpha ? 0x10 : 0) |
    (hasExif ? 0x08 : 0) |
    (options.xmp ? 0x04 : 0) |
    (options.animated ? 0x02 : 0);
  const widthMinusOne = options.width - 1;
  const heightMinusOne = options.height - 1;
  vp8x[4] = widthMinusOne & 0xff;
  vp8x[5] = (widthMinusOne >> 8) & 0xff;
  vp8x[6] = (widthMinusOne >> 16) & 0xff;
  vp8x[7] = heightMinusOne & 0xff;
  vp8x[8] = (heightMinusOne >> 8) & 0xff;
  vp8x[9] = (heightMinusOne >> 16) & 0xff;

  const chunks: Uint8Array[] = [webpChunk("VP8X", vp8x)];
  if (options.icc) {
    chunks.push(webpChunk("ICCP", new Uint8Array([1, 2, 3, 4, 5, 6])));
  }
  if (options.animated) {
    chunks.push(webpChunk("ANIM", new Uint8Array(6)));
  }
  if (options.image === "lossless") {
    chunks.push(
      webpChunk("VP8L", vp8lPayload(options.width, options.height, options.alpha ?? false)),
    );
  } else {
    chunks.push(webpChunk("VP8 ", vp8Payload(options.width, options.height)));
  }
  if (options.exifOrientation !== undefined) {
    const tiff = buildTiffOrientation(options.exifOrientation, "little");
    chunks.push(webpChunk("EXIF", concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0]), tiff)));
  } else if (options.exif) {
    chunks.push(webpChunk("EXIF", concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0, 1, 2]))));
  }
  if (options.xmp) {
    chunks.push(webpChunk("XMP ", asciiBytes("xmp-metadata")));
  }
  for (const extra of options.extraChunks ?? []) {
    chunks.push(webpChunk(extra.fourcc, extra.data));
  }
  return riffWebp(...chunks);
}

// --- AVIF -------------------------------------------------------------------

function isoBox(type: string, ...payload: Uint8Array[]): Uint8Array {
  const body = concatBytes(...payload);
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length, false);
  out.set(asciiBytes(type), 4);
  out.set(body, 8);
  return out;
}

function fullIsoBox(type: string, versionFlags: number, ...payload: Uint8Array[]): Uint8Array {
  return isoBox(type, u32beBytes(versionFlags), ...payload);
}

export type AvifFixtureOptions = {
  width: number;
  height: number;
  majorBrand?: string;
  compatibleBrands?: string[];
  includeMeta?: boolean;
  includeIspe?: boolean;
};

export function buildAvif(options: AvifFixtureOptions): Uint8Array {
  const major = options.majorBrand ?? "avif";
  const compatible = options.compatibleBrands ?? ["avif", "mif1"];
  const ftyp = isoBox(
    "ftyp",
    asciiBytes(major),
    u32beBytes(0),
    ...compatible.map((brand) => asciiBytes(brand)),
  );
  const parts: Uint8Array[] = [ftyp];
  if (options.includeMeta !== false) {
    const ipco = isoBox(
      "ipco",
      options.includeIspe === false
        ? new Uint8Array(0)
        : fullIsoBox("ispe", 0, u32beBytes(options.width), u32beBytes(options.height)),
    );
    parts.push(fullIsoBox("meta", 0, isoBox("iprp", ipco)));
  }
  return concatBytes(...parts);
}
