// Typed worker protocol. Task 1.4 spike messages; expanded in task 3.1.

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
      quality: number;
      attempts: number;
      buffer: ArrayBuffer;
    }
  | {
      type: "error";
      id: number;
      message: string;
    };
