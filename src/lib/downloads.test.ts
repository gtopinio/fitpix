import { describe, expect, it } from "vitest";
import type { QueueItem, QueueStatus } from "@/core/types";
import { namedDoneResults } from "./downloads";

function doneItem(id: string, name: string, status: QueueStatus, size = 100): QueueItem {
  return {
    id,
    file: new File(["x".repeat(size)], name, { type: "image/jpeg" }),
    inputFormat: "jpeg",
    width: 100,
    height: 100,
    selected: false,
    status,
  };
}

const done = (format: "jpeg" | "webp" | "png", keptOriginal: boolean): QueueStatus => ({
  state: "done",
  blob: new Blob(["result"]),
  format,
  bytes: 50,
  width: 100,
  height: 100,
  notes: [],
  keptOriginal,
});

describe("namedDoneResults", () => {
  it("names finished results in queue order and skips unfinished items", () => {
    const items = [
      doneItem("1", "a.jpg", done("jpeg", false)),
      doneItem("2", "b.png", { state: "ready" }),
      doneItem("3", "c.png", done("webp", false)),
      doneItem("4", "d.jpg", { state: "failed", code: "decode-failed", message: "Bad" }),
    ];
    const named = namedDoneResults(items);
    expect(named.map((entry) => entry.name)).toEqual(["a_compressed.jpg", "c_compressed.webp"]);
    expect(named.map((entry) => entry.item.id)).toEqual(["1", "3"]);
  });

  it("keeps original names for kept originals and resolves case-insensitive collisions", () => {
    const items = [
      doneItem("1", "a.jpg", done("jpeg", true)),
      doneItem("2", "A.jpg", done("jpeg", false)),
      doneItem("3", "a.JPG", done("jpeg", true)),
    ];
    const named = namedDoneResults(items);
    expect(named.map((entry) => entry.name)).toEqual([
      "a.jpg",
      "A_compressed.jpg",
      "a-2.JPG",
    ]);
  });

  it("returns an empty list when nothing is done", () => {
    expect(namedDoneResults([doneItem("1", "a.jpg", { state: "queued" })])).toEqual([]);
  });
});
