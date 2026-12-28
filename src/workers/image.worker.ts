// Image worker entry point: thumbnails and compression (D4).
import { THUMBNAIL_MAX_EDGE } from "@/core/config";
import { compressImage, type CompressOutcome } from "./compress";
import type {
  CompressRequest,
  DoneResponse,
  ErrorResponse,
  ProgressResponse,
  ThumbnailRequest,
  ThumbnailResponse,
  UnreachableResponse,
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
  try {
    const outcome: CompressOutcome = await compressImage(
      request.file,
      request.settings,
      (progress) => {
        const response: ProgressResponse = {
          type: "progress",
          jobId: request.jobId,
          attempt: progress.attempt,
          maxAttempts: progress.maxAttempts,
          bytes: progress.bytes,
          quality: progress.quality,
        };
        scope.postMessage(response);
      },
    );

    if (outcome.kind === "done") {
      const response: DoneResponse = {
        type: "done",
        jobId: request.jobId,
        blob: outcome.blob,
        format: outcome.format,
        bytes: outcome.bytes,
        width: outcome.width,
        height: outcome.height,
        notes: outcome.notes,
        keptOriginal: outcome.keptOriginal,
      };
      scope.postMessage(response);
      return;
    }
    if (outcome.kind === "unreachable") {
      const response: UnreachableResponse = {
        type: "unreachable",
        jobId: request.jobId,
        smallestBytes: outcome.smallestBytes,
        format: outcome.format,
      };
      scope.postMessage(response);
      return;
    }
    if (outcome.kind === "attention") {
      postError(
        request.jobId,
        "background-required",
        "Choose a background color before converting a transparent image to JPEG.",
      );
      return;
    }
    postError(request.jobId, outcome.code, outcome.message);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Image processing failed.";
    postError(request.jobId, "unknown", message);
  }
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
