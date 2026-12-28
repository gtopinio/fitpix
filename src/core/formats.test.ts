import { describe, expect, it } from "vitest";
import {
  buildAvif,
  buildJpeg,
  buildPng,
  buildTiffOrientation,
  buildWebpExtended,
  buildWebpLossless,
  buildWebpLossy,
  concatBytes,
  pngAnimatedControl,
} from "./__fixtures__/image-builders";
import { detectFormat, parseImageHeader, type ImageHeader } from "./formats";

function headerOf(bytes: Uint8Array): ImageHeader {
  const result = parseImageHeader(bytes);
  if (!result.ok) {
    throw new Error(`Expected a valid header, got ${result.error}: ${result.message}`);
  }
  return result.header;
}

describe("JPEG header parsing", () => {
  it("reads dimensions and defaults to upright with no alpha", () => {
    const header = headerOf(buildJpeg({ width: 4000, height: 3000 }));
    expect(header).toEqual({
      format: "jpeg",
      width: 4000,
      height: 3000,
      orientation: 1,
      hasAlpha: false,
      animated: false,
    });
  });

  it("reads EXIF orientation in little-endian and big-endian TIFF", () => {
    expect(headerOf(buildJpeg({ width: 800, height: 600, orientation: 6 })).orientation).toBe(6);
    expect(
      headerOf(buildJpeg({ width: 800, height: 600, orientation: 8, endian: "big" })).orientation,
    ).toBe(8);
  });

  it("ignores an invalid orientation value", () => {
    expect(headerOf(buildJpeg({ width: 800, height: 600, orientation: 99 })).orientation).toBe(1);
  });

  it("rejects truncated and SOF-less JPEG data as invalid", () => {
    const jpeg = buildJpeg({ width: 800, height: 600, orientation: 6 });
    expect(parseImageHeader(jpeg.slice(0, 10))).toMatchObject({ ok: false, error: "invalid-header" });
    expect(parseImageHeader(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toMatchObject({
      ok: false,
      error: "invalid-header",
    });
  });
});

describe("PNG header parsing", () => {
  it("reads dimensions and reports alpha hints", () => {
    expect(headerOf(buildPng({ width: 640, height: 480, colorType: 2 }))).toEqual({
      format: "png",
      width: 640,
      height: 480,
      orientation: 1,
      hasAlpha: false,
      animated: false,
    });
    expect(headerOf(buildPng({ width: 640, height: 480, colorType: 6 })).hasAlpha).toBe(true);
    expect(headerOf(buildPng({ width: 640, height: 480, colorType: 4 })).hasAlpha).toBe(true);
    expect(
      headerOf(
        buildPng({
          width: 640,
          height: 480,
          colorType: 3,
          chunks: [{ type: "tRNS", data: new Uint8Array([0]) }],
        }),
      ).hasAlpha,
    ).toBe(true);
  });

  it("detects APNG animation from acTL", () => {
    const apng = buildPng({ width: 320, height: 240, chunks: [pngAnimatedControl()] });
    expect(headerOf(apng).animated).toBe(true);
    expect(headerOf(buildPng({ width: 320, height: 240 })).animated).toBe(false);
  });

  it("reads orientation from an eXIf chunk", () => {
    const png = buildPng({
      width: 320,
      height: 240,
      chunks: [{ type: "eXIf", data: buildTiffOrientation(3, "big") }],
    });
    expect(headerOf(png).orientation).toBe(3);
  });

  it("rejects a corrupt IHDR and truncated chunks", () => {
    const png = buildPng({ width: 100, height: 100 });
    const badColor = buildPng({ width: 100, height: 100, colorType: 7 });
    expect(parseImageHeader(badColor)).toMatchObject({ ok: false, error: "invalid-header" });
    // 8-byte signature + 4-byte length + "IHDR" + 13 bytes, no IDAT
    expect(parseImageHeader(png.slice(0, 25))).toMatchObject({ ok: false });
    expect(parseImageHeader(concatBytes(png.slice(0, 11), new Uint8Array([0xff])))).toMatchObject({
      ok: false,
      error: "invalid-header",
    });
  });
});

describe("WebP header parsing", () => {
  it("reads simple lossy and lossless dimensions and alpha hints", () => {
    expect(headerOf(buildWebpLossy({ width: 1200, height: 900 }))).toEqual({
      format: "webp",
      width: 1200,
      height: 900,
      orientation: 1,
      hasAlpha: false,
      animated: false,
    });
    expect(headerOf(buildWebpLossless({ width: 1200, height: 900, alpha: false })).hasAlpha).toBe(
      false,
    );
    expect(headerOf(buildWebpLossless({ width: 1200, height: 900, alpha: true })).hasAlpha).toBe(
      true,
    );
  });

  it("reads extended VP8X alpha, animation, dimensions, and EXIF orientation", () => {
    const still = headerOf(buildWebpExtended({ width: 2048, height: 1536, alpha: true }));
    expect(still).toMatchObject({
      format: "webp",
      width: 2048,
      height: 1536,
      hasAlpha: true,
      animated: false,
    });
    expect(still.orientation).toBe(1);

    const animated = headerOf(
      buildWebpExtended({ width: 640, height: 480, animated: true, image: "lossless" }),
    );
    expect(animated.animated).toBe(true);

    const rotated = headerOf(
      buildWebpExtended({ width: 640, height: 480, exifOrientation: 6 }),
    );
    expect(rotated.orientation).toBe(6);
  });

  it("rejects truncated RIFF data and chunks", () => {
    const webp = buildWebpLossy({ width: 800, height: 600 });
    expect(parseImageHeader(webp.slice(0, 16))).toMatchObject({ ok: false, error: "invalid-header" });
    const badChunk = webp.slice();
    new DataView(badChunk.buffer).setUint32(16, 9999, true);
    expect(parseImageHeader(badChunk)).toMatchObject({ ok: false, error: "invalid-header" });
  });
});

describe("AVIF header parsing", () => {
  it("reads ispe dimensions and leaves alpha unknown", () => {
    const header = headerOf(buildAvif({ width: 4032, height: 3024 }));
    expect(header).toEqual({
      format: "avif",
      width: 4032,
      height: 3024,
      orientation: 1,
      hasAlpha: undefined,
      animated: false,
    });
  });

  it("detects animated AVIF from the avis brand", () => {
    const avif = buildAvif({ width: 1000, height: 800, majorBrand: "avis", compatibleBrands: ["avis", "avif"] });
    expect(headerOf(avif).animated).toBe(true);
    const still = buildAvif({ width: 1000, height: 800, compatibleBrands: ["mif1", "avif"] });
    expect(headerOf(still).animated).toBe(false);
  });

  it("rejects missing dimensions and broken box sizes", () => {
    expect(parseImageHeader(buildAvif({ width: 100, height: 100, includeIspe: false }))).toMatchObject(
      { ok: false, error: "invalid-header" },
    );
    expect(parseImageHeader(buildAvif({ width: 100, height: 100, includeMeta: false }))).toMatchObject(
      { ok: false, error: "invalid-header" },
    );
    const broken = buildAvif({ width: 100, height: 100 }).slice();
    new DataView(broken.buffer).setUint32(0, 9999, false);
    expect(parseImageHeader(broken)).toMatchObject({ ok: false, error: "invalid-header" });
  });
});

describe("format detection and unsupported files", () => {
  it("detects formats by content, not by name", () => {
    // Same PNG bytes as if the file were named "photo.jpg": detection uses content.
    const png = buildPng({ width: 10, height: 10 });
    expect(detectFormat(png)).toBe("png");
    expect(headerOf(png).format).toBe("png");
    expect(detectFormat(buildJpeg({ width: 10, height: 10 }))).toBe("jpeg");
    expect(detectFormat(buildWebpLossy({ width: 10, height: 10 }))).toBe("webp");
    expect(detectFormat(buildAvif({ width: 10, height: 10 }))).toBe("avif");
  });

  it("rejects HEIC, GIF, documents, and empty input", () => {
    const heic = concatBytes(
      new Uint8Array([0, 0, 0, 24]),
      new TextEncoder().encode("ftypheic"),
      new Uint8Array([0, 0, 0, 0]),
      new TextEncoder().encode("mif1heic"),
    );
    const gif = new TextEncoder().encode("GIF89a");
    const pdf = new TextEncoder().encode("%PDF-1.7");
    for (const bytes of [heic, gif, pdf, new Uint8Array(0)]) {
      expect(detectFormat(bytes)).toBeNull();
      expect(parseImageHeader(bytes)).toMatchObject({ ok: false, error: "unsupported-format" });
    }
  });

  it("rejects truncated PNG that still has a valid signature", () => {
    const png = buildPng({ width: 10, height: 10 });
    expect(parseImageHeader(png.slice(0, 12))).toMatchObject({
      ok: false,
      error: "invalid-header",
    });
  });
});
