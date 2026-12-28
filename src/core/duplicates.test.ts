import { describe, expect, it } from "vitest";
import { findDuplicate, type DuplicateCandidate } from "./duplicates";

function entry(id: string, name: string, sizeBytes: number, sha256?: string): DuplicateCandidate {
  return sha256 === undefined ? { id, name, sizeBytes } : { id, name, sizeBytes, sha256 };
}

describe("findDuplicate", () => {
  it("compares byte size first and never hashes when sizes differ", async () => {
    let candidateHashes = 0;
    let existingHashes = 0;
    const existing = [entry("1", "same-name.jpg", 1_000)];
    const match = await findDuplicate(
      {
        sizeBytes: 2_000,
        sha256: async () => {
          candidateHashes += 1;
          return "abc";
        },
      },
      existing,
      async () => {
        existingHashes += 1;
        return "abc";
      },
    );

    expect(match).toBeNull();
    expect(candidateHashes).toBe(0);
    expect(existingHashes).toBe(0);
  });

  it("finds identical content even when names differ", async () => {
    const existing = [entry("1", "holiday.jpg", 5_000)];
    const match = await findDuplicate(
      { sizeBytes: 5_000, sha256: async () => "deadbeef" },
      existing,
      async () => "deadbeef",
    );

    expect(match).toEqual({ duplicateOfId: "1", sha256: "deadbeef" });
  });

  it("does not treat same name with different content as a duplicate", async () => {
    const existing = [entry("1", "IMG.jpg", 5_000)];
    const match = await findDuplicate(
      { sizeBytes: 5_000, sha256: async () => "aaaa" },
      existing,
      async () => "bbbb",
    );

    expect(match).toBeNull();
  });

  it("hashes the candidate once and checks each same-size entry in order", async () => {
    let candidateHashes = 0;
    const ensured: string[] = [];
    const existing = [
      entry("1", "first.jpg", 5_000),
      entry("2", "second.jpg", 9_999),
      entry("3", "third.jpg", 5_000),
    ];
    const match = await findDuplicate(
      {
        sizeBytes: 5_000,
        sha256: async () => {
          candidateHashes += 1;
          return "cafe";
        },
      },
      existing,
      async (item) => {
        ensured.push(item.id);
        return item.id === "3" ? "CAFE" : "beef";
      },
    );

    expect(match).toEqual({ duplicateOfId: "3", sha256: "cafe" });
    expect(candidateHashes).toBe(1);
    expect(ensured).toEqual(["1", "3"]);
  });

  it("uses a cached hash without recomputing it", async () => {
    const existing = [entry("1", "cached.jpg", 1_234, "abcd")];
    let ensured = 0;
    const match = await findDuplicate(
      { sizeBytes: 1_234, sha256: async () => "ABCD" },
      existing,
      async () => {
        ensured += 1;
        return "zzzz";
      },
    );

    expect(match).toEqual({ duplicateOfId: "1", sha256: "ABCD" });
    expect(ensured).toBe(0);
  });

  it("detects duplicates within the same selection as entries are added", async () => {
    const queue: DuplicateCandidate[] = [];
    const files = [
      { id: "a", name: "first.jpg", sizeBytes: 100, sha256: "1111" },
      { id: "b", name: "second.jpg", sizeBytes: 100, sha256: "2222" },
      { id: "c", name: "third.jpg", sizeBytes: 100, sha256: "1111" },
    ];
    const matches: (string | null)[] = [];
    for (const file of files) {
      const match = await findDuplicate(
        { sizeBytes: file.sizeBytes, sha256: async () => file.sha256 },
        queue,
        async (existing) => existing.sha256 ?? "",
      );
      matches.push(match?.duplicateOfId ?? null);
      if (!match) {
        queue.push(entry(file.id, file.name, file.sizeBytes, file.sha256));
      }
    }

    expect(matches).toEqual([null, null, "a"]);
    expect(queue.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("returns null for an empty queue without hashing", async () => {
    let hashed = false;
    const match = await findDuplicate(
      {
        sizeBytes: 1,
        sha256: async () => {
          hashed = true;
          return "x";
        },
      },
      [],
      async () => "x",
    );
    expect(match).toBeNull();
    expect(hashed).toBe(false);
  });
});
