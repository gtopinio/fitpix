// Sequential thumbnail requests to a dedicated image worker. Results are
// Blobs; callers own any object URLs they create from them.
import type { ThumbnailRequest, WorkerResponse } from "@/workers/protocol";

export type ThumbnailResult = {
  blob: Blob;
  width: number;
  height: number;
};

type PendingRequest = {
  file: Blob;
  maxEdge: number | undefined;
  resolve: (result: ThumbnailResult) => void;
  reject: (error: Error) => void;
};

class ThumbnailClient {
  private worker: Worker | null = null;
  private readonly queue: PendingRequest[] = [];
  private current: { jobId: string; pending: PendingRequest } | null = null;
  private counter = 0;

  request(file: Blob, maxEdge?: number): Promise<ThumbnailResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ file, maxEdge, resolve, reject });
      this.pump();
    });
  }

  dispose(): void {
    const error = new Error("Thumbnail generation stopped.");
    if (this.current) {
      this.current.pending.reject(error);
      this.current = null;
    }
    for (const pending of this.queue.splice(0)) {
      pending.reject(error);
    }
    this.worker?.terminate();
    this.worker = null;
  }

  private ensureWorker(): Worker {
    if (this.worker !== null) {
      return this.worker;
    }
    const worker = new Worker(new URL("../workers/image.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent) => {
      this.handleMessage(event.data as WorkerResponse);
    });
    worker.addEventListener("error", () => {
      this.handleWorkerFailure();
    });
    worker.addEventListener("messageerror", () => {
      this.handleWorkerFailure();
    });
    this.worker = worker;
    return worker;
  }

  private handleMessage(message: WorkerResponse): void {
    const current = this.current;
    if (current === null || message.jobId !== current.jobId) {
      return;
    }
    if (message.type === "thumbnail") {
      this.current = null;
      current.pending.resolve({
        blob: message.blob,
        width: message.width,
        height: message.height,
      });
      this.pump();
      return;
    }
    if (message.type === "error") {
      this.current = null;
      current.pending.reject(new Error(message.message));
      this.pump();
    }
  }

  private handleWorkerFailure(): void {
    const current = this.current;
    this.current = null;
    this.worker?.terminate();
    this.worker = null;
    current?.pending.reject(new Error("The preview worker stopped unexpectedly."));
    this.pump();
  }

  private pump(): void {
    if (this.current !== null) {
      return;
    }
    const pending = this.queue.shift();
    if (!pending) {
      return;
    }
    const jobId = `thumbnail-${this.counter + 1}`;
    this.counter += 1;
    this.current = { jobId, pending };
    const request: ThumbnailRequest = {
      type: "thumbnail",
      jobId,
      file: pending.file,
      ...(pending.maxEdge !== undefined ? { maxEdge: pending.maxEdge } : {}),
    };
    try {
      this.ensureWorker().postMessage(request);
    } catch (error: unknown) {
      this.current = null;
      pending.reject(error instanceof Error ? error : new Error("Could not start the preview worker."));
      this.pump();
    }
  }
}

export const thumbnailClient = new ThumbnailClient();
