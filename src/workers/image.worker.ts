// Image worker entry point: thumbnails (task 3.1) and compression (task 3.2).
import { THUMBNAIL_MAX_EDGE } from "@/core/config";
import type {
  CompressRequest,
  ErrorResponse,
  ThumbnailRequest,
  ThumbnailResponse,
  WorkerRequest,
  WorkerResponse,
} from "./protocol";
import { makeThumbnail } from "./thumbnail";

type WorkerScope = {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
};

const scope = globalThis as unknown as WorkerScope;

function postError(jobId: string, code: ErrorResponse["code"], message: string): void {
  const response: ErrorResponse = { type: "error", jobId, code, message };
  scope.postMessage(response);
}

async function handleThumbnail(request: ThumbnailRequest): Promise<void> {
  try {
    const thumbnail = await makeThumbnail(request.file, request.maxEdge ?? THUMBNAIL_MAX_EDGE);
    const response: ThumbnailResponse = {
      type: "thumbnail",
      jobId: request.jobId,
      blob: thumbnail.blob,
      width: thumbnail.width,
      height: thumbnail.height,
    };
    scope.postMessage(response);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not create a thumbnail.";
    postError(request.jobId, "decode-failed", message);
  }
}

async function handleCompress(request: CompressRequest): Promise<void> {
  // Implemented in task 3.2.
  postError(request.jobId, "unknown", "Compression is not implemented yet.");
}

scope.onmessage = (event: MessageEvent<WorkerRequest>): void => {
  const request = event.data;
  if (request === null || typeof request !== "object") {
    return;
  }
  if (request.type === "thumbnail") {
    void handleThumbnail(request);
  } else if (request.type === "compress") {
    void handleCompress(request);
  }
};
