import { describe, expect, it } from "vitest";
import { planZipParts, zipBaseName, zipEntriesFromResults, zipSplitLimitBytes } from "./zip";

function entry(name: string, bytes: number) {
  return { name, blob: new Blob([new Uint8Array(bytes)]), bytes };
}

describe("zipBaseName", () => {
  it("formats the local date and time to the minute", () => {
    expect(zipBaseName(new Date(2026, 11, 29, 9, 5))).toBe(
      "compressed-images_2026-12-29_0905.zip",
    );
    expect(zipBaseName(new Date(2027, 0, 3, 7, 4))).toBe(
      "compressed-images_2027-01-03_0704.zip",
    );
  });
});

describe("zipSplitLimitBytes", () => {
  it("uses 1 GB for desktop and 500 MB for mobile", () => {
    expect(zipSplitLimitBytes("desktop")).toBe(1_000_000_000);
    expect(zipSplitLimitBytes("mobile")).toBe(500_000_000);
  });
});

describe("planZipParts", () => {
  const base = "compressed-images_2026-12-29_0905.zip";

  it("keeps the base name when everything fits in one part", () => {
    const entries = [entry("a.jpg", 300), entry("b.jpg", 400)];
    const parts = planZipParts(base, entries, 1_000);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ index: 1, name: base, bytes: 700 });
    expect(parts[0]?.entries.map((item) => item.name)).toEqual(["a.jpg", "b.jpg"]);
  });

  it("splits into numbered parts above the limit", () => {
    const entries = [entry("a.jpg", 400), entry("b.jpg", 400), entry("c.jpg", 400)];
    const parts = planZipParts(base, entries, 800);
    expect(parts.map((part) => part.name)).toEqual([
      "compressed-images_2026-12-29_0905_part-1.zip",
      "compressed-images_2026-12-29_0905_part-2.zip",
    ]);
    expect(parts.map((part) => part.entries.map((item) => item.name))).toEqual([
      ["a.jpg", "b.jpg"],
      ["c.jpg"],
    ]);
    expect(parts.map((part) => part.bytes)).toEqual([800, 400]);
    expect(parts.map((part) => part.index)).toEqual([1, 2]);
  });

  it("gives an oversized single result its own part", () => {
    const entries = [entry("small.jpg", 100), entry("huge.jpg", 1_500), entry("tail.jpg", 100)];
    const parts = planZipParts(base, entries, 800);
    expect(parts.map((part) => part.entries.map((item) => item.name))).toEqual([
      ["small.jpg"],
      ["huge.jpg"],
      ["tail.jpg"],
    ]);
    expect(parts.map((part) => part.name)).toEqual([
      "compressed-images_2026-12-29_0905_part-1.zip",
      "compressed-images_2026-12-29_0905_part-2.zip",
      "compressed-images_2026-12-29_0905_part-3.zip",
    ]);
  });

  it("returns no parts for no entries", () => {
    expect(planZipParts(base, [], 800)).toEqual([]);
  });
});

describe("zipEntriesFromResults", () => {
  it("maps finished results to ZIP entries", () => {
    const blob = new Blob(["abc"]);
    const entries = zipEntriesFromResults([
      {
        item: {
          id: "1",
          file: new File(["orig"], "photo.jpg", { type: "image/jpeg" }),
          inputFormat: "jpeg",
          selected: false,
          status: { state: "ready" },
        },
        status: {
          state: "done",
          blob,
          format: "jpeg",
          bytes: 3,
          width: 10,
          height: 10,
          notes: [],
          keptOriginal: false,
        },
        name: "photo_compressed.jpg",
        blob,
      },
    ]);
    expect(entries).toEqual([{ name: "photo_compressed.jpg", blob, bytes: 3 }]);
  });
});
