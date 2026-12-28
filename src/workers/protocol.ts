// Typed worker protocol (D4).
import type { OutputFormat, Settings } from "@/core/types";

export type WorkerErrorCode =
  | "unsupported-format"
  | "animated"
  | "too-many-pixels"
  | "decode-failed"
  | "encode-failed"
  | "background-required"
  | "unknown";

export type ThumbnailRequest = {
  type: "thumbnail";
  jobId: string;
  file: Blob;
  maxEdge?: number;
};

export type CompressRequest = {
  type: "compress";
  jobId: string;
  file: Blob;
  settings: Settings;
};

export type WorkerRequest = ThumbnailRequest | CompressRequest;

export type ThumbnailResponse = {
  type: "thumbnail";
  jobId: string;
  blob: Blob;
  width: number;
  height: number;
};

export type ProgressResponse = {
  type: "progress";
  jobId: string;
  attempt: number;
  maxAttempts: number;
  bytes: number;
  quality: number;
};

export type DoneResponse = {
  type: "done";
  jobId: string;
  blob: Blob;
  format: OutputFormat;
  bytes: number;
  width: number;
  height: number;
  notes: string[];
  keptOriginal: boolean;
};

export type UnreachableResponse = {
  type: "unreachable";
  jobId: string;
  smallestBytes: number;
  format: OutputFormat;
};

export type ErrorResponse = {
  type: "error";
  jobId: string;
  code: WorkerErrorCode;
  message: string;
};

export type WorkerResponse =
  | ThumbnailResponse
  | ProgressResponse
  | DoneResponse
  | UnreachableResponse
  | ErrorResponse;
