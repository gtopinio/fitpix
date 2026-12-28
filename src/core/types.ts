// Shared data model for FitPix core. Pure TypeScript: no React, Next.js, or
// browser UI APIs.

export type InputFormat = "jpeg" | "png" | "webp" | "avif";
export type OutputFormat = "jpeg" | "webp" | "png";
export type LossyFormat = Exclude<OutputFormat, "png">;
export type FormatPreference = "auto" | OutputFormat;

export type Settings = {
  targetBytes: number;
  format: FormatPreference;
  stripMetadata: boolean;
  background?: string;
  minQuality?: number;
  allowResize: boolean;
};

export type FailureCode =
  | "unsupported-format"
  | "animated"
  | "too-many-pixels"
  | "decode-failed"
  | "encode-failed"
  | "worker-crashed"
  | "unknown";

export type QueueStatus =
  | { state: "ready" }
  | { state: "queued" }
  | { state: "processing"; attempt: number; maxAttempts: number }
  | {
      state: "done";
      blob: Blob;
      format: OutputFormat;
      bytes: number;
      width: number;
      height: number;
      notes: string[];
      keptOriginal: boolean;
    }
  | {
      state: "attention";
      reason: "unreachable-target";
      smallestBytes: number;
      format: OutputFormat;
    }
  | { state: "attention"; reason: "background-required" }
  | { state: "failed"; code: FailureCode; message: string };

export type QueueItem = {
  id: string;
  file: File;
  inputFormat: InputFormat;
  width?: number;
  height?: number;
  hasAlpha?: boolean;
  override?: Settings;
  selected: boolean;
  status: QueueStatus;
};
