import { describe, expect, it } from "vitest";
import type { QueueItem, Settings } from "@/core/types";
import {
  createQueueStore,
  effectiveSettings,
  type PoolCallbacks,
  type PoolLike,
  type QueueItemInput,
  type QueueState,
} from "./queue-store";
import type { JobFinished, JobProgress, PoolJob } from "./worker-pool";

class FakePool implements PoolLike {
  readonly callbacks: PoolCallbacks;
  readonly enqueued: PoolJob[][] = [];
  readonly cancelledJobs: string[] = [];
  cancelAllCount = 0;
  disposed = false;

  constructor(callbacks: PoolCallbacks) {
    this.callbacks = callbacks;
  }

  enqueue(jobs: readonly PoolJob[]): void {
    this.enqueued.push([...jobs]);
  }

  cancelJob(jobId: string): void {
    this.cancelledJobs.push(jobId);
  }

  cancelAll(): void {
    this.cancelAllCount += 1;
  }

  dispose(): void {
    this.disposed = true;
  }

  finish(result: JobFinished): void {
    this.callbacks.onFinished(result);
  }

  progress(jobId: string, progress: JobProgress): void {
    this.callbacks.onProgress(jobId, progress);
  }
}

type Harness = {
  store: ReturnType<typeof createQueueStore>;
  pool: FakePool;
  notifications: () => number;
  snapshot: () => QueueState;
  item: (id: string) => QueueItem;
};

function harness(defaults: Partial<Settings> = { targetBytes: 500_000 }): Harness {
  let pool: FakePool | null = null;
  const store = createQueueStore({
    device: "desktop",
    cores: 4,
    defaults,
    createPool: (callbacks) => {
      pool = new FakePool(callbacks);
      return pool;
    },
  });
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });
  if (pool === null) {
    throw new Error("pool was not created");
  }
  const createdPool: FakePool = pool;
  return {
    store,
    pool: createdPool,
    notifications: () => notifications,
    snapshot: () => store.getSnapshot(),
    item: (id) => {
      const found = store.getSnapshot().items.find((candidate) => candidate.id === id);
      if (!found) {
        throw new Error(`missing item ${id}`);
      }
      return found;
    },
  };
}

function input(id: string, overrides: Partial<QueueItemInput> = {}): QueueItemInput {
  return {
    id,
    file: new File([`content-${id}`], `${id}.jpg`, { type: "image/jpeg" }),
    inputFormat: "jpeg",
    width: 1000,
    height: 1000,
    ...overrides,
  };
}

function doneResult(jobId: string, overrides: Partial<Extract<JobFinished, { status: "done" }>> = {}): JobFinished {
  return {
    jobId,
    status: "done",
    blob: new Blob(["output"]),
    format: "jpeg",
    bytes: 1_234,
    width: 100,
    height: 100,
    notes: [],
    keptOriginal: false,
    ...overrides,
  };
}

function markDone(pool: FakePool, jobId: string, overrides: Partial<Extract<JobFinished, { status: "done" }>> = {}): void {
  pool.progress(jobId, { attempt: 1, maxAttempts: 7, bytes: 2_000, quality: 77 });
  pool.finish(doneResult(jobId, overrides));
}

describe("queue store: adding, processing, and status changes", () => {
  it("adds items as ready and queues them with the effective default settings", () => {
    const { store, pool, notifications } = harness();
    store.addItems([input("a"), input("b", { inputFormat: "png" })]);

    expect(store.getSnapshot().items.map((item) => [item.id, item.status.state])).toEqual([
      ["a", "ready"],
      ["b", "ready"],
    ]);
    expect(notifications()).toBeGreaterThan(0);
    expect(store.getSnapshot().defaults).toEqual({
      targetBytes: 500_000,
      format: "auto",
      stripMetadata: false,
      allowResize: false,
    });

    store.start();
    expect(store.getSnapshot().items.every((item) => item.status.state === "queued")).toBe(true);
    expect(pool.enqueued).toHaveLength(1);
    const jobs = pool.enqueued[0] ?? [];
    expect(jobs.map((job) => job.id)).toEqual(["a", "b"]);
    expect(jobs[0]?.settings).toEqual(store.getSnapshot().defaults);
    expect(jobs[0]?.width).toBe(1000);
    expect(jobs[0]?.height).toBe(1000);
  });

  it("moves items through processing to done, attention, and failed states", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b"), input("c"), input("d")]);
    store.start();

    pool.progress("a", { attempt: 2, maxAttempts: 7, bytes: 900, quality: 68 });
    expect(item("a").status).toEqual({ state: "processing", attempt: 2, maxAttempts: 7 });

    pool.finish(doneResult("a", { bytes: 2_000, width: 800, height: 600 }));
    expect(item("a").status).toEqual({
      state: "done",
      blob: expect.any(Blob) as Blob,
      format: "jpeg",
      bytes: 2_000,
      width: 800,
      height: 600,
      notes: [],
      keptOriginal: false,
    });

    pool.finish({
      jobId: "b",
      status: "unreachable",
      smallestBytes: 600_000,
      format: "webp",
    });
    expect(item("b").status).toEqual({
      state: "attention",
      reason: "unreachable-target",
      smallestBytes: 600_000,
      format: "webp",
    });

    pool.finish({ jobId: "c", status: "attention", reason: "background-required" });
    expect(item("c").status).toEqual({
      state: "attention",
      reason: "background-required",
    });

    pool.finish({
      jobId: "d",
      status: "failed",
      code: "decode-failed",
      message: "Could not decode.",
    });
    expect(item("d").status).toEqual({
      state: "failed",
      code: "decode-failed",
      message: "Could not decode.",
    });
  });

  it("keeps existing results when more images are added and ignores duplicate ids", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a")]);
    store.start();
    markDone(pool, "a");

    store.addItems([input("a"), input("b")]);
    expect(store.getSnapshot().items.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(item("a").status.state).toBe("done");
    expect(item("b").status.state).toBe("ready");
  });

  it("does not start when the target is invalid", () => {
    const { store, pool } = harness({ targetBytes: 0 });
    store.addItems([input("a")]);
    store.start();

    expect(pool.enqueued).toEqual([]);
    expect(store.getSnapshot().items[0]?.status.state).toBe("ready");
  });

  it("returns unfinished images to ready on cancel and keeps finished results", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b"), input("c")]);
    store.start();

    markDone(pool, "a");
    pool.progress("b", { attempt: 1, maxAttempts: 7, bytes: 100, quality: 70 });

    store.cancelAll();
    expect(pool.cancelAllCount).toBe(1);
    expect(item("a").status.state).toBe("done");
    expect(item("b").status.state).toBe("ready");
    expect(item("c").status.state).toBe("ready");

    // Late cancelled callbacks do not disturb finished or ready items.
    pool.finish({ jobId: "a", status: "cancelled" });
    pool.finish({ jobId: "b", status: "cancelled" });
    expect(item("a").status.state).toBe("done");
    expect(item("b").status.state).toBe("ready");
  });

  it("ignores stale results for items that are not queued or processing", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a")]);
    pool.finish(doneResult("a"));
    expect(item("a").status.state).toBe("ready");

    store.start();
    store.cancelAll();
    pool.finish(doneResult("a"));
    expect(item("a").status.state).toBe("ready");

    pool.finish(doneResult("missing"));
    expect(store.getSnapshot().items).toHaveLength(1);
  });
});

describe("queue store: removal", () => {
  it("cancels the job of a removed processing item and keeps the batch going", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b")]);
    store.start();
    pool.progress("a", { attempt: 1, maxAttempts: 7, bytes: 100, quality: 70 });

    store.removeItem("a");
    expect(pool.cancelledJobs).toEqual(["a"]);
    expect(store.getSnapshot().items.map((entry) => entry.id)).toEqual(["b"]);

    pool.finish(doneResult("a"));
    pool.finish(doneResult("b"));
    expect(store.getSnapshot().items).toHaveLength(1);
    expect(item("b").status.state).toBe("done");
  });

  it("removes only failed items with removeFailed", () => {
    const { store, pool } = harness();
    store.addItems([input("a"), input("b"), input("c")]);
    store.start();
    markDone(pool, "a");
    pool.finish({ jobId: "b", status: "failed", code: "decode-failed", message: "Bad file" });
    pool.finish({
      jobId: "c",
      status: "unreachable",
      smallestBytes: 900_000,
      format: "jpeg",
    });

    store.removeFailed();
    expect(store.getSnapshot().items.map((entry) => [entry.id, entry.status.state])).toEqual([
      ["a", "done"],
      ["c", "attention"],
    ]);
  });

  it("clears the queue and cancels all work", () => {
    const { store, pool } = harness();
    store.addItems([input("a"), input("b")]);
    store.start();
    store.clear();

    expect(store.getSnapshot().items).toEqual([]);
    expect(pool.cancelAllCount).toBe(1);
  });
});

describe("queue store: settings, overrides, and invalidation", () => {
  it("invalidates non-overridden finished items when global settings change but keeps overridden results", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b")]);
    store.setOverride("b", { targetBytes: 250_000 });
    store.start();
    markDone(pool, "a");
    markDone(pool, "b");

    expect(item("a").status.state).toBe("done");
    expect(item("b").status.state).toBe("done");

    store.setGlobalSettings({ targetBytes: 300_000 });
    expect(store.getSnapshot().defaults.targetBytes).toBe(300_000);
    expect(item("a").status).toEqual({ state: "ready" });
    expect(item("b").status.state).toBe("done");
    expect(item("b").override?.targetBytes).toBe(250_000);

    store.start();
    const lastBatch = pool.enqueued[pool.enqueued.length - 1] ?? [];
    expect(lastBatch.map((job) => [job.id, job.settings.targetBytes])).toEqual([["a", 300_000]]);
  });

  it("cancels active non-overridden jobs and resets attention items on a global change", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b"), input("c"), input("d")]);
    store.setOverride("d", { targetBytes: 100_000 });
    store.start();

    pool.progress("a", { attempt: 1, maxAttempts: 7, bytes: 100, quality: 70 });
    pool.finish({
      jobId: "b",
      status: "unreachable",
      smallestBytes: 800_000,
      format: "jpeg",
    });
    pool.finish({ jobId: "c", status: "failed", code: "decode-failed", message: "Bad" });
    pool.progress("d", { attempt: 1, maxAttempts: 7, bytes: 100, quality: 70 });

    store.setGlobalSettings({ format: "webp" });
    expect(item("a").status).toEqual({ state: "ready" });
    expect(pool.cancelledJobs).toEqual(["a"]);
    expect(item("b").status).toEqual({ state: "ready" });
    expect(item("c").status.state).toBe("failed");
    expect(item("d").status.state).toBe("processing");
  });

  it("does nothing when global settings are set to the same values", () => {
    const { store, pool, item, notifications } = harness();
    store.addItems([input("a")]);
    store.start();
    markDone(pool, "a");
    const before = notifications();

    store.setGlobalSettings({ targetBytes: 500_000, format: "auto" });
    expect(item("a").status.state).toBe("done");
    expect(notifications()).toBe(before);
  });

  it("sets an override from the effective settings, marks it Custom, and invalidates a finished result", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a")]);
    store.start();
    markDone(pool, "a");

    store.setOverride("a", { targetBytes: 200_000 });
    const updated = item("a");
    expect(updated.status).toEqual({ state: "ready" });
    expect(updated.override).toEqual({
      targetBytes: 200_000,
      format: "auto",
      stripMetadata: false,
      allowResize: false,
    });
    expect(effectiveSettings(updated, store.getSnapshot().defaults)).toEqual(updated.override);

    store.start();
    const lastBatch = pool.enqueued[pool.enqueued.length - 1] ?? [];
    expect(lastBatch[0]?.settings.targetBytes).toBe(200_000);
  });

  it("keeps a finished result when the override does not change effective settings", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a")]);
    store.start();
    markDone(pool, "a");

    store.setOverride("a", { targetBytes: 500_000 });
    expect(item("a").override).toBeDefined();
    expect(item("a").status.state).toBe("done");
  });

  it("resets an override, restoring the global settings and invalidating when effective settings change", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b")]);
    store.setOverride("a", { targetBytes: 250_000 });
    store.setOverride("b", { targetBytes: 500_000 });
    store.start();
    markDone(pool, "a");
    markDone(pool, "b");

    store.resetOverride("a");
    expect(item("a").override).toBeUndefined();
    expect(item("a").status).toEqual({ state: "ready" });
    expect(effectiveSettings(item("a"), store.getSnapshot().defaults).targetBytes).toBe(500_000);

    // b's override matched the defaults, so removing it changes nothing.
    store.resetOverride("b");
    expect(item("b").override).toBeUndefined();
    expect(item("b").status.state).toBe("done");

    // Resetting a missing override is a no-op.
    store.resetOverride("missing");
  });

  it("applies a target to selected items only and tracks selection", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b"), input("c")]);
    store.selectAll();
    expect(store.getSnapshot().items.every((entry) => entry.selected)).toBe(true);
    store.selectNone();
    expect(store.getSnapshot().items.every((entry) => !entry.selected)).toBe(true);

    store.setSelected("a", true);
    store.setSelected("b", true);
    store.start();
    markDone(pool, "a");
    markDone(pool, "b");
    markDone(pool, "c");

    store.applyToSelected({ targetBytes: 123_456 });
    expect(item("a").override?.targetBytes).toBe(123_456);
    expect(item("b").override?.targetBytes).toBe(123_456);
    expect(item("c").override).toBeUndefined();
    expect(item("a").status).toEqual({ state: "ready" });
    expect(item("b").status).toEqual({ state: "ready" });
    expect(item("c").status.state).toBe("done");

    // Applying to selected preserves other existing override fields.
    store.selectNone();
    store.setSelected("a", true);
    store.setOverride("a", { format: "webp" });
    store.applyToSelected({ allowResize: true });
    expect(item("a").override).toMatchObject({
      targetBytes: 123_456,
      format: "webp",
      allowResize: true,
    });
  });
});

describe("queue store: retry and lifecycle", () => {
  it("retries a failed item with its effective settings without starting other ready items", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a"), input("b")]);
    store.start();
    pool.finish({ jobId: "a", status: "failed", code: "decode-failed", message: "Bad" });
    pool.finish({ jobId: "b", status: "done", blob: new Blob(["r"]), format: "jpeg", bytes: 10, width: 10, height: 10, notes: [], keptOriginal: true });
    store.addItems([input("c")]);
    store.setOverride("a", { targetBytes: 222_222 });
    // The override change leaves the failed state in place (no result to drop).
    expect(item("a").status.state).toBe("failed");

    const before = pool.enqueued.length;
    store.retry("a");
    expect(item("a").status).toEqual({ state: "queued" });
    expect(pool.enqueued).toHaveLength(before + 1);
    const batch = pool.enqueued[pool.enqueued.length - 1] ?? [];
    expect(batch.map((job) => [job.id, job.settings.targetBytes])).toEqual([["a", 222_222]]);
    expect(item("b").status.state).toBe("done");
    expect(item("c").status.state).toBe("ready");
  });

  it("starts an attention item after its settings change and a ready item directly", () => {
    const { store, pool, item } = harness();
    store.addItems([input("a")]);
    store.start();
    pool.finish({
      jobId: "a",
      status: "unreachable",
      smallestBytes: 900_000,
      format: "jpeg",
    });
    expect(item("a").status.state).toBe("attention");

    store.setOverride("a", { allowResize: true });
    expect(item("a").status.state).toBe("ready");
    store.retry("a");
    expect(item("a").status.state).toBe("queued");
    const batch = pool.enqueued[pool.enqueued.length - 1] ?? [];
    expect(batch[0]?.settings.allowResize).toBe(true);

    store.addItems([input("b")]);
    store.retry("b");
    expect(item("b").status.state).toBe("queued");
    const lastBatch = pool.enqueued[pool.enqueued.length - 1] ?? [];
    expect(lastBatch.map((job) => job.id)).toEqual(["b"]);
  });

  it("ignores retry for already queued or processing items", () => {
    const { store, pool } = harness();
    store.addItems([input("a")]);
    store.start();
    const count = pool.enqueued.length;
    store.retry("a");
    expect(pool.enqueued).toHaveLength(count);
    expect(store.getSnapshot().items[0]?.status.state).toBe("queued");
  });

  it("disposes the pool and stops accepting updates", () => {
    const { store, pool } = harness();
    store.addItems([input("a")]);
    store.dispose();
    expect(pool.disposed).toBe(true);
    store.addItems([input("b")]);
    expect(store.getSnapshot().items.map((entry) => entry.id)).toEqual(["a"]);
  });
});
