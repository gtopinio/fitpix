// Typed worker protocol. Task 1.4/1.5 spike messages; expanded in task 3.1.

export type SpikeDecodePath = "canvas" | "wasm";

export type SpikeRequest = {
  type: "spike-jpeg";
  id: number;
  jpeg: ArrayBuffer;
  targetBytes: number;
};

export type SpikeResponse =
  | {
      type: "progress";
      id: number;
      attempt: number;
      maxAttempts: number;
      bytes: number;
      quality: number;
    }
  | {
      type: "done";
      id: number;
      inputBytes: number;
      outputBytes: number;
      width: number;
      height: number;
      quality: number;
      attempts: number;
      decodePath: SpikeDecodePath;
      elapsedMs: number;
      buffer: ArrayBuffer;
    }
  | {
      type: "error";
      id: number;
      message: string;
    };
