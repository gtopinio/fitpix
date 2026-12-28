import type { SpikeDecodePath, SpikeRequest, SpikeResponse } from "@/workers/protocol";

export type SpikeProgress = {
  attempt: number;
  maxAttempts: number;
  bytes: number;
  quality: number;
};

export type SpikeResult = {
  inputBytes: number;
  outputBytes: number;
  width: number;
  height: number;
  quality: number;
  attempts: number;
  decodePath: SpikeDecodePath;
  elapsedMs: number;
  blob: Blob;
};

export function runJpegSpike(
  jpeg: ArrayBuffer,
  targetBytes: number,
  onProgress?: (progress: SpikeProgress) => void,
): Promise<SpikeResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/spike.worker.ts", import.meta.url), {
      type: "module",
    });
    const id = Date.now();
    const stop = (): void => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<SpikeResponse>): void => {
      const message = event.data;
      if (message.type === "progress") {
        onProgress?.({
          attempt: message.attempt,
          maxAttempts: message.maxAttempts,
          bytes: message.bytes,
          quality: message.quality,
        });
        return;
      }
      if (message.type === "done") {
        stop();
        resolve({
          inputBytes: message.inputBytes,
          outputBytes: message.outputBytes,
          width: message.width,
          height: message.height,
          quality: message.quality,
          attempts: message.attempts,
          decodePath: message.decodePath,
          elapsedMs: message.elapsedMs,
          blob: new Blob([message.buffer], { type: "image/jpeg" }),
        });
        return;
      }
      stop();
      reject(new Error(message.message));
    };
    worker.onerror = (event: ErrorEvent): void => {
      stop();
      reject(new Error(event.message || "The worker failed to start."));
    };

    const request: SpikeRequest = { type: "spike-jpeg", id, jpeg, targetBytes };
    worker.postMessage(request, [jpeg]);
  });
}
