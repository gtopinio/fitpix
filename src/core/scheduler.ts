// D8 scheduler policy. Pure functions: the worker pool in src/lib applies them.
import {
  MAX_PIXELS_DESKTOP,
  MAX_PIXELS_MOBILE,
  MAX_WORKERS_DESKTOP,
  MAX_WORKERS_MOBILE,
  PIXEL_BUDGET_DESKTOP,
  PIXEL_BUDGET_MOBILE,
  WORKER_RECYCLE_AFTER_JOBS,
  WORKER_RECYCLE_AFTER_PIXELS,
} from "./config";

export type DeviceProfile = "desktop" | "mobile";

export type SchedulerJob = {
  id: string;
  width?: number;
  height?: number;
};

export type SchedulerLimits = {
  pixelBudget: number;
  maxWorkers: number;
  maxPixels: number;
  recycleAfterPixels: number;
  recycleAfterJobs: number;
};

export function workerCountForDevice(device: DeviceProfile, cores: number): number {
  if (device === "mobile") {
    return MAX_WORKERS_MOBILE;
  }
  const usableCores = Number.isFinite(cores) ? Math.floor(cores) : 1;
  return Math.min(MAX_WORKERS_DESKTOP, Math.max(1, usableCores - 1));
}

export function maxPixelsForDevice(device: DeviceProfile): number {
  return device === "mobile" ? MAX_PIXELS_MOBILE : MAX_PIXELS_DESKTOP;
}

export function limitsForDevice(device: DeviceProfile, cores: number): SchedulerLimits {
  return {
    pixelBudget: device === "mobile" ? PIXEL_BUDGET_MOBILE : PIXEL_BUDGET_DESKTOP,
    maxWorkers: workerCountForDevice(device, cores),
    maxPixels: maxPixelsForDevice(device),
    recycleAfterPixels: WORKER_RECYCLE_AFTER_PIXELS,
    recycleAfterJobs: WORKER_RECYCLE_AFTER_JOBS,
  };
}

export function exceedsPixelLimit(device: DeviceProfile, width: number, height: number): boolean {
  return width * height > maxPixelsForDevice(device);
}

/** Pixel count from known dimensions, or null when dimensions are unknown. */
export function jobPixels(job: SchedulerJob): number | null {
  if (job.width === undefined || job.height === undefined) {
    return null;
  }
  if (job.width <= 0 || job.height <= 0) {
    return null;
  }
  return job.width * job.height;
}

/**
 * Returns the ids of pending jobs to start now, in queue order.
 *
 * Rules (D8, D5):
 * - Total pixels in flight stay within the device pixel budget.
 * - Running workers never exceed the device worker limit.
 * - A job above the pixel budget or with unknown dimensions runs alone: it
 *   starts only when nothing else is running or selected, and blocks others.
 * - A job above the device pixel limit is never started (rejected at intake).
 */
export function selectJobsToStart(
  pending: readonly SchedulerJob[],
  running: readonly SchedulerJob[],
  device: DeviceProfile,
  cores: number,
): string[] {
  const limits = limitsForDevice(device, cores);
  if (running.length >= limits.maxWorkers) {
    return [];
  }

  let usedPixels = 0;
  for (const job of running) {
    const pixels = jobPixels(job);
    if (pixels === null || pixels > limits.pixelBudget || pixels > limits.maxPixels) {
      // Unknown-dimension or above-budget jobs already own the device.
      return [];
    }
    usedPixels += pixels;
  }

  const availableWorkers = limits.maxWorkers - running.length;
  const selected: string[] = [];

  for (const job of pending) {
    if (selected.length >= availableWorkers) {
      break;
    }
    const pixels = jobPixels(job);
    if (pixels !== null && pixels > limits.maxPixels) {
      continue;
    }
    const runsAlone = pixels === null || pixels > limits.pixelBudget;
    if (runsAlone) {
      if (running.length === 0 && selected.length === 0) {
        selected.push(job.id);
        break;
      }
      continue;
    }
    if (pixels === null) {
      continue;
    }
    if (usedPixels + pixels > limits.pixelBudget) {
      continue;
    }
    selected.push(job.id);
    usedPixels += pixels;
  }

  return selected;
}

/** D8: replace a worker after a job over 24 MP or after 20 completed jobs. */
export function shouldRecycleWorker(pixels: number | null, completedJobs: number): boolean {
  if (pixels !== null && pixels > WORKER_RECYCLE_AFTER_PIXELS) {
    return true;
  }
  return completedJobs >= WORKER_RECYCLE_AFTER_JOBS;
}
