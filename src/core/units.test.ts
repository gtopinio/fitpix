import { describe, expect, it } from "vitest";
import { BYTES_PER_KB, BYTES_PER_MB, parseByteSize } from "./units";

describe("parseByteSize", () => {
  it("uses decimal units: 1 KB is 1,000 bytes and 1 MB is 1,000,000 bytes", () => {
    expect(BYTES_PER_KB).toBe(1_000);
    expect(BYTES_PER_MB).toBe(1_000_000);
    expect(parseByteSize("1", "KB")).toEqual({ ok: true, bytes: 1_000 });
    expect(parseByteSize("1", "MB")).toEqual({ ok: true, bytes: 1_000_000 });
  });

  it("parses whole numbers in KB and MB", () => {
    expect(parseByteSize("500", "KB")).toEqual({ ok: true, bytes: 500_000 });
    expect(parseByteSize("10", "MB")).toEqual({ ok: true, bytes: 10_000_000 });
    expect(parseByteSize("200", "KB")).toEqual({ ok: true, bytes: 200_000 });
  });

  it("parses decimals rounded to integer bytes", () => {
    expect(parseByteSize("1.5", "MB")).toEqual({ ok: true, bytes: 1_500_000 });
    expect(parseByteSize("0.25", "MB")).toEqual({ ok: true, bytes: 250_000 });
    expect(parseByteSize("12.345", "KB")).toEqual({ ok: true, bytes: 12_345 });
    expect(parseByteSize(".5", "KB")).toEqual({ ok: true, bytes: 500 });
  });

  it("trims surrounding whitespace", () => {
    expect(parseByteSize("  2.5  ", "MB")).toEqual({ ok: true, bytes: 2_500_000 });
  });

  it("rejects an empty target", () => {
    expect(parseByteSize("", "KB")).toEqual({ ok: false, error: "empty" });
    expect(parseByteSize("   ", "MB")).toEqual({ ok: false, error: "empty" });
  });

  it("rejects zero and negative targets", () => {
    expect(parseByteSize("0", "KB")).toEqual({ ok: false, error: "not-positive" });
    expect(parseByteSize("0.0", "MB")).toEqual({ ok: false, error: "not-positive" });
    expect(parseByteSize("-5", "KB")).toEqual({ ok: false, error: "not-positive" });
    expect(parseByteSize("-0.5", "MB")).toEqual({ ok: false, error: "not-positive" });
  });

  it("rejects non-numeric input", () => {
    for (const value of ["abc", "10MB", "1,000", "1e3", "NaN", "Infinity", "1.2.3", "--1"]) {
      expect(parseByteSize(value, "KB")).toEqual({ ok: false, error: "invalid" });
    }
  });

  it("rejects positive values that round to zero bytes", () => {
    expect(parseByteSize("0.0001", "KB")).toEqual({ ok: false, error: "too-small" });
  });

  it("rejects values that overflow integer bytes", () => {
    expect(parseByteSize("999999999999999999999", "MB")).toEqual({
      ok: false,
      error: "too-large",
    });
  });
});
