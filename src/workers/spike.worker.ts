// Task 1.4 feasibility spike: JPEG decode and jSquash encode both run inside a
// module worker. Replaced by the real pipeline in task group 3.
import decodeJpeg from "@jsquash/jpeg/decode";
import encodeJpeg from "@jsquash/jpeg/encode";
import type { SpikeRequest, SpikeResponse } from "./protocol";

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

async function runSpike(id: number, jpeg: ArrayBuffer, targetBytes: number): Promise<void> {
  const imageData = await decodeJpeg(jpeg.slice(0));

  let low = MIN_QUALITY;
  let high = MAX_QUALITY;
  let attempts = 0;
  let best: { buffer: ArrayBuffer; quality: number } | null = null;

  while (low <= high && attempts < MAX_ATTEMPTS) {
    const quality = Math.floor((low + high) / 2);
    const buffer = await encodeJpeg(imageData, { quality });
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
      quality: best.quality,
      attempts,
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
