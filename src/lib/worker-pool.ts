// D4/D8 worker pool: applies the scheduler policy, cancels by terminating the
// worker, and recycles workers after large jobs or 20 completed jobs.
import {
  jobPixels,
  selectJobsToStart,
  shouldRecycleWorker,
  type DeviceProfile,
} from "@/core/scheduler";
import type { FailureCode, OutputFormat, Settings } from "@/core/types";
import type {
  CompressRequest,
  WorkerRequest,
  WorkerResponse,
} from "@/workers/protocol";

export type WorkerLike = {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onMessage: ((message: WorkerResponse) => void) | null;
  onError: ((message: string) => void) | null;
};

export function createBrowserWorker(): WorkerLike {
  const worker = new Worker(new URL("../workers/image.worker.ts", import.meta.url), {
    type: "module",
  });
  const like: WorkerLike = {
    onMessage: null,
    onError: null,
    postMessage: (message: WorkerRequest): void => {
      worker.postMessage(message);
    },
    terminate: (): void => {
      worker.terminate();
    },
  };
  worker.addEventListener("message", (event: MessageEvent) => {
    like.onMessage?.(event.data as WorkerResponse);
  });
  const handleError = (): void => {
    like.onError?.("The worker stopped unexpectedly.");
  };
  worker.addEventListener("error", handleError);
  worker.addEventListener("messageerror", handleError);
  return like;
}

export type PoolJob = {
  id: string;
  file: Blob;
  settings: Settings;
  width?: number;
  height?: number;
};

export type JobProgress = {
  attempt: number;
  maxAttempts: number;
  bytes: number;
  quality: number;
};

export type JobFinished =
  | {
      jobId: string;
      status: "done";
      blob: Blob;
      format: OutputFormat;
      bytes: number;
      width: number;
      height: number;
      notes: string[];
      keptOriginal: boolean;
    }
  | { jobId: string; status: "unreachable"; smallestBytes: number; format: OutputFormat }
  | { jobId: string; status: "attention"; reason: "background-required" }
  | { jobId: string; status: "failed"; code: FailureCode; message: string }
  | { jobId: string; status: "cancelled" };

export type WorkerPoolOptions = {
  device: DeviceProfile;
  cores: number;
  createWorker?: () => WorkerLike;
  onProgress?: (jobId: string, progress: JobProgress) => void;
  onFinished?: (result: JobFinished) => void;
};

type RunningJob = {
  job: PoolJob;
  token: number;
  entry: WorkerEntry;
};

type WorkerEntry = {
  worker: WorkerLike;
  current: RunningJob | null;
  completedJobs: number;
};

function toFinished(jobId: string, message: WorkerResponse): JobFinished | null {
  if (message.type === "done") {
    return {
      jobId,
      status: "done",
      blob: message.blob,
      format: message.format,
      bytes: message.bytes,
      width: message.width,
      height: message.height,
      notes: message.notes,
      keptOriginal: message.keptOriginal,
    };
  }
  if (message.type === "unreachable") {
    return {
      jobId,
      status: "unreachable",
      smallestBytes: message.smallestBytes,
      format: message.format,
    };
  }
  if (message.type === "error") {
    if (message.code === "background-required") {
      return { jobId, status: "attention", reason: "background-required" };
    }
    const code: FailureCode = message.code;
    return { jobId, status: "failed", code, message: message.message };
  }
  return null;
}

export class WorkerPool {
  private readonly device: DeviceProfile;
  private readonly cores: number;
  private readonly createWorker: () => WorkerLike;
  private readonly onProgress: WorkerPoolOptions["onProgress"];
  private readonly onFinished: WorkerPoolOptions["onFinished"];
  private readonly pending: PoolJob[] = [];
  private readonly running = new Map<string, RunningJob>();
  private readonly idle: WorkerEntry[] = [];
  private readonly entries = new Set<WorkerEntry>();
  private nextToken = 0;
  private disposed = false;
  private pumping = false;
  private pumpAgain = false;

  constructor(options: WorkerPoolOptions) {
    this.device = options.device;
    this.cores = options.cores;
    this.createWorker = options.createWorker ?? createBrowserWorker;
    this.onProgress = options.onProgress;
    this.onFinished = options.onFinished;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  get runningCount(): number {
    return this.running.size;
  }

  get workerCount(): number {
    return this.entries.size;
  }

  enqueue(jobs: readonly PoolJob[]): void {
    if (this.disposed) {
      return;
    }
    for (const job of jobs) {
      const running = this.running.get(job.id);
      if (running) {
        // Supersede: stop the old run silently; its late messages are ignored.
        this.running.delete(job.id);
        running.entry.current = null;
        this.destroyEntry(running.entry);
      }
      const pendingIndex = this.pending.findIndex((item) => item.id === job.id);
      if (pendingIndex >= 0) {
        this.pending[pendingIndex] = job;
      } else {
        this.pending.push(job);
      }
    }
    this.pump();
  }

  cancelJob(jobId: string): void {
    const pendingIndex = this.pending.findIndex((job) => job.id === jobId);
    if (pendingIndex >= 0) {
      this.pending.splice(pendingIndex, 1);
      this.onFinished?.({ jobId, status: "cancelled" });
      return;
    }
    const running = this.running.get(jobId);
    if (!running) {
      return;
    }
    this.running.delete(jobId);
    running.entry.current = null;
    this.destroyEntry(running.entry);
    this.onFinished?.({ jobId, status: "cancelled" });
    this.pump();
  }

  cancelAll(): void {
    const pendingJobs = this.pending.splice(0);
    const runningJobs = Array.from(this.running.values());
    this.running.clear();
    for (const entry of Array.from(this.entries)) {
      entry.current = null;
      this.destroyEntry(entry);
    }
    this.idle.length = 0;
    for (const job of pendingJobs) {
      this.onFinished?.({ jobId: job.id, status: "cancelled" });
    }
    for (const run of runningJobs) {
      this.onFinished?.({ jobId: run.job.id, status: "cancelled" });
    }
    this.pump();
  }

  dispose(): void {
    this.disposed = true;
    this.pending.length = 0;
    this.running.clear();
    this.idle.length = 0;
    for (const entry of Array.from(this.entries)) {
      entry.current = null;
      entry.worker.onMessage = null;
      entry.worker.onError = null;
      entry.worker.terminate();
    }
    this.entries.clear();
  }

  private createEntry(): WorkerEntry {
    const worker = this.createWorker();
    const entry: WorkerEntry = { worker, current: null, completedJobs: 0 };
    worker.onMessage = (message: WorkerResponse): void => {
      this.handleMessage(entry, message);
    };
    worker.onError = (message: string): void => {
      this.handleError(entry, message);
    };
    this.entries.add(entry);
    return entry;
  }

  private destroyEntry(entry: WorkerEntry): void {
    const idleIndex = this.idle.indexOf(entry);
    if (idleIndex >= 0) {
      this.idle.splice(idleIndex, 1);
    }
    this.entries.delete(entry);
    entry.worker.onMessage = null;
    entry.worker.onError = null;
    entry.worker.terminate();
  }

  private handleMessage(entry: WorkerEntry, message: WorkerResponse): void {
    if (this.disposed) {
      return;
    }
    const current = entry.current;
    if (current === null) {
      // Stale message from an idle, cancelled, or recycled worker.
      return;
    }
    if (message.jobId !== current.job.id) {
      // Stale message for a different or superseded job id.
      return;
    }
    if (message.type === "progress") {
      this.onProgress?.(current.job.id, {
        attempt: message.attempt,
        maxAttempts: message.maxAttempts,
        bytes: message.bytes,
        quality: message.quality,
      });
      return;
    }
    const finished = toFinished(current.job.id, message);
    if (finished === null) {
      return;
    }

    entry.current = null;
    if (this.running.get(current.job.id) === current) {
      this.running.delete(current.job.id);
    }
    entry.completedJobs += 1;
    if (shouldRecycleWorker(jobPixels(current.job), entry.completedJobs)) {
      this.destroyEntry(entry);
    } else {
      this.idle.push(entry);
    }
    this.onFinished?.(finished);
    this.pump();
  }

  private handleError(entry: WorkerEntry, message: string): void {
    if (this.disposed) {
      return;
    }
    const current = entry.current;
    entry.current = null;
    this.destroyEntry(entry);
    if (current !== null) {
      if (this.running.get(current.job.id) === current) {
        this.running.delete(current.job.id);
      }
      this.onFinished?.({
        jobId: current.job.id,
        status: "failed",
        code: "worker-crashed",
        message: message || "The worker stopped unexpectedly.",
      });
      this.pump();
    }
  }

  private pump(): void {
    if (this.disposed) {
      return;
    }
    if (this.pumping) {
      this.pumpAgain = true;
      return;
    }
    this.pumping = true;
    try {
      do {
        this.pumpAgain = false;
        this.pumpOnce();
      } while (this.pumpAgain && !this.disposed);
    } finally {
      this.pumping = false;
    }
  }

  private pumpOnce(): void {
    const runningJobs = Array.from(this.running.values()).map((run) => run.job);
    const ids = selectJobsToStart(this.pending, runningJobs, this.device, this.cores);
    for (const id of ids) {
      const index = this.pending.findIndex((job) => job.id === id);
      if (index < 0) {
        continue;
      }
      const job = this.pending[index];
      if (!job) {
        continue;
      }
      this.pending.splice(index, 1);

      let entry = this.idle.pop();
      if (!entry) {
        try {
          entry = this.createEntry();
        } catch {
          this.onFinished?.({
            jobId: job.id,
            status: "failed",
            code: "worker-crashed",
            message: "Could not start a worker for this image.",
          });
          continue;
        }
      }
      const run: RunningJob = { job, token: ++this.nextToken, entry };
      entry.current = run;
      this.running.set(job.id, run);
      const request: CompressRequest = {
        type: "compress",
        jobId: job.id,
        file: job.file,
        settings: job.settings,
      };
      entry.worker.postMessage(request);
    }
  }
}
