import { describe, expect, it } from "vitest";
import { readZip } from "./__fixtures__/zip-reader";
import {
  createZipBlob,
  saveZipWithPicker,
  type SaveFilePicker,
  type ZipEntry,
  type ZipFileHandle,
  type ZipWritable,
} from "./zip";

function entriesFixture(): ZipEntry[] {
  return [
    { name: "one.jpg", blob: new Blob(["first file contents"]), bytes: 19 },
    { name: "two.png", blob: new Blob([new Uint8Array([1, 2, 3, 4, 5])]), bytes: 5 },
  ];
}

describe("createZipBlob", () => {
  it("stores entries uncompressed with the provided names", async () => {
    const blob = await createZipBlob(entriesFixture());
    expect(blob.type).toBe("application/zip");
    const parsed = readZip(new Uint8Array(await blob.arrayBuffer()));
    expect(parsed.map((item) => item.name)).toEqual(["one.jpg", "two.png"]);
    expect(parsed.map((item) => item.method)).toEqual([0, 0]);
    expect(new TextDecoder().decode(parsed[0]?.data)).toBe("first file contents");
    expect(Array.from(parsed[1]?.data ?? [])).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("saveZipWithPicker", () => {
  it("streams the archive into the picked file handle", async () => {
    const chunks: Uint8Array[] = [];
    let suggestedName: string | undefined;
    const picker: SaveFilePicker = async (options) => {
      suggestedName = options.suggestedName;
      const handle: ZipFileHandle = {
        createWritable: async (): Promise<ZipWritable> =>
          new WritableStream<Uint8Array>({
            write(chunk) {
              chunks.push(new Uint8Array(chunk));
            },
          }),
      };
      return handle;
    };

    const result = await saveZipWithPicker(
      entriesFixture(),
      "compressed-images_2026-12-29_0905.zip",
      picker,
    );
    expect(result).toBe("saved");
    expect(suggestedName).toBe("compressed-images_2026-12-29_0905.zip");

    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const parsed = readZip(bytes);
    expect(parsed.map((item) => item.name)).toEqual(["one.jpg", "two.png"]);
    expect(new TextDecoder().decode(parsed[0]?.data)).toBe("first file contents");
  });

  it("returns cancelled when the save dialog is dismissed", async () => {
    const picker: SaveFilePicker = async () => {
      throw new DOMException("The user aborted a request.", "AbortError");
    };
    const result = await saveZipWithPicker(entriesFixture(), "out.zip", picker);
    expect(result).toBe("cancelled");
  });

  it("propagates non-cancel errors", async () => {
    const picker: SaveFilePicker = async () => {
      throw new Error("Disk is full.");
    };
    await expect(saveZipWithPicker(entriesFixture(), "out.zip", picker)).rejects.toThrow(
      "Disk is full.",
    );
  });
});
