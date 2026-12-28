import { afterEach, describe, expect, it } from "vitest";
import {
  asciiBytes,
  buildExifTiffWithMetadata,
  buildPng,
  concatBytes,
  pngAnimatedControl,
  u16beBytes,
} from "../core/__fixtures__/image-builders";
import { parseImageHeader } from "../core/formats";
import type { Settings } from "../core/types";
import type { CompressRequest, ProgressResponse, WorkerResponse } from "./protocol";

function createWorker(): Worker {
  return new Worker(new URL("./image.worker.ts", import.meta.url), { type: "module" });
}

const workers: Worker[] = [];

function startWorker(): Worker {
  const worker = createWorker();
  workers.push(worker);
  return worker;
}

afterEach(() => {
  for (const worker of workers.splice(0)) {
    worker.terminate();
  }
});

type CompressRun = {
  progress: ProgressResponse[];
  final: WorkerResponse;
};

function runCompress(
  worker: Worker,
  file: Blob,
  settings: Settings,
  jobId = "compress-1",
): Promise<CompressRun> {
  return new Promise((resolve, reject) => {
    const progress: ProgressResponse[] = [];
    const onMessage = (event: MessageEvent<WorkerResponse>): void => {
      const message = event.data;
      if (message.jobId !== jobId) {
        return;
      }
      if (message.type === "progress") {
        progress.push(message);
        return;
      }
      worker.removeEventListener("message", onMessage);
      resolve({ progress, final: message });
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", (event) => reject(new Error(event.message)), {
      once: true,
    });
    const request: CompressRequest = { type: "compress", jobId, file, settings };
    worker.postMessage(request);
  });
}

function baseSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    targetBytes: 100_000,
    format: "auto",
    stripMetadata: false,
    allowResize: false,
    ...overrides,
  };
}

type Draw = (context: CanvasRenderingContext2D) => void;

async function canvasBlob(
  width: number,
  height: number,
  draw: Draw,
  type: string,
  quality?: number,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("2D canvas is not available.");
  }
  draw(context);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
  if (!blob) {
    throw new Error("canvas.toBlob returned null.");
  }
  return blob;
}

function fillNoise(width: number, height: number, seedValue = 123456789): Draw {
  return (context) => {
    const image = context.createImageData(width, height);
    let seed = seedValue;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        const noise = Math.floor(rand() * 90);
        image.data[i] = Math.min(255, Math.floor((x / width) * 170) + noise);
        image.data[i + 1] = Math.min(255, Math.floor((y / height) * 170) + noise);
        image.data[i + 2] = Math.min(
          255,
          Math.floor((Math.sin((x + y) / 40) + 1) * 80) + noise,
        );
        image.data[i + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function insertExif(jpegBytes: Uint8Array, tiff: Uint8Array): Uint8Array {
  const payload = concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0]), tiff);
  const app1 = concatBytes(new Uint8Array([0xff, 0xe1]), u16beBytes(payload.length + 2), payload);
  let insertAt = 2;
  if (jpegBytes[2] === 0xff && jpegBytes[3] === 0xe0) {
    const app0Length = ((jpegBytes[4] ?? 0) << 8) | (jpegBytes[5] ?? 0);
    insertAt = 4 + app0Length;
  }
  return concatBytes(jpegBytes.slice(0, insertAt), app1, jpegBytes.slice(insertAt));
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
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

function tailFromSos(bytes: Uint8Array): Uint8Array {
  for (let i = 0; i + 1 < bytes.length; i += 1) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xda) {
      return bytes.slice(i);
    }
  }
  return new Uint8Array(0);
}

type Pixels = { width: number; height: number; data: Uint8ClampedArray };

async function pixelsOf(blob: Blob): Promise<Pixels> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("2D canvas is not available.");
    }
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, data: image.data };
  } finally {
    bitmap.close();
  }
}

function sample(pixels: Pixels, x: number, y: number): { r: number; g: number; b: number; a: number } {
  const index = (y * pixels.width + x) * 4;
  return {
    r: pixels.data[index] ?? 0,
    g: pixels.data[index + 1] ?? 0,
    b: pixels.data[index + 2] ?? 0,
    a: pixels.data[index + 3] ?? 0,
  };
}

const THUMBNAIL = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 84, 72, 85, 77, 66, 78, 65, 73, 76]);

describe("compression pipeline", () => {
  it("keeps the original bytes when the image already fits and the format is unchanged", async () => {
    const jpeg = await canvasBlob(640, 480, fillNoise(640, 480), "image/jpeg", 0.9);
    const run = await runCompress(
      startWorker(),
      jpeg,
      baseSettings({ targetBytes: jpeg.size + 1_000, format: "auto" }),
    );

    expect(run.final.type).toBe("done");
    if (run.final.type !== "done") {
      return;
    }
    expect(run.final.keptOriginal).toBe(true);
    expect(run.final.format).toBe("jpeg");
    expect(run.final.bytes).toBe(jpeg.size);
    expect(run.final.width).toBe(640);
    expect(run.final.height).toBe(480);
    expect(run.final.notes).toEqual([]);
    expect(run.progress).toEqual([]);
    const original = await bytesOf(jpeg);
    const result = await bytesOf(run.final.blob);
    expect(Array.from(result)).toEqual(Array.from(original));
  });

  it("strips metadata from a kept original without re-encoding and keeps orientation", async () => {
    const jpeg = await canvasBlob(640, 480, fillNoise(640, 480), "image/jpeg", 0.9);
    const tiff = buildExifTiffWithMetadata({
      orientation: 6,
      pixelWidth: 640,
      pixelHeight: 480,
      make: "SecretCam",
      gps: true,
      thumbnail: THUMBNAIL,
    });
    const withExif = insertExif(await bytesOf(jpeg), tiff);
    const file = new Blob([toArrayBuffer(withExif)], { type: "image/jpeg" });

    const run = await runCompress(
      startWorker(),
      file,
      baseSettings({
        targetBytes: file.size + 10_000,
        format: "auto",
        stripMetadata: true,
      }),
    );

    expect(run.final.type).toBe("done");
    if (run.final.type !== "done") {
      return;
    }
    expect(run.final.keptOriginal).toBe(true);
    expect(run.final.width).toBe(480);
    expect(run.final.height).toBe(640);
    expect(run.final.notes.join(" ")).toMatch(/metadata/i);
    expect(run.final.bytes).toBeLessThan(file.size);
    expect(run.final.bytes).toBeLessThanOrEqual(file.size + 10_000);
    expect(run.progress).toEqual([]);

    const resultBytes = await bytesOf(run.final.blob);
    expect(containsBytes(resultBytes, asciiBytes("SecretCam"))).toBe(false);
    expect(containsBytes(resultBytes, THUMBNAIL)).toBe(false);
    const header = parseImageHeader(resultBytes);
    expect(header.ok).toBe(true);
    if (header.ok) {
      expect(header.header.orientation).toBe(6);
      expect(header.header.width).toBe(640);
      expect(header.header.height).toBe(480);
    }
    // Pixel data is unchanged: the scan payload after SOS is identical.
    expect(Array.from(tailFromSos(resultBytes))).toEqual(Array.from(tailFromSos(withExif)));
  });

  it("Auto converts PNG to WebP when lossless optimization cannot reach the target; explicit PNG stays PNG", async () => {
    const png = await canvasBlob(400, 300, fillNoise(400, 300), "image/png");
    const worker = startWorker();

    const pngUnreachable = await runCompress(
      worker,
      png,
      baseSettings({ targetBytes: 1, format: "png" }),
      "png-unreachable",
    );
    expect(pngUnreachable.final.type).toBe("unreachable");
    if (pngUnreachable.final.type !== "unreachable") {
      return;
    }
    expect(pngUnreachable.final.format).toBe("png");
    const optimizedPngSize = pngUnreachable.final.smallestBytes;
    expect(optimizedPngSize).toBeGreaterThan(10_000);

    const pngReachable = await runCompress(
      worker,
      png,
      baseSettings({ targetBytes: optimizedPngSize + 1_000, format: "png" }),
      "png-reachable",
    );
    expect(pngReachable.final.type).toBe("done");
    if (pngReachable.final.type === "done") {
      expect(pngReachable.final.format).toBe("png");
      expect(pngReachable.final.keptOriginal).toBe(false);
      expect(pngReachable.final.bytes).toBeLessThanOrEqual(optimizedPngSize + 1_000);
    }

    const target = Math.round(optimizedPngSize * 0.5);
    const auto = await runCompress(
      worker,
      png,
      baseSettings({ targetBytes: target, format: "auto", minQuality: 30 }),
      "png-auto",
    );
    expect(auto.final.type).toBe("done");
    if (auto.final.type !== "done") {
      return;
    }
    expect(auto.final.format).toBe("webp");
    expect(auto.final.bytes).toBeLessThanOrEqual(target);
    expect(auto.final.keptOriginal).toBe(false);
    expect(auto.final.notes.join(" ")).toMatch(/webp/i);
    expect(auto.final.width).toBe(400);
    expect(auto.final.height).toBe(300);
    const resultHeader = parseImageHeader(await bytesOf(auto.final.blob));
    expect(resultHeader.ok && resultHeader.header.format).toBe("webp");
  });

  it("requires a background color before converting a transparent image to JPEG", async () => {
    const transparent = await canvasBlob(
      200,
      150,
      (context) => {
        context.clearRect(0, 0, 200, 150);
        context.fillStyle = "#ff0000";
        context.fillRect(0, 0, 100, 150);
      },
      "image/png",
    );
    const worker = startWorker();

    const blocked = await runCompress(
      worker,
      transparent,
      baseSettings({ targetBytes: 100_000, format: "jpeg" }),
      "transparent-no-bg",
    );
    expect(blocked.final).toMatchObject({
      type: "error",
      code: "background-required",
    });

    const flattened = await runCompress(
      worker,
      transparent,
      baseSettings({ targetBytes: 100_000, format: "jpeg", background: "#ffffff" }),
      "transparent-bg",
    );
    expect(flattened.final.type).toBe("done");
    if (flattened.final.type !== "done") {
      return;
    }
    expect(flattened.final.format).toBe("jpeg");
    expect(flattened.final.width).toBe(200);
    expect(flattened.final.height).toBe(150);
    expect(flattened.final.bytes).toBeLessThanOrEqual(100_000);

    const pixels = await pixelsOf(flattened.final.blob);
    const transparentArea = sample(pixels, 150, 75);
    expect(transparentArea.r).toBeGreaterThan(235);
    expect(transparentArea.g).toBeGreaterThan(235);
    expect(transparentArea.b).toBeGreaterThan(235);
    const redArea = sample(pixels, 50, 75);
    expect(redArea.r).toBeGreaterThan(190);
    expect(redArea.g).toBeLessThan(80);
    expect(redArea.b).toBeLessThan(80);
  });

  it("allows an opaque PNG to be converted to JPEG without a background color", async () => {
    const opaque = await canvasBlob(
      200,
      150,
      (context) => {
        context.fillStyle = "#3366cc";
        context.fillRect(0, 0, 200, 150);
      },
      "image/png",
    );
    const run = await runCompress(
      startWorker(),
      opaque,
      baseSettings({ targetBytes: 100_000, format: "jpeg" }),
    );
    expect(run.final.type).toBe("done");
    if (run.final.type === "done") {
      expect(run.final.format).toBe("jpeg");
      expect(run.final.width).toBe(200);
      expect(run.final.height).toBe(150);
    }
  });

  it("preserves displayed dimensions and copies sanitized metadata for JPEG to JPEG", async () => {
    const jpeg = await canvasBlob(800, 600, fillNoise(800, 600, 42), "image/jpeg", 0.95);
    const tiff = buildExifTiffWithMetadata({
      orientation: 6,
      pixelWidth: 800,
      pixelHeight: 600,
      make: "TestCam",
      gps: true,
      thumbnail: THUMBNAIL,
    });
    const withExif = insertExif(await bytesOf(jpeg), tiff);
    const file = new Blob([toArrayBuffer(withExif)], { type: "image/jpeg" });
    const targetBytes = Math.round(file.size * 0.5);
    const worker = startWorker();

    const keptMetadata = await runCompress(
      worker,
      file,
      baseSettings({ targetBytes, format: "jpeg", minQuality: 30 }),
      "jpeg-copy-meta",
    );
    expect(keptMetadata.final.type).toBe("done");
    if (keptMetadata.final.type !== "done") {
      return;
    }
    expect(keptMetadata.final.keptOriginal).toBe(false);
    expect(keptMetadata.final.format).toBe("jpeg");
    expect(keptMetadata.final.bytes).toBeLessThanOrEqual(targetBytes);
    expect(keptMetadata.final.width).toBe(600);
    expect(keptMetadata.final.height).toBe(800);
    expect(keptMetadata.final.notes).toEqual([]);
    expect(keptMetadata.progress.length).toBeGreaterThan(0);
    expect(keptMetadata.progress.length).toBeLessThanOrEqual(7);

    const outputBytes = await bytesOf(keptMetadata.final.blob);
    const outputHeader = parseImageHeader(outputBytes);
    expect(outputHeader.ok).toBe(true);
    if (outputHeader.ok) {
      expect(outputHeader.header.format).toBe("jpeg");
      expect(outputHeader.header.orientation).toBe(1);
      expect(outputHeader.header.width).toBe(600);
      expect(outputHeader.header.height).toBe(800);
    }
    expect(containsBytes(outputBytes, asciiBytes("TestCam"))).toBe(true);
    expect(containsBytes(outputBytes, THUMBNAIL)).toBe(false);

    const stripped = await runCompress(
      worker,
      file,
      baseSettings({
        targetBytes,
        format: "jpeg",
        stripMetadata: true,
        minQuality: 30,
      }),
      "jpeg-strip-meta",
    );
    expect(stripped.final.type).toBe("done");
    if (stripped.final.type !== "done") {
      return;
    }
    expect(stripped.final.width).toBe(600);
    expect(stripped.final.height).toBe(800);
    expect(stripped.final.notes.join(" ")).toMatch(/metadata/i);
    const strippedBytes = await bytesOf(stripped.final.blob);
    expect(containsBytes(strippedBytes, asciiBytes("TestCam"))).toBe(false);
    expect(containsBytes(strippedBytes, asciiBytes("Exif"))).toBe(false);
    const strippedHeader = parseImageHeader(strippedBytes);
    expect(strippedHeader.ok && strippedHeader.header.orientation).toBe(1);
  });

  it("resizes within the aspect ratio and performs at most three resize rounds", async () => {
    const file = await canvasBlob(800, 600, fillNoise(800, 600, 7), "image/jpeg", 0.95);
    const worker = startWorker();

    const unreachable = await runCompress(
      worker,
      file,
      baseSettings({ targetBytes: 3_000, format: "auto", minQuality: 30 }),
      "resize-unreachable",
    );
    expect(unreachable.final.type).toBe("unreachable");
    if (unreachable.final.type !== "unreachable") {
      return;
    }
    expect(unreachable.final.format).toBe("jpeg");
    const smallestBytes = unreachable.final.smallestBytes;
    expect(smallestBytes).toBeGreaterThan(3_000);

    const targetBytes = Math.round(smallestBytes * 0.45);
    const resized = await runCompress(
      worker,
      file,
      baseSettings({
        targetBytes,
        format: "auto",
        minQuality: 30,
        allowResize: true,
      }),
      "resize-ok",
    );
    expect(resized.final.type).toBe("done");
    if (resized.final.type !== "done") {
      return;
    }
    expect(resized.final.format).toBe("jpeg");
    expect(resized.final.bytes).toBeLessThanOrEqual(targetBytes);
    expect(resized.final.width).toBeLessThan(800);
    expect(resized.final.height).toBeLessThan(600);
    expect(resized.final.width / resized.final.height).toBeCloseTo(800 / 600, 2);
    expect(resized.final.notes.join(" ")).toMatch(/resized/i);

    const impossible = await runCompress(
      worker,
      file,
      baseSettings({
        targetBytes: 100,
        format: "auto",
        minQuality: 30,
        allowResize: true,
      }),
      "resize-impossible",
    );
    expect(impossible.final.type).toBe("unreachable");
    // 1 initial round + at most 3 resize rounds, each capped at 7 encodes.
    expect(impossible.progress.length).toBeGreaterThan(7);
    expect(impossible.progress.length).toBeLessThanOrEqual(28);
  });

  it("returns typed errors for animated and unsupported files", async () => {
    const animated = new Blob([toArrayBuffer(buildPng({ width: 20, height: 20, chunks: [pngAnimatedControl()] }))], {
      type: "image/png",
    });
    const animatedRun = await runCompress(
      startWorker(),
      animated,
      baseSettings({ format: "auto" }),
      "animated",
    );
    expect(animatedRun.final).toMatchObject({ type: "error", code: "animated" });

    const gif = new Blob([toArrayBuffer(asciiBytes("GIF89a not really an image"))], {
      type: "image/gif",
    });
    const gifRun = await runCompress(
      startWorker(),
      gif,
      baseSettings({ format: "auto" }),
      "gif",
    );
    expect(gifRun.final).toMatchObject({ type: "error", code: "unsupported-format" });
  });
});
