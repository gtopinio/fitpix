import { describe, expect, it } from "vitest";
import {
  DEFAULT_MIN_QUALITY,
  MAX_ENCODE_ATTEMPTS,
  MAX_PIXELS_DESKTOP,
  MAX_PIXELS_MOBILE,
  PIXEL_BUDGET_DESKTOP,
  PIXEL_BUDGET_MOBILE,
  QUALITY_FLOOR_MIN,
  QUALITY_MAX,
} from "./config";

describe("config", () => {
  it("matches the design defaults", () => {
    expect(QUALITY_MAX).toBe(95);
    expect(QUALITY_FLOOR_MIN).toBe(30);
    expect(DEFAULT_MIN_QUALITY).toEqual({ jpeg: 60, webp: 65 });
    expect(MAX_ENCODE_ATTEMPTS).toBe(7);
    expect(PIXEL_BUDGET_DESKTOP).toBe(100_000_000);
    expect(PIXEL_BUDGET_MOBILE).toBe(40_000_000);
    expect(MAX_PIXELS_DESKTOP).toBe(100_000_000);
    expect(MAX_PIXELS_MOBILE).toBe(50_000_000);
  });
});
