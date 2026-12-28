import { describe, expect, it } from "vitest";
import {
  displayedDimensions,
  metadataBudget,
  nextResizeScale,
  resolveOutputFormat,
  scaleDimensions,
} from "./compression-plan";

describe("resolveOutputFormat", () => {
  it("resolves Auto per input format", () => {
    expect(resolveOutputFormat("jpeg", "auto")).toBe("jpeg");
    expect(resolveOutputFormat("webp", "auto")).toBe("webp");
    expect(resolveOutputFormat("png", "auto")).toBe("png");
    expect(resolveOutputFormat("avif", "auto")).toBe("webp");
  });

  it("uses explicit format choices", () => {
    expect(resolveOutputFormat("jpeg", "webp")).toBe("webp");
    expect(resolveOutputFormat("png", "jpeg")).toBe("jpeg");
    expect(resolveOutputFormat("webp", "png")).toBe("png");
    expect(resolveOutputFormat("avif", "jpeg")).toBe("jpeg");
  });
});

describe("resize planning", () => {
  it("computes sqrt(budget / smallest) * 0.95", () => {
    expect(nextResizeScale(250_000, 1_000_000)).toBeCloseTo(Math.sqrt(0.25) * 0.95, 10);
    expect(nextResizeScale(100, 0)).toBe(0);
    expect(nextResizeScale(0, 100)).toBe(0);
  });

  it("scales dimensions preserving aspect ratio and never below 1px", () => {
    expect(scaleDimensions(1600, 1200, 0.5)).toEqual({ width: 800, height: 600 });
    expect(scaleDimensions(4000, 3000, 0.95)).toEqual({ width: 3800, height: 2850 });
    expect(scaleDimensions(100, 50, 0.001)).toEqual({ width: 1, height: 1 });
    expect(scaleDimensions(100, 50, Number.NaN)).toEqual({ width: 100, height: 50 });
  });
});

describe("displayedDimensions", () => {
  it("swaps width and height for orientations 5-8", () => {
    expect(displayedDimensions(4000, 3000, 1)).toEqual({ width: 4000, height: 3000 });
    expect(displayedDimensions(4000, 3000, 4)).toEqual({ width: 4000, height: 3000 });
    expect(displayedDimensions(4000, 3000, 5)).toEqual({ width: 3000, height: 4000 });
    expect(displayedDimensions(4000, 3000, 6)).toEqual({ width: 3000, height: 4000 });
    expect(displayedDimensions(4000, 3000, 8)).toEqual({ width: 3000, height: 4000 });
  });
});

describe("metadataBudget", () => {
  it("subtracts metadata size from the budget", () => {
    expect(metadataBudget(1_000_000, 20_000)).toEqual({
      keepMetadata: true,
      budgetBytes: 980_000,
    });
    expect(metadataBudget(1_000_000, 0)).toEqual({
      keepMetadata: false,
      budgetBytes: 1_000_000,
    });
  });

  it("drops metadata when it alone reaches or exceeds the target", () => {
    expect(metadataBudget(20_000, 20_000)).toEqual({
      keepMetadata: false,
      budgetBytes: 20_000,
    });
    expect(metadataBudget(10_000, 50_000)).toEqual({
      keepMetadata: false,
      budgetBytes: 10_000,
    });
  });
});
