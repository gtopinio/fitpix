import { describe, expect, it } from "vitest";
import {
  exceedsPixelLimit,
  jobPixels,
  limitsForDevice,
  maxPixelsForDevice,
  selectJobsToStart,
  shouldRecycleWorker,
  workerCountForDevice,
  type DeviceProfile,
  type SchedulerJob,
} from "./scheduler";

const MP = 1_000_000;

function job(id: string, megapixels?: number): SchedulerJob {
  if (megapixels === undefined) {
    return { id };
  }
  return { id, width: megapixels * 1000, height: 1000 };
}

describe("device limits", () => {
  it("uses desktop and mobile budgets and rejection limits from config", () => {
    const desktop = limitsForDevice("desktop", 8);
    expect(desktop.pixelBudget).toBe(100 * MP);
    expect(desktop.maxWorkers).toBe(4);
    expect(desktop.maxPixels).toBe(100 * MP);
    expect(desktop.recycleAfterPixels).toBe(24 * MP);
    expect(desktop.recycleAfterJobs).toBe(20);

    const mobile = limitsForDevice("mobile", 8);
    expect(mobile.pixelBudget).toBe(40 * MP);
    expect(mobile.maxWorkers).toBe(1);
    expect(mobile.maxPixels).toBe(50 * MP);
  });

  it("computes desktop workers as min(4, max(1, cores - 1)) and mobile as 1", () => {
    expect(workerCountForDevice("desktop", 1)).toBe(1);
    expect(workerCountForDevice("desktop", 2)).toBe(1);
    expect(workerCountForDevice("desktop", 4)).toBe(3);
    expect(workerCountForDevice("desktop", 6)).toBe(4);
    expect(workerCountForDevice("desktop", 16)).toBe(4);
    expect(workerCountForDevice("desktop", 0)).toBe(1);
    expect(workerCountForDevice("desktop", Number.NaN)).toBe(1);
    expect(workerCountForDevice("mobile", 16)).toBe(1);
  });

  it("rejects images above the device pixel limit", () => {
    expect(maxPixelsForDevice("desktop")).toBe(100 * MP);
    expect(maxPixelsForDevice("mobile")).toBe(50 * MP);
    expect(exceedsPixelLimit("desktop", 10_000, 10_000)).toBe(false);
    expect(exceedsPixelLimit("desktop", 10_001, 10_000)).toBe(true);
    expect(exceedsPixelLimit("mobile", 7000, 7000)).toBe(false);
    expect(exceedsPixelLimit("mobile", 7072, 7072)).toBe(true);
    expect(exceedsPixelLimit("mobile", 6000, 8000)).toBe(false);
  });
});

describe("selectJobsToStart: pixel budget and worker limit", () => {
  it("keeps total pixels in flight within the budget", () => {
    const pending = [job("a", 60), job("b", 50), job("c", 45), job("d", 10)];
    expect(selectJobsToStart(pending, [], "desktop", 8)).toEqual(["a", "d"]);
  });

  it("counts pixels already running against the budget", () => {
    const pending = [job("big", 40), job("fits", 30), job("too-big", 10)];
    expect(selectJobsToStart(pending, [job("running", 70)], "desktop", 8)).toEqual(["fits"]);
    const exact = [job("exact", 30), job("tiny", 1)];
    expect(selectJobsToStart(exact, [job("running", 70)], "desktop", 8)).toEqual(["exact"]);
  });

  it("never exceeds the worker limit", () => {
    const pending = Array.from({ length: 6 }, (_, i) => job(`j${i}`, 5));
    // cores 4 -> 3 workers on desktop
    expect(selectJobsToStart(pending, [], "desktop", 4)).toEqual(["j0", "j1", "j2"]);
    expect(selectJobsToStart(pending, [job("r1", 5), job("r2", 5)], "desktop", 4)).toEqual(["j0"]);
    expect(
      selectJobsToStart(pending, [job("r1", 5), job("r2", 5), job("r3", 5)], "desktop", 4),
    ).toEqual([]);
    expect(selectJobsToStart(pending, [job("r1", 5)], "mobile", 8)).toEqual([]);
  });

  it("uses the mobile 40 MP budget", () => {
    expect(selectJobsToStart([job("a", 35), job("b", 5)], [], "mobile", 8)).toEqual(["a"]);
    expect(selectJobsToStart([job("a", 25), job("b", 5)], [job("r", 10)], "mobile", 8)).toEqual([]);
  });

  it("skips pending jobs above the device pixel limit", () => {
    const pending = [job("too-large", 51), job("ok", 5)];
    expect(selectJobsToStart(pending, [], "mobile", 8)).toEqual(["ok"]);
    expect(selectJobsToStart([job("too-large", 101), job("ok", 5)], [], "desktop", 8)).toEqual([
      "ok",
    ]);
  });

  it("returns pending ids in queue order", () => {
    const pending = [job("first", 1), job("second", 2), job("third", 3)];
    expect(selectJobsToStart(pending, [], "desktop", 8)).toEqual(["first", "second", "third"]);
  });
});

describe("selectJobsToStart: oversize exclusivity", () => {
  it("runs an image above the budget alone when nothing else is running", () => {
    // 45 MP is allowed on mobile (limit 50 MP) but above the 40 MP budget.
    expect(selectJobsToStart([job("oversize", 45), job("small", 1)], [], "mobile", 8)).toEqual([
      "oversize",
    ]);
  });

  it("does not start an above-budget job alongside running or selected work", () => {
    const pending = [job("small", 5), job("oversize", 45)];
    expect(selectJobsToStart(pending, [], "mobile", 8)).toEqual(["small"]);
    expect(selectJobsToStart([job("oversize", 45)], [], "mobile", 8)).toEqual(["oversize"]);
    expect(selectJobsToStart([job("small", 1)], [job("oversize", 45)], "mobile", 8)).toEqual([]);
  });

  it("does not start anything while an above-budget job is running", () => {
    expect(selectJobsToStart([job("small", 1)], [job("oversize", 105)], "desktop", 8)).toEqual(
      [],
    );
  });
});

describe("selectJobsToStart: unknown dimensions", () => {
  it("runs an unknown-dimension job alone", () => {
    const pending = [{ id: "unknown" }, job("small", 1)];
    expect(selectJobsToStart(pending, [], "desktop", 8)).toEqual(["unknown"]);
  });

  it("waits while other work is selected or running", () => {
    const pending = [job("small", 1), { id: "unknown" }];
    expect(selectJobsToStart(pending, [], "desktop", 8)).toEqual(["small"]);
    expect(selectJobsToStart([{ id: "unknown" }], [job("running", 1)], "desktop", 8)).toEqual([]);
  });

  it("blocks new work while an unknown-dimension job is running", () => {
    expect(selectJobsToStart([job("small", 1)], [{ id: "unknown" }], "desktop", 8)).toEqual([]);
  });

  it("treats missing or non-positive dimensions as unknown", () => {
    expect(jobPixels({ id: "a" })).toBeNull();
    expect(jobPixels({ id: "b", width: 100 })).toBeNull();
    expect(jobPixels({ id: "c", width: 0, height: 100 })).toBeNull();
    expect(jobPixels({ id: "d", width: 10, height: 20 })).toBe(200);
  });
});

describe("worker recycling", () => {
  it("recycles after a job over 24 MP or after 20 jobs", () => {
    expect(shouldRecycleWorker(24 * MP, 1)).toBe(false);
    expect(shouldRecycleWorker(24 * MP + 1, 1)).toBe(true);
    expect(shouldRecycleWorker(1 * MP, 19)).toBe(false);
    expect(shouldRecycleWorker(1 * MP, 20)).toBe(true);
    expect(shouldRecycleWorker(null, 1)).toBe(false);
    expect(shouldRecycleWorker(null, 20)).toBe(true);
  });
});

describe("device profiles stay separate", () => {
  it("produces different limits per profile", () => {
    const profiles: DeviceProfile[] = ["desktop", "mobile"];
    expect(profiles.map((profile) => limitsForDevice(profile, 8).maxWorkers)).toEqual([4, 1]);
  });
});
