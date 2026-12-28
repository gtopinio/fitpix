import { describe, expect, it } from "vitest";
import type { Settings } from "@/core/types";
import type { WorkerRequest, WorkerResponse } from "@/workers/protocol";
import {
  WorkerPool,
  type JobFinished,
  type JobProgress,
  type PoolJob,
  type WorkerLike,
} from "./worker-pool";

class FakeWorker implements WorkerLike {
  onMessage: ((message: WorkerResponse) => void) | null = null;
  onError: ((message: string) => void) | null = null;
  readonly posted: WorkerRequest[] = [];
  terminated = false;

  postMessage(message: WorkerRequest): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: WorkerResponse): void {
    this.onMessage?.(message);
  }

  crash(message = "worker crashed"): void {
    this.onError?.(message);
  }
}

const baseSettings: Settings = {
  targetBytes: 100_000,
  format: "auto",
  stripMetadata: false,
  allowResize: false,
};

function makeJob(id: string, megapixels = 1): PoolJob {
  return {
    id,
    file: new Blob(["x"]),
    settings: baseSettings,
    width: megapixels * 1000,
    height: 1000,
  };
}

function doneResponse(jobId: string): WorkerResponse {
  return {
    type: "done",
    jobId,
    blob: new Blob(["result"]),
    format: "jpeg",
    bytes: 100,
    width: 10,
    height: 10,
    notes: [],
    keptOriginal: false,
  };
}

function harness(cores = 8, device: "desktop" | "mobile" = "desktop") {
  const workers: FakeWorker[] = [];
  const finished: JobFinished[] = [];
  const progress: { jobId: string; progress: JobProgress }[] = [];
  const pool = new WorkerPool({
    device,
    cores,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    onProgress: (jobId, value) => progress.push({ jobId, progress: value }),
    onFinished: (result) => finished.push(result),
  });
  return { pool, workers, finished, progress };
}

function lastRequest(worker: FakeWorker): WorkerRequest | undefined {
  return worker.posted[worker.posted.length - 1];
}

describe("WorkerPool scheduling and results", () => {
  it("runs queued jobs, reuses an idle worker, and maps results", () => {
    const { pool, workers, finished, progress } = harness(2); // 1 worker
    pool.enqueue([makeJob("a"), makeJob("b")]);

    expect(workers).toHaveLength(1);
    expect(workers[0]?.posted).toHaveLength(1);
    expect(lastRequest(workers[0] ?? new FakeWorker())).toMatchObject({
      type: "compress",
      jobId: "a",
    });

    workers[0]?.emit({
      type: "progress",
      jobId: "a",
      attempt: 1,
      maxAttempts: 7,
      bytes: 500,
      quality: 77,
    });
    expect(progress).toEqual([
      { jobId: "a", progress: { attempt: 1, maxAttempts: 7, bytes: 500, quality: 77 } },
    ]);

    workers[0]?.emit(doneResponse("a"));
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ jobId: "a", status: "done", bytes: 100 });
    expect(workers).toHaveLength(1);
    expect(lastRequest(workers[0] ?? new FakeWorker())).toMatchObject({ jobId: "b" });

    workers[0]?.emit(doneResponse("b"));
    expect(finished.map((item) => `${item.jobId}:${item.status}`)).toEqual(["a:done", "b:done"]);
  });

  it("limits concurrent workers to the device worker count", () => {
    const { pool, workers, finished } = harness(8); // 4 workers on desktop
    pool.enqueue([makeJob("a"), makeJob("b"), makeJob("c"), makeJob("d"), makeJob("e")]);

    expect(workers).toHaveLength(4);
    expect(pool.runningCount).toBe(4);
    expect(pool.pendingCount).toBe(1);

    workers[0]?.emit(doneResponse("a"));
    expect(workers).toHaveLength(4);
    expect(lastRequest(workers[0] ?? new FakeWorker())).toMatchObject({ jobId: "e" });
    expect(finished.map((item) => item.jobId)).toEqual(["a"]);
  });

  it("runs unknown-dimension jobs alone", () => {
    const { pool, workers } = harness(8);
    const unknown: PoolJob = { id: "unknown", file: new Blob(["x"]), settings: baseSettings };
    pool.enqueue([unknown, makeJob("small")]);

    expect(workers).toHaveLength(1);
    expect(workers[0]?.posted).toHaveLength(1);
    expect(lastRequest(workers[0] ?? new FakeWorker())).toMatchObject({ jobId: "unknown" });

    workers[0]?.emit(doneResponse("unknown"));
    expect(lastRequest(workers[0] ?? new FakeWorker())).toMatchObject({ jobId: "small" });
  });
});

describe("WorkerPool stale messages", () => {
  it("ignores messages for a different job id and duplicates after completion", () => {
    const { pool, workers, finished, progress } = harness(2);
    pool.enqueue([makeJob("a")]);
    const worker = workers[0];
    if (!worker) throw new Error("missing worker");

    worker.emit(doneResponse("other-job"));
    worker.emit({
      type: "progress",
      jobId: "other-job",
      attempt: 1,
      maxAttempts: 7,
      bytes: 1,
      quality: 50,
    });
    expect(finished).toEqual([]);
    expect(progress).toEqual([]);
    expect(pool.runningCount).toBe(1);

    worker.emit(doneResponse("a"));
    worker.emit(doneResponse("a"));
    worker.emit({
      type: "progress",
      jobId: "a",
      attempt: 2,
      maxAttempts: 7,
      bytes: 10,
      quality: 60,
    });
    expect(finished).toHaveLength(1);
    expect(progress).toEqual([]);
  });

  it("ignores late messages from a cancelled worker and spawns a fresh worker", () => {
    const { pool, workers, finished } = harness(2);
    pool.enqueue([makeJob("a")]);
    const oldWorker = workers[0];
    if (!oldWorker) throw new Error("missing worker");

    pool.cancelJob("a");
    expect(oldWorker.terminated).toBe(true);
    expect(finished).toEqual([{ jobId: "a", status: "cancelled" }]);

    // A message arriving after cancellation is ignored.
    oldWorker.emit(doneResponse("a"));
    expect(finished).toHaveLength(1);

    // Re-enqueueing the same job id uses a brand new worker.
    pool.enqueue([makeJob("a")]);
    expect(workers).toHaveLength(2);
    const newWorker = workers[1];
    if (!newWorker) throw new Error("missing worker");
    expect(newWorker.posted).toHaveLength(1);

    oldWorker.emit(doneResponse("a"));
    expect(finished).toHaveLength(1);

    newWorker.emit(doneResponse("a"));
    expect(finished).toHaveLength(2);
    expect(finished[1]).toMatchObject({ jobId: "a", status: "done" });
  });

  it("cancels pending jobs without starting them", () => {
    const { pool, workers, finished } = harness(2); // 1 worker
    pool.enqueue([makeJob("a"), makeJob("b")]);
    pool.cancelJob("b");
    expect(finished).toEqual([{ jobId: "b", status: "cancelled" }]);

    workers[0]?.emit(doneResponse("a"));
    expect(workers).toHaveLength(1);
    expect(workers[0]?.posted).toHaveLength(1);
  });

  it("ignores late messages after a job is superseded by a new enqueue with the same id", () => {
    const { pool, workers, finished } = harness(2);
    pool.enqueue([makeJob("a")]);
    const oldWorker = workers[0];
    if (!oldWorker) throw new Error("missing worker");

    const replacement = makeJob("a");
    replacement.settings = { ...baseSettings, targetBytes: 50_000 };
    pool.enqueue([replacement]);

    expect(oldWorker.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    const newWorker = workers[1];
    if (!newWorker) throw new Error("missing worker");
    expect(lastRequest(newWorker)).toMatchObject({
      type: "compress",
      jobId: "a",
      settings: { targetBytes: 50_000 },
    });

    oldWorker.emit(doneResponse("a"));
    expect(finished).toEqual([]);
    newWorker.emit(doneResponse("a"));
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ jobId: "a", status: "done" });
  });
});

describe("WorkerPool crash recovery and recycling", () => {
  it("fails the crashed job and finishes the rest of the batch on a new worker", () => {
    const { pool, workers, finished } = harness(2); // 1 worker
    pool.enqueue([makeJob("a"), makeJob("b")]);
    const firstWorker = workers[0];
    if (!firstWorker) throw new Error("missing worker");

    firstWorker.crash("boom");
    expect(firstWorker.terminated).toBe(true);
    expect(finished).toEqual([
      {
        jobId: "a",
        status: "failed",
        code: "worker-crashed",
        message: "boom",
      },
    ]);
    expect(workers).toHaveLength(2);
    const secondWorker = workers[1];
    if (!secondWorker) throw new Error("missing worker");
    expect(lastRequest(secondWorker)).toMatchObject({ type: "compress", jobId: "b" });

    secondWorker.emit(doneResponse("b"));
    expect(finished).toHaveLength(2);
    expect(finished[1]).toMatchObject({ jobId: "b", status: "done" });
  });

  it("recycles a worker after a job over 24 MP", () => {
    const { pool, workers } = harness(2);
    pool.enqueue([makeJob("big", 30)]);
    expect(workers).toHaveLength(1);
    const firstWorker = workers[0];
    if (!firstWorker) throw new Error("missing worker");

    firstWorker.emit(doneResponse("big"));
    expect(firstWorker.terminated).toBe(true);

    pool.enqueue([makeJob("next", 1)]);
    expect(workers).toHaveLength(2);
  });

  it("recycles a worker after 20 completed jobs", () => {
    const { pool, workers, finished } = harness(2);
    for (let i = 0; i < 20; i += 1) {
      pool.enqueue([makeJob(`job-${i}`)]);
      const worker = workers[workers.length - 1];
      worker?.emit(doneResponse(`job-${i}`));
    }
    expect(finished).toHaveLength(20);
    expect(workers).toHaveLength(1);
    expect(workers[0]?.terminated).toBe(true);

    pool.enqueue([makeJob("job-20")]);
    expect(workers).toHaveLength(2);
    expect(workers[1]?.posted).toHaveLength(1);
  });
});

describe("WorkerPool cancelAll and dispose", () => {
  it("cancels running and pending jobs and terminates every worker", () => {
    const { pool, workers, finished } = harness(2); // 1 worker
    pool.enqueue([makeJob("a"), makeJob("b"), makeJob("c")]);
    pool.cancelAll();

    expect(pool.runningCount).toBe(0);
    expect(pool.pendingCount).toBe(0);
    expect(workers.every((worker) => worker.terminated)).toBe(true);
    expect(finished.map((item) => `${item.jobId}:${item.status}`)).toEqual([
      "b:cancelled",
      "c:cancelled",
      "a:cancelled",
    ]);
  });

  it("maps background-required to attention and unreachable to its status", () => {
    const { pool, workers, finished } = harness(2);
    pool.enqueue([makeJob("a"), makeJob("b")]);
    const worker = workers[0];
    if (!worker) throw new Error("missing worker");

    worker.emit({
      type: "error",
      jobId: "a",
      code: "background-required",
      message: "Choose a background color.",
    });
    expect(finished[0]).toEqual({
      jobId: "a",
      status: "attention",
      reason: "background-required",
    });

    worker.emit({
      type: "unreachable",
      jobId: "b",
      smallestBytes: 500_000,
      format: "webp",
    });
    expect(finished[1]).toEqual({
      jobId: "b",
      status: "unreachable",
      smallestBytes: 500_000,
      format: "webp",
    });
  });

  it("stops processing after dispose", () => {
    const { pool, workers, finished } = harness(2);
    pool.enqueue([makeJob("a")]);
    pool.dispose();
    expect(workers[0]?.terminated).toBe(true);
    workers[0]?.emit(doneResponse("a"));
    pool.enqueue([makeJob("b")]);
    expect(finished).toEqual([]);
    expect(workers).toHaveLength(1);
  });
});
