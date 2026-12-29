import { describe, expect, it } from "vitest";
import { formatBytes, formatLabel, formatTargetValue } from "./format";

describe("formatBytes", () => {
  it("formats sizes with decimal units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(1_000)).toBe("1 KB");
    expect(formatBytes(1_500)).toBe("1.5 KB");
    expect(formatBytes(200_000)).toBe("200 KB");
    expect(formatBytes(1_000_000)).toBe("1 MB");
    expect(formatBytes(1_250_000)).toBe("1.25 MB");
    expect(formatBytes(12_345_678)).toBe("12.3 MB");
  });
});

describe("formatTargetValue", () => {
  it("converts bytes into the selected unit", () => {
    expect(formatTargetValue(1_000_000, "MB")).toBe("1");
    expect(formatTargetValue(1_000_000, "KB")).toBe("1000");
    expect(formatTargetValue(250_000, "MB")).toBe("0.25");
    expect(formatTargetValue(1_500_000, "KB")).toBe("1500");
  });
});

describe("formatLabel", () => {
  it("labels formats and format preferences", () => {
    expect(formatLabel("auto")).toBe("Auto");
    expect(formatLabel("jpeg")).toBe("JPEG");
    expect(formatLabel("webp")).toBe("WebP");
    expect(formatLabel("png")).toBe("PNG");
    expect(formatLabel("avif")).toBe("AVIF");
  });
});
