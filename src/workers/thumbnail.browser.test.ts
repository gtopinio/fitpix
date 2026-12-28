import { afterEach, describe, expect, it } from "vitest";
import {
  asciiBytes,
  buildTiffOrientation,
  concatBytes,
  u16beBytes,
} from "../core/__fixtures__/image-builders";
import type { ThumbnailRequest, WorkerResponse } from "./protocol";

function createWorker(): Worker {
  return new Worker(new URL("./image.worker.ts", import.meta.url), { type: "module" });
}

function requestThumbnail(
  worker: Worker,
  file: Blob,
  maxEdge: number,
  jobId = "thumb-1",
): Promise<WorkerResponse> {
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<WorkerResponse>): void => {
      if (event.data.jobId !== jobId) {
        return;
      }
      worker.removeEventListener("message", onMessage);
      resolve(event.data);
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", (event) => reject(new Error(event.message)), {
      once: true,
    });
    const request: ThumbnailRequest = { type: "thumbnail", jobId, file, maxEdge };
    worker.postMessage(request);
  });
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

function insertExifOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  const tiff = buildTiffOrientation(orientation, "little");
  const payload = concatBytes(asciiBytes("Exif"), new Uint8Array([0, 0]), tiff);
  const app1 = concatBytes(new Uint8Array([0xff, 0xe1]), u16beBytes(payload.length + 2), payload);
  let insertAt = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) {
    const app0Length = ((jpeg[4] ?? 0) << 8) | (jpeg[5] ?? 0);
    insertAt = 4 + app0Length;
  }
  return concatBytes(jpeg.slice(0, insertAt), app1, jpeg.slice(insertAt));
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

describe("thumbnail worker", () => {
  it("applies EXIF orientation before scaling", async () => {
    const stored = await canvasBlob(
      400,
      200,
      (context) => {
        context.fillStyle = "#ff0000";
        context.fillRect(0, 0, 200, 200);
        context.fillStyle = "#0000ff";
        context.fillRect(200, 0, 200, 200);
      },
      "image/jpeg",
      0.95,
    );
    const orientedBytes = insertExifOrientation(new Uint8Array(await stored.arrayBuffer()), 6);
    const orientedBuffer = new ArrayBuffer(orientedBytes.byteLength);
    new Uint8Array(orientedBuffer).set(orientedBytes);
    const oriented = new Blob([orientedBuffer], { type: "image/jpeg" });

    const response = await requestThumbnail(startWorker(), oriented, 100);
    expect(response.type).toBe("thumbnail");
    if (response.type !== "thumbnail") {
      throw new Error(`Unexpected response: ${response.type}`);
    }
    // Stored 400x200 with orientation 6 displays upright as 200x400, scaled to 50x100.
    expect(response.width).toBe(50);
    expect(response.height).toBe(100);

    const pixels = await pixelsOf(response.blob);
    expect(pixels.width).toBe(50);
    expect(pixels.height).toBe(100);
    const top = sample(pixels, 25, 15);
    const bottom = sample(pixels, 25, 85);
    // Rotating 90 degrees clockwise moves the stored left (red) half to the top.
    expect(top.r).toBeGreaterThan(180);
    expect(top.b).toBeLessThan(80);
    expect(bottom.b).toBeGreaterThan(180);
    expect(bottom.r).toBeLessThan(80);
  });

  it("scales the longest edge down to maxEdge without upscaling", async () => {
    const wide = await canvasBlob(
      1000,
      500,
      (context) => {
        context.fillStyle = "#336699";
        context.fillRect(0, 0, 1000, 500);
      },
      "image/png",
    );
    const wideResponse = await requestThumbnail(startWorker(), wide, 100, "wide");
    expect(wideResponse).toMatchObject({ type: "thumbnail", width: 100, height: 50 });

    const small = await canvasBlob(
      80,
      60,
      (context) => {
        context.fillStyle = "#993366";
        context.fillRect(0, 0, 80, 60);
      },
      "image/png",
    );
    const smallResponse = await requestThumbnail(startWorker(), small, 200, "small");
    expect(smallResponse).toMatchObject({ type: "thumbnail", width: 80, height: 60 });
    if (smallResponse.type === "thumbnail") {
      expect(smallResponse.blob.type).toBe("image/png");
    }
  });

  it("keeps transparency in the thumbnail", async () => {
    const transparent = await canvasBlob(
      100,
      100,
      (context) => {
        context.clearRect(0, 0, 100, 100);
        context.fillStyle = "#ff0000";
        context.fillRect(0, 0, 50, 100);
      },
      "image/png",
    );
    const response = await requestThumbnail(startWorker(), transparent, 200);
    expect(response.type).toBe("thumbnail");
    if (response.type !== "thumbnail") {
      throw new Error(`Unexpected response: ${response.type}`);
    }
    expect(response.blob.type).toBe("image/png");
    const pixels = await pixelsOf(response.blob);
    const opaque = sample(pixels, 20, 50);
    const clear = sample(pixels, 80, 50);
    expect(opaque.a).toBe(255);
    expect(opaque.r).toBeGreaterThan(200);
    expect(clear.a).toBe(0);
  });

  it("returns a typed decode error for corrupt input", async () => {
    const corrupt = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], {
      type: "image/jpeg",
    });
    const response = await requestThumbnail(startWorker(), corrupt, 100, "corrupt-job");
    expect(response).toMatchObject({
      type: "error",
      jobId: "corrupt-job",
      code: "decode-failed",
    });
  });
});
