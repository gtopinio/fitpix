// Queue store read by React through useSyncExternalStore. Holds one snapshot
// object that is replaced on every change; actions never mutate items.
import { DEFAULT_TARGET_BYTES } from "@/core/config";
import type { DeviceProfile } from "@/core/scheduler";
import type { InputFormat, QueueItem, QueueStatus, Settings } from "@/core/types";
import type { JobFinished, JobProgress, PoolJob, WorkerPoolOptions } from "./worker-pool";
import { WorkerPool } from "./worker-pool";

export type PoolCallbacks = {
  onProgress: (jobId: string, progress: JobProgress) => void;
  onFinished: (result: JobFinished) => void;
};

export type PoolLike = {
  enqueue(jobs: readonly PoolJob[]): void;
  cancelJob(jobId: string): void;
  cancelAll(): void;
  dispose(): void;
};

export type QueueState = {
  items: readonly QueueItem[];
  defaults: Settings;
};

export type QueueItemInput = {
  id: string;
  file: File;
  inputFormat: InputFormat;
  width?: number;
  height?: number;
  hasAlpha?: boolean;
};

export type QueueStoreOptions = {
  device?: DeviceProfile;
  cores?: number;
  defaults?: Partial<Settings>;
  createPool?: (callbacks: PoolCallbacks) => PoolLike;
};

export function defaultSettings(): Settings {
  return {
    targetBytes: DEFAULT_TARGET_BYTES,
    format: "auto",
    stripMetadata: false,
    allowResize: false,
  };
}

export function effectiveSettings(item: QueueItem, defaults: Settings): Settings {
  return item.override ?? defaults;
}

function settingsEqual(a: Settings, b: Settings): boolean {
  return (
    a.targetBytes === b.targetBytes &&
    a.format === b.format &&
    a.stripMetadata === b.stripMetadata &&
    a.background === b.background &&
    a.minQuality === b.minQuality &&
    a.allowResize === b.allowResize
  );
}

function isValidTarget(settings: Settings): boolean {
  return Number.isSafeInteger(settings.targetBytes) && settings.targetBytes > 0;
}

function detectDevice(): DeviceProfile {
  if (
    typeof navigator !== "undefined" &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  ) {
    return "mobile";
  }
  return "desktop";
}

function defaultCores(): number {
  if (typeof navigator !== "undefined" && navigator.hardwareConcurrency > 0) {
    return navigator.hardwareConcurrency;
  }
  return 4;
}

export class QueueStore {
  private state: QueueState;
  private readonly listeners = new Set<() => void>();
  private readonly pool: PoolLike;
  private disposed = false;

  constructor(options: QueueStoreOptions = {}) {
    const defaults: Settings = { ...defaultSettings(), ...options.defaults };
    this.state = { items: [], defaults };
    const callbacks: PoolCallbacks = {
      onProgress: (jobId, progress) => {
        this.handleProgress(jobId, progress);
      },
      onFinished: (result) => {
        this.handleFinished(result);
      },
    };
    if (options.createPool) {
      this.pool = options.createPool(callbacks);
    } else {
      const poolOptions: WorkerPoolOptions = {
        device: options.device ?? detectDevice(),
        cores: options.cores ?? defaultCores(),
        onProgress: callbacks.onProgress,
        onFinished: callbacks.onFinished,
      };
      this.pool = new WorkerPool(poolOptions);
    }
  }

  getSnapshot = (): QueueState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  addItems(inputs: readonly QueueItemInput[]): void {
    if (this.disposed || inputs.length === 0) {
      return;
    }
    const added: QueueItem[] = inputs.map((input) => ({
      id: input.id,
      file: input.file,
      inputFormat: input.inputFormat,
      ...(input.width !== undefined ? { width: input.width } : {}),
      ...(input.height !== undefined ? { height: input.height } : {}),
      ...(input.hasAlpha !== undefined ? { hasAlpha: input.hasAlpha } : {}),
      selected: false,
      status: { state: "ready" },
    }));
    const existingIds = new Set(this.state.items.map((item) => item.id));
    const fresh = added.filter((item) => !existingIds.has(item.id));
    if (fresh.length === 0) {
      return;
    }
    this.publish([...this.state.items, ...fresh]);
  }

  removeItem(id: string): void {
    const item = this.findItem(id);
    if (!item) {
      return;
    }
    const wasActive = item.status.state === "queued" || item.status.state === "processing";
    this.publish(this.state.items.filter((candidate) => candidate.id !== id));
    if (wasActive) {
      this.pool.cancelJob(id);
    }
  }

  removeFailed(): void {
    const remaining = this.state.items.filter((item) => item.status.state !== "failed");
    if (remaining.length !== this.state.items.length) {
      this.publish(remaining);
    }
  }

  clear(): void {
    if (this.state.items.length === 0) {
      return;
    }
    this.publish([]);
    this.pool.cancelAll();
  }

  setSelected(id: string, selected: boolean): void {
    this.updateItem(id, (item) => (item.selected === selected ? item : { ...item, selected }));
  }

  selectAll(): void {
    this.updateItems((item) => (item.selected ? item : { ...item, selected: true }));
  }

  selectNone(): void {
    this.updateItems((item) => (item.selected ? { ...item, selected: false } : item));
  }

  setGlobalSettings(patch: Partial<Settings>): void {
    const nextDefaults: Settings = { ...this.state.defaults, ...patch };
    if (settingsEqual(nextDefaults, this.state.defaults)) {
      return;
    }
    const cancels: string[] = [];
    const items = this.state.items.map((item) => {
      if (item.override !== undefined) {
        return item;
      }
      return this.invalidate(item, cancels);
    });
    this.publish(items, nextDefaults);
    for (const id of cancels) {
      this.pool.cancelJob(id);
    }
  }

  /** Sets or updates a per-image override (marks the row as Custom). */
  setOverride(id: string, patch: Partial<Settings>): void {
    const cancels: string[] = [];
    this.updateItem(id, (item) => {
      const previous = effectiveSettings(item, this.state.defaults);
      const override: Settings = { ...previous, ...patch };
      if (settingsEqual(previous, override)) {
        return { ...item, override };
      }
      return this.invalidate({ ...item, override }, cancels);
    });
    for (const idToCancel of cancels) {
      this.pool.cancelJob(idToCancel);
    }
  }

  resetOverride(id: string): void {
    const cancels: string[] = [];
    this.updateItem(id, (item) => {
      if (item.override === undefined) {
        return item;
      }
      const rest: QueueItem = { ...item };
      delete rest.override;
      if (settingsEqual(item.override, this.state.defaults)) {
        return rest;
      }
      return this.invalidate(rest, cancels);
    });
    for (const idToCancel of cancels) {
      this.pool.cancelJob(idToCancel);
    }
  }

  applyToSelected(patch: Partial<Settings>): void {
    const cancels: string[] = [];
    const items = this.state.items.map((item) => {
      if (!item.selected) {
        return item;
      }
      const previous = effectiveSettings(item, this.state.defaults);
      const override: Settings = { ...previous, ...patch };
      if (settingsEqual(previous, override)) {
        return { ...item, override };
      }
      return this.invalidate({ ...item, override }, cancels);
    });
    this.publish(items);
    for (const id of cancels) {
      this.pool.cancelJob(id);
    }
  }

  /** Queues every ready image with valid settings. */
  start(): void {
    const jobs: PoolJob[] = [];
    const items = this.state.items.map((item) => {
      if (item.status.state !== "ready") {
        return item;
      }
      const settings = effectiveSettings(item, this.state.defaults);
      if (!isValidTarget(settings)) {
        return item;
      }
      jobs.push({
        id: item.id,
        file: item.file,
        settings,
        ...(item.width !== undefined ? { width: item.width } : {}),
        ...(item.height !== undefined ? { height: item.height } : {}),
      });
      return { ...item, status: { state: "queued" } as QueueStatus };
    });
    if (jobs.length === 0) {
      return;
    }
    this.publish(items);
    this.pool.enqueue(jobs);
  }

  /**
   * Retries a failed image, or starts a single ready/attention image with its
   * current effective settings. Other ready items are not started.
   */
  retry(id: string): void {
    const item = this.findItem(id);
    if (!item) {
      return;
    }
    const state = item.status.state;
    if (state !== "failed" && state !== "attention" && state !== "ready") {
      return;
    }
    const settings = effectiveSettings(item, this.state.defaults);
    if (!isValidTarget(settings)) {
      return;
    }
    const job: PoolJob = {
      id: item.id,
      file: item.file,
      settings,
      ...(item.width !== undefined ? { width: item.width } : {}),
      ...(item.height !== undefined ? { height: item.height } : {}),
    };
    this.updateItem(id, (current) => ({ ...current, status: { state: "queued" } }));
    this.pool.enqueue([job]);
  }

  /** Cancels all unfinished work; finished results are kept. */
  cancelAll(): void {
    const items = this.state.items.map((item) => {
      if (item.status.state === "queued" || item.status.state === "processing") {
        return { ...item, status: { state: "ready" } as QueueStatus };
      }
      return item;
    });
    this.publish(items);
    this.pool.cancelAll();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.listeners.clear();
    this.pool.dispose();
  }

  private findItem(id: string): QueueItem | undefined {
    return this.state.items.find((item) => item.id === id);
  }

  private invalidate(item: QueueItem, cancels: string[]): QueueItem {
    const state = item.status.state;
    if (state === "queued" || state === "processing") {
      cancels.push(item.id);
      return { ...item, status: { state: "ready" } };
    }
    if (state === "done" || state === "attention") {
      return { ...item, status: { state: "ready" } };
    }
    return item;
  }

  private updateItem(id: string, updater: (item: QueueItem) => QueueItem): void {
    let changed = false;
    const items = this.state.items.map((item) => {
      if (item.id !== id) {
        return item;
      }
      const next = updater(item);
      if (next !== item) {
        changed = true;
      }
      return next;
    });
    if (changed) {
      this.publish(items);
    }
  }

  private updateItems(updater: (item: QueueItem) => QueueItem): void {
    let changed = false;
    const items = this.state.items.map((item) => {
      const next = updater(item);
      if (next !== item) {
        changed = true;
      }
      return next;
    });
    if (changed) {
      this.publish(items);
    }
  }

  private publish(items: readonly QueueItem[], defaults: Settings = this.state.defaults): void {
    this.state = { items, defaults };
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  private handleProgress(jobId: string, progress: JobProgress): void {
    const item = this.findItem(jobId);
    if (!item || (item.status.state !== "queued" && item.status.state !== "processing")) {
      return;
    }
    const status: QueueStatus = {
      state: "processing",
      attempt: progress.attempt,
      maxAttempts: progress.maxAttempts,
    };
    this.updateItem(jobId, (current) => ({ ...current, status }));
  }

  private handleFinished(result: JobFinished): void {
    const item = this.findItem(result.jobId);
    if (!item || (item.status.state !== "queued" && item.status.state !== "processing")) {
      // Ignore stale results for removed, cancelled, or superseded jobs.
      return;
    }
    let status: QueueStatus;
    switch (result.status) {
      case "done":
        status = {
          state: "done",
          blob: result.blob,
          format: result.format,
          bytes: result.bytes,
          width: result.width,
          height: result.height,
          notes: result.notes,
          keptOriginal: result.keptOriginal,
        };
        break;
      case "unreachable":
        status = {
          state: "attention",
          reason: "unreachable-target",
          smallestBytes: result.smallestBytes,
          format: result.format,
        };
        break;
      case "attention":
        status = { state: "attention", reason: "background-required" };
        break;
      case "failed":
        status = { state: "failed", code: result.code, message: result.message };
        break;
      case "cancelled":
        status = { state: "ready" };
        break;
    }
    this.updateItem(result.jobId, (current) => ({ ...current, status }));
  }
}

export function createQueueStore(options: QueueStoreOptions = {}): QueueStore {
  return new QueueStore(options);
}
