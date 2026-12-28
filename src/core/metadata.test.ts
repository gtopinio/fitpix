import { describe, expect, it } from "vitest";
import {
  asciiBytes,
  buildExifTiffWithMetadata,
  buildJpeg,
  buildPng,
  buildWebpExtended,
  buildWebpLossy,
  concatBytes,
  pngAnimatedControl,
  u16beBytes,
} from "./__fixtures__/image-builders";
import { parseImageHeader } from "./formats";
import {
  NOTE_METADATA_DROPPED,
  copyJpegMetadata,
  insertJpegMetadata,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
} from "./metadata";

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.length === 0 || needle.length > haystack.length) {
    return false;
  }
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let same = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        same = false;
        break;
      }
    }
    if (same) {
      return true;
    }
  }
  return false;
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  return concatBytes(
    new Uint8Array([0xff, marker]),
    u16beBytes(payload.length + 2),
    payload,
  );
}

function jpegWithExif(tiff: Uint8Array): Uint8Array {
  const base = buildJpeg({ width: 4000, height: 3000 });
  const app1 = jpegSegment(0xe1, concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0]), tiff));
  return concatBytes(base.slice(0, 2), app1, base.slice(2));
}

function jpegWithExtraMetadata(tiff: Uint8Array): Uint8Array {
  const base = buildJpeg({ width: 4000, height: 3000 });
  const app0 = jpegSegment(0xe0, concatBytes(asciiBytes("JFIF"), new Uint8Array([0, 1, 1, 0, 0, 1, 0, 1, 0, 0])));
  const exif = jpegSegment(0xe1, concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0]), tiff));
  const xmp = jpegSegment(0xe1, asciiBytes("http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta/>"));
  const photoshop = jpegSegment(0xed, asciiBytes("Photoshop 3.0\u00008BIMsecret"));
  const comment = jpegSegment(0xfe, asciiBytes("Private comment"));
  // Keep SOF and add a fake SOS + entropy tail so strip preserves pixel data.
  const sof = base.slice(2);
  const sos = concatBytes(
    new Uint8Array([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 63, 0]),
    new Uint8Array([0x12, 0x34, 0x56, 0x78, 0xff, 0xd9]),
  );
  return concatBytes(base.slice(0, 2), app0, exif, xmp, photoshop, comment, sof, sos);
}

type TiffEntrySummary = { type: number; count: number; valueOffset: number };

type TiffSummary = {
  orientation: number | null;
  pixelX: number | null;
  pixelY: number | null;
  hasGps: boolean;
  hasMake: boolean;
  ifd0Next: number;
  ifd1EntryCount: number;
  ifd0EntryCount: number;
};

function exifTiffOf(jpeg: Uint8Array): Uint8Array | null {
  let offset = 2;
  while (offset + 4 <= jpeg.length) {
    if (jpeg[offset] !== 0xff) {
      return null;
    }
    const marker = jpeg[offset + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) {
      return null;
    }
    const length = ((jpeg[offset + 2] ?? 0) << 8) | (jpeg[offset + 3] ?? 0);
    const segmentEnd = offset + 2 + length;
    const dataStart = offset + 4;
    if (marker === 0xe1 && ascii(jpeg, dataStart, 6) === "Exif\u0000\u0000") {
      return jpeg.slice(dataStart + 6, segmentEnd);
    }
    offset = segmentEnd;
  }
  return null;
}

function summarizeTiff(tiff: Uint8Array): TiffSummary {
  const little = tiff[0] === 0x49;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = (offset: number): number => view.getUint16(offset, little);
  const u32 = (offset: number): number => view.getUint32(offset, little);
  const readEntries = (offset: number): Map<number, TiffEntrySummary> => {
    const entries = new Map<number, TiffEntrySummary>();
    const count = u16(offset);
    for (let i = 0; i < count; i += 1) {
      const base = offset + 2 + i * 12;
      entries.set(u16(base), { type: u16(base + 2), count: u32(base + 4), valueOffset: base + 8 });
    }
    return entries;
  };
  const ifd0Offset = u32(4);
  const ifd0 = readEntries(ifd0Offset);
  const ifd0Count = u16(ifd0Offset);
  const ifd0Next = u32(ifd0Offset + 2 + ifd0Count * 12);
  const orientationEntry = ifd0.get(0x0112);
  const orientation = orientationEntry ? u16(orientationEntry.valueOffset) : null;

  const exifPointer = ifd0.get(0x8769);
  const exifEntries = exifPointer ? readEntries(u32(exifPointer.valueOffset)) : new Map();
  const pixelXEntry = exifEntries.get(0xa002);
  const pixelYEntry = exifEntries.get(0xa003);
  const ifd1Count = ifd0Next !== 0 ? u16(ifd0Next) : 0;

  return {
    orientation,
    pixelX: pixelXEntry ? u32(pixelXEntry.valueOffset) : null,
    pixelY: pixelYEntry ? u32(pixelYEntry.valueOffset) : null,
    hasGps: ifd0.has(0x8825),
    hasMake: ifd0.has(0x010f),
    ifd0Next,
    ifd0EntryCount: ifd0Count,
    ifd1EntryCount: ifd1Count,
  };
}

function webpVp8xFlags(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourcc = ascii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (fourcc === "VP8X") {
      return bytes[offset + 8] ?? 0;
    }
    offset += 8 + size + (size & 1);
  }
  return 0;
}

function tailFromSos(bytes: Uint8Array): Uint8Array {
  for (let i = 0; i + 1 < bytes.length; i += 1) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xda) {
      return bytes.slice(i);
    }
  }
  return new Uint8Array(0);
}

const THUMBNAIL = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 84, 72, 85, 77, 66, 78, 65, 73, 76]);

describe("JPEG metadata copy (default JPEG to JPEG)", () => {
  it("keeps EXIF, sets orientation to 1, updates dimensions, and drops GPS-free thumbnail", () => {
    const tiff = buildExifTiffWithMetadata({
      orientation: 6,
      pixelWidth: 4000,
      pixelHeight: 3000,
      make: "TestCam",
      gps: true,
      thumbnail: THUMBNAIL,
    });
    const original = jpegWithExif(tiff);
    const copy = copyJpegMetadata(original, { width: 1920, height: 1080 });

    expect(copy.notes).toEqual([]);
    expect(copy.app1).not.toBeNull();
    const app1 = copy.app1;
    if (!app1) {
      throw new Error("expected metadata");
    }
    expect(app1[0]).toBe(0xff);
    expect(app1[1]).toBe(0xe1);
    // The embedded thumbnail bytes are gone from the copied segment.
    expect(containsBytes(app1, THUMBNAIL.slice(0, 8))).toBe(false);
    expect(app1.length).toBeLessThan(tiff.length);

    const encoded = buildJpeg({ width: 1920, height: 1080 });
    const withMeta = insertJpegMetadata(encoded, app1);
    const header = parseImageHeader(withMeta);
    expect(header.ok && header.header.orientation).toBe(1);
    if (header.ok) {
      expect(header.header.width).toBe(1920);
      expect(header.header.height).toBe(1080);
    }

    const outTiff = exifTiffOf(withMeta);
    expect(outTiff).not.toBeNull();
    if (outTiff) {
      const summary = summarizeTiff(outTiff);
      expect(summary.orientation).toBe(1);
      expect(summary.pixelX).toBe(1920);
      expect(summary.pixelY).toBe(1080);
      expect(summary.hasMake).toBe(true);
      expect(summary.hasGps).toBe(true);
      expect(summary.ifd0Next).toBe(0);
      expect(summary.ifd1EntryCount).toBe(0);
      expect(containsBytes(outTiff, THUMBNAIL.slice(0, 8))).toBe(false);
    }
  });

  it("returns no metadata when the original has no EXIF", () => {
    const copy = copyJpegMetadata(buildJpeg({ width: 100, height: 100 }), {
      width: 100,
      height: 100,
    });
    expect(copy).toEqual({ app1: null, notes: [] });
  });

  it("drops corrupt EXIF and reports a note", () => {
    const corrupt = concatBytes(
      new Uint8Array([0xff, 0xd8]),
      jpegSegment(0xe1, concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0, 1, 2, 3, 4]))),
      new Uint8Array([0xff, 0xd9]),
    );
    const copy = copyJpegMetadata(corrupt, { width: 10, height: 10 });
    expect(copy.app1).toBeNull();
    expect(copy.notes).toEqual([NOTE_METADATA_DROPPED]);
  });
});

describe("JPEG metadata strip", () => {
  it("removes GPS, EXIF, XMP, comments, and other metadata without re-encoding", () => {
    const tiff = buildExifTiffWithMetadata({
      orientation: 6,
      make: "TestCam",
      gps: true,
      thumbnail: THUMBNAIL,
    });
    const original = jpegWithExtraMetadata(tiff);
    const result = stripJpegMetadata(original);

    expect(result.removed).toBe(true);
    expect(containsBytes(result.bytes, asciiBytes("TestCam"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("xmpmeta"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("8BIMsecret"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("Private comment"))).toBe(false);
    expect(containsBytes(result.bytes, THUMBNAIL)).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("Exif"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("JFIF"))).toBe(true);

    const header = parseImageHeader(result.bytes);
    expect(header.ok).toBe(true);
    if (header.ok) {
      expect(header.header.orientation).toBe(1);
      expect(header.header.width).toBe(4000);
      expect(header.header.height).toBe(3000);
    }
    expect(Array.from(tailFromSos(result.bytes))).toEqual(Array.from(tailFromSos(original)));
  });

  it("keeps only the orientation tag when pixels are not re-encoded", () => {
    const tiff = buildExifTiffWithMetadata({
      orientation: 6,
      make: "TestCam",
      gps: true,
      thumbnail: THUMBNAIL,
    });
    const original = jpegWithExtraMetadata(tiff);
    const result = stripJpegMetadata(original, { keepOrientation: 6 });

    expect(result.removed).toBe(true);
    expect(result.bytes.length).toBeLessThan(original.length);
    expect(containsBytes(result.bytes, asciiBytes("TestCam"))).toBe(false);
    expect(containsBytes(result.bytes, THUMBNAIL)).toBe(false);

    const header = parseImageHeader(result.bytes);
    expect(header.ok && header.header.orientation).toBe(6);
    const outTiff = exifTiffOf(result.bytes);
    expect(outTiff).not.toBeNull();
    if (outTiff) {
      const summary = summarizeTiff(outTiff);
      expect(summary.orientation).toBe(6);
      expect(summary.hasGps).toBe(false);
      expect(summary.hasMake).toBe(false);
      expect(summary.ifd0EntryCount).toBe(1);
      expect(summary.ifd0Next).toBe(0);
    }
    expect(Array.from(tailFromSos(result.bytes))).toEqual(Array.from(tailFromSos(original)));
  });

  it("leaves a JPEG without metadata unchanged", () => {
    const plain = buildJpeg({ width: 320, height: 240 });
    const result = stripJpegMetadata(plain);
    expect(result.removed).toBe(false);
    expect(Array.from(result.bytes)).toEqual(Array.from(plain));
  });
});

describe("PNG metadata strip", () => {
  it("removes text, time, EXIF, and ICC chunks while keeping image chunks", () => {
    const png = buildPng({
      width: 800,
      height: 600,
      colorType: 6,
      chunks: [
        { type: "iCCP", data: asciiBytes("profile") },
        { type: "tEXt", data: asciiBytes("Author\u0000Alice") },
        { type: "zTXt", data: asciiBytes("Comment\u0000compressed") },
        { type: "iTXt", data: asciiBytes("XML:com.adobe.xmp\u0000xmp") },
        { type: "eXIf", data: buildExifTiffWithMetadata({ orientation: 3 }) },
        { type: "tIME", data: new Uint8Array([7, 234, 12, 29, 12, 0, 0]) },
        pngAnimatedControl(),
      ],
    });
    const result = stripPngMetadata(png);

    expect(result.removed).toBe(true);
    expect(containsBytes(result.bytes, asciiBytes("Alice"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("iTXt"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("eXIf"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("iCCP"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("tIME"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("acTL"))).toBe(true);
    expect(containsBytes(result.bytes, asciiBytes("IDAT"))).toBe(true);

    const header = parseImageHeader(result.bytes);
    expect(header.ok).toBe(true);
    if (header.ok) {
      expect(header.header).toMatchObject({
        format: "png",
        width: 800,
        height: 600,
        hasAlpha: true,
        animated: true,
      });
    }
  });

  it("leaves a PNG without metadata unchanged", () => {
    const png = buildPng({ width: 100, height: 100 });
    const result = stripPngMetadata(png);
    expect(result.removed).toBe(false);
    expect(Array.from(result.bytes)).toEqual(Array.from(png));
  });
});

describe("WebP metadata strip", () => {
  it("removes EXIF, XMP, and ICC chunks and clears their VP8X flags", () => {
    const webp = buildWebpExtended({
      width: 1200,
      height: 900,
      alpha: true,
      icc: true,
      xmp: true,
      exifOrientation: 6,
    });
    const result = stripWebpMetadata(webp);

    expect(result.removed).toBe(true);
    expect(containsBytes(result.bytes, asciiBytes("EXIF"))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("XMP "))).toBe(false);
    expect(containsBytes(result.bytes, asciiBytes("ICCP"))).toBe(false);
    expect(new DataView(result.bytes.buffer, result.bytes.byteOffset).getUint32(4, true)).toBe(
      result.bytes.length - 8,
    );

    const header = parseImageHeader(result.bytes);
    expect(header.ok).toBe(true);
    if (header.ok) {
      expect(header.header).toMatchObject({
        format: "webp",
        width: 1200,
        height: 900,
        hasAlpha: true,
        animated: false,
        orientation: 1,
      });
    }
    const flags = webpVp8xFlags(result.bytes);
    expect(flags & (0x20 | 0x08 | 0x04)).toBe(0);
    expect(flags & 0x10).toBe(0x10);
  });

  it("preserves animation and alpha flags when stripping metadata", () => {
    const webp = buildWebpExtended({
      width: 640,
      height: 480,
      alpha: true,
      animated: true,
      icc: true,
      xmp: true,
    });
    const result = stripWebpMetadata(webp);
    expect(result.removed).toBe(true);
    const header = parseImageHeader(result.bytes);
    expect(header.ok).toBe(true);
    if (header.ok) {
      expect(header.header.animated).toBe(true);
      expect(header.header.hasAlpha).toBe(true);
    }
  });

  it("leaves a WebP without metadata unchanged", () => {
    const webp = buildWebpLossy({ width: 320, height: 240 });
    const result = stripWebpMetadata(webp);
    expect(result.removed).toBe(false);
    expect(Array.from(result.bytes)).toEqual(Array.from(webp));
  });
});
