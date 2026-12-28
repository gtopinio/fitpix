import { describe, expect, it } from "vitest";
import { searchQuality, resolveMinQuality } from "./quality-search";

function memoryEncoder(targetBytes: number, ratio: (quality: number) => number) {
  const calls: number[] = [];
  return {
    calls,
    encode: async (quality: number) => {
      calls.push(quality);
      return { value: quality, bytes: Math.round(targetBytes * ratio(quality)) };
    },
  };
}

describe("searchQuality", () => {
  it("stops early when a result is in band (at least 95% of budget)", async () => {
    const targetBytes = 1_000_000;
    const encoder = memoryEncoder(targetBytes, () => 0.96);
    const result = await searchQuality({
      targetBytes,
      minQuality: 60,
      encode: encoder.encode,
    });

    expect(result).toMatchObject({ ok: true, quality: 77, attempts: 1 });
    if (result.ok) {
      expect(result.bytes).toBeLessThanOrEqual(targetBytes);
    }
    expect(encoder.calls).toEqual([77]);
  });

  it("keeps searching upward when a fitting result is below the in-band range", async () => {
    const targetBytes = 1_000_000;
    // Sizes fit for every quality but are tiny, so only the top of the range fits the band.
    const encoder = memoryEncoder(targetBytes, () => 0.5);
    const result = await searchQuality({
      targetBytes,
      minQuality: 60,
      encode: encoder.encode,
    });

    expect(result).toMatchObject({ ok: true, quality: 95 });
    if (result.ok) {
      expect(result.attempts).toBeLessThanOrEqual(7);
      expect(result.bytes).toBeLessThanOrEqual(targetBytes);
    }
    expect(encoder.calls.at(-1)).toBe(95);
  });

  it("never returns a result over budget", async () => {
    const targetBytes = 75_500;
    const qualities: number[] = [];
    const result = await searchQuality({
      targetBytes,
      minQuality: 60,
      encode: async (quality) => {
        qualities.push(quality);
        return { value: `q${quality}`, bytes: quality * 1_000 };
      },
    });

    expect(result).toEqual({
      ok: true,
      quality: 72,
      bytes: 72_000,
      value: "q72",
      attempts: 3,
    });
    if (result.ok) {
      expect(result.bytes).toBeLessThanOrEqual(targetBytes);
    }
    expect(qualities).toEqual([77, 68, 72]);
    for (const quality of qualities) {
      expect(quality).toBeGreaterThanOrEqual(60);
      expect(quality).toBeLessThanOrEqual(95);
    }
  });

  it("reports unreachable with the smallest size reached and no result", async () => {
    const result = await searchQuality({
      targetBytes: 100_000,
      minQuality: 60,
      encode: async (quality) => ({
        value: `q${quality}`,
        bytes: 500_000 - quality * 1_000,
      }),
    });

    // Encodes at 77, 68, 63, 61, 60; the smallest size is at quality 77.
    expect(result).toEqual({
      ok: false,
      reason: "unreachable",
      smallestBytes: 423_000,
      smallestQuality: 77,
      attempts: 5,
    });
  });

  it("never exceeds 7 encodes", async () => {
    let attempts = 0;
    const result = await searchQuality({
      targetBytes: 1_000,
      minQuality: 0,
      maxQuality: 100,
      encode: async (quality) => {
        attempts += 1;
        return { value: quality, bytes: quality > 83 ? 10_000 : 100 };
      },
    });

    expect(attempts).toBe(7);
    expect(result).toEqual({
      ok: true,
      quality: 83,
      bytes: 100,
      value: 83,
      attempts: 7,
    });
  });

  it("respects a lower maxAttempts cap", async () => {
    let attempts = 0;
    const result = await searchQuality({
      targetBytes: 1_000,
      minQuality: 0,
      maxQuality: 100,
      maxAttempts: 3,
      encode: async (quality) => {
        attempts += 1;
        return { value: quality, bytes: quality > 83 ? 10_000 : 100 };
      },
    });

    expect(attempts).toBe(3);
    expect(result).toMatchObject({ ok: true, attempts: 3 });
  });

  it("handles the default 60-95 range within the attempt cap", async () => {
    let calls = 0;
    const result = await searchQuality({
      targetBytes: 1_000,
      minQuality: 60,
      encode: async () => {
        calls += 1;
        return { value: null, bytes: 10_000 };
      },
    });

    expect(calls).toBeLessThanOrEqual(7);
    expect(result).toMatchObject({ ok: false, reason: "unreachable" });
  });
});

describe("resolveMinQuality", () => {
  it("uses per-format defaults", () => {
    expect(resolveMinQuality("jpeg")).toBe(60);
    expect(resolveMinQuality("webp")).toBe(65);
  });

  it("allows the user to lower the floor to 30 but not below", () => {
    expect(resolveMinQuality("jpeg", 30)).toBe(30);
    expect(resolveMinQuality("webp", 10)).toBe(30);
    expect(resolveMinQuality("jpeg", 100)).toBe(95);
    expect(resolveMinQuality("webp", 55)).toBe(55);
  });
});
