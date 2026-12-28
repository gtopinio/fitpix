// Task 1.4/1.5 feasibility spike: JPEG decode and jSquash encode both run in
// a module worker. Replaced by the real pipeline in task group 3.
import decodeJpeg from "@jsquash/jpeg/decode";
import encodeJpeg from "@jsquash/jpeg/encode";
import type { SpikeDecodePath, SpikeRequest, SpikeResponse } from "./protocol";

type WorkerScope = {
  onmessage: ((event: MessageEvent<SpikeRequest>) => void) | null;
  postMessage(message: SpikeResponse, transfer?: Transferable[]): void;
};

const scope = globalThis as unknown as WorkerScope;

const MIN_QUALITY = 30;
const MAX_QUALITY = 95;
const MAX_ATTEMPTS = 7;

function post(message: SpikeResponse, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

type Decoded = {
  imageData: ImageData;
  decodePath: SpikeDecodePath;
  width: number;
  height: number;
};

// D5 decode path: createImageBitmap + OffscreenCanvas. Falls back to the
// jSquash WASM decoder only where the worker has no OffscreenCanvas.
async function decodeToImageData(jpeg: ArrayBuffer): Promise<Decoded> {
  if (typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Offscreen 2D canvas is not available in this worker.");
      }
      context.drawImage(bitmap, 0, 0);
      const imageData = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return {
        imageData,
        decodePath: "canvas",
        width: bitmap.width,
        height: bitmap.height,
      };
    } finally {
      bitmap.close();
    }
  }
  const imageData = await decodeJpeg(jpeg.slice(0));
  return {
    imageData,
    decodePath: "wasm",
    width: imageData.width,
    height: imageData.height,
  };
}

async function runSpike(id: number, jpeg: ArrayBuffer, targetBytes: number): Promise<void> {
  const startedAt = performance.now();
  const decoded = await decodeToImageData(jpeg);

  let low = MIN_QUALITY;
  let high = MAX_QUALITY;
  let attempts = 0;
  let best: { buffer: ArrayBuffer; quality: number } | null = null;

  while (low <= high && attempts < MAX_ATTEMPTS) {
    const quality = Math.floor((low + high) / 2);
    const buffer = await encodeJpeg(decoded.imageData, { quality });
    attempts += 1;
    post({
      type: "progress",
      id,
      attempt: attempts,
      maxAttempts: MAX_ATTEMPTS,
      bytes: buffer.byteLength,
      quality,
    });

    if (buffer.byteLength <= targetBytes) {
      best = { buffer, quality };
      if (buffer.byteLength >= targetBytes * 0.95) {
        break;
      }
      low = quality + 1;
    } else {
      high = quality - 1;
    }
  }

  if (!best) {
    post({
      type: "error",
      id,
      message: `Target of ${targetBytes} bytes was not reachable above quality ${MIN_QUALITY}.`,
    });
    return;
  }

  post(
    {
      type: "done",
      id,
      inputBytes: jpeg.byteLength,
      outputBytes: best.buffer.byteLength,
      width: decoded.width,
      height: decoded.height,
      quality: best.quality,
      attempts,
      decodePath: decoded.decodePath,
      elapsedMs: Math.round(performance.now() - startedAt),
      buffer: best.buffer,
    },
    [best.buffer],
  );
}

scope.onmessage = (event: MessageEvent<SpikeRequest>): void => {
  const request = event.data;
  if (request.type !== "spike-jpeg") {
    return;
  }
  runSpike(request.id, request.jpeg, request.targetBytes).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unexpected worker error.";
    post({ type: "error", id: request.id, message });
  });
};
