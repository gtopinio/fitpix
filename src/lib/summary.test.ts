import { describe, expect, it } from "vitest";
import type { QueueItem, QueueStatus } from "@/core/types";
import { summarizeResults } from "./summary";

function item(id: string, sizeBytes: number, status: QueueStatus): QueueItem {
  return {
    id,
    file: new File(["x".repeat(sizeBytes)], `${id}.jpg`, { type: "image/jpeg" }),
    inputFormat: "jpeg",
    width: 100,
    height: 100,
    selected: false,
    status,
  };
}

function done(bytes: number): QueueStatus {
  return {
    state: "done",
    blob: new Blob(["result"]),
    format: "jpeg",
    bytes,
    width: 100,
    height: 100,
    notes: [],
    keptOriginal: false,
  };
}

describe("summarizeResults", () => {
  it("totals original and result sizes for Done items only", () => {
    const summary = summarizeResults([
      item("a", 1_000_000, done(250_000)),
      item("b", 500_000, done(250_000)),
      item("c", 800_000, { state: "ready" }),
      item("d", 900_000, { state: "failed", code: "decode-failed", message: "Bad" }),
      item("e", 400_000, {
        state: "attention",
        reason: "unreachable-target",
        smallestBytes: 500_000,
        format: "jpeg",
      }),
    ]);
    expect(summary).toEqual({
      count: 2,
      originalBytes: 1_500_000,
      resultBytes: 500_000,
      savedBytes: 1_000_000,
      savedPercent: 67,
    });
  });

  it("returns zeroes when nothing is Done", () => {
    expect(summarizeResults([item("a", 100, { state: "ready" })])).toEqual({
      count: 0,
      originalBytes: 0,
      resultBytes: 0,
      savedBytes: 0,
      savedPercent: 0,
    });
  });

  it("reports negative savings when results are larger than originals", () => {
    const summary = summarizeResults([item("a", 1_000, done(1_500))]);
    expect(summary.savedBytes).toBe(-500);
    expect(summary.savedPercent).toBe(-50);
  });
});
