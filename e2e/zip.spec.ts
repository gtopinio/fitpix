import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { buildPng } from "../src/core/__fixtures__/image-builders";
import { readZip } from "../src/lib/__fixtures__/zip-reader";
import { gotoApp } from "./helpers";

async function generateSolidJpeg(
  page: Page,
  name: string,
  color: string,
  width = 160,
  height = 120,
): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const base64 = await page.evaluate(
    async ({ color: fill, w, h }) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("2D canvas is not available.");
      }
      context.fillStyle = fill;
      context.fillRect(0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.9);
      });
      if (!blob) {
        throw new Error("Could not encode the test JPEG.");
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i] ?? 0);
      }
      return btoa(binary);
    },
    { color, w: width, h: height },
  );
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(base64, "base64") };
}

async function forceFallbackZip(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: undefined,
      configurable: true,
    });
  });
}

test.describe("ZIP downloads", () => {
  test("zips finished results, excludes unfinished ones, and states the exclusion", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    await page.getByRole("combobox", { name: "Target size unit" }).click();
    await page.getByRole("option", { name: "KB" }).click();
    await page.getByLabel("Target size", { exact: true }).fill("5");

    const first = await generateSolidJpeg(page, "solid-a.jpg", "#2255aa");
    const second = await generateSolidJpeg(page, "solid-b.jpg", "#aa5522");
    const corruptPng = Buffer.concat([
      Buffer.from(buildPng({ width: 320, height: 240 })),
      Buffer.alloc(40_000),
    ]);
    await page.getByTestId("file-input").setInputFiles([
      first,
      second,
      { name: "broken.png", mimeType: "image/png", buffer: corruptPng },
    ]);

    const rowA = page.getByTestId("queue-row").filter({ hasText: "solid-a.jpg" });
    const rowB = page.getByTestId("queue-row").filter({ hasText: "solid-b.jpg" });
    const rowBroken = page.getByTestId("queue-row").filter({ hasText: "broken.png" });

    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(rowA.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });
    await expect(rowB.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });
    await expect(rowBroken.getByTestId("row-status")).toContainText("Failed", {
      timeout: 60_000,
    });

    await expect(page.getByTestId("zip-excluded")).toContainText(
      "1 image is not finished and excluded from the ZIP.",
    );

    await forceFallbackZip(page);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page.getByRole("button", { name: "Download ZIP" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      /^compressed-images_\d{4}-\d{2}-\d{2}_\d{4}\.zip$/,
    );
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    if (!filePath) {
      return;
    }
    const parsed = readZip(new Uint8Array(readFileSync(filePath)));
    expect(parsed.map((entry) => entry.name)).toEqual(["solid-a.jpg", "solid-b.jpg"]);
    expect(parsed.every((entry) => entry.method === 0)).toBe(true);
    expect(Buffer.compare(Buffer.from(parsed[0]?.data ?? []), first.buffer)).toBe(0);
    expect(Buffer.compare(Buffer.from(parsed[1]?.data ?? []), second.buffer)).toBe(0);
  });

  test("leaves results in place and shows no error when the save dialog is cancelled", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    const image = await generateSolidJpeg(page, "keep.jpg", "#338855");
    await page.getByTestId("file-input").setInputFiles([image]);
    const row = page.getByTestId("queue-row").filter({ hasText: "keep.jpg" });
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });

    await page.evaluate(() => {
      const holder = window as unknown as { __pickerCalls?: number };
      holder.__pickerCalls = 0;
      Object.defineProperty(window, "showSaveFilePicker", {
        configurable: true,
        value: async () => {
          holder.__pickerCalls = (holder.__pickerCalls ?? 0) + 1;
          throw new DOMException("The user aborted a request.", "AbortError");
        },
      });
    });

    let downloads = 0;
    page.on("download", () => {
      downloads += 1;
    });
    await page.getByRole("button", { name: "Download ZIP" }).click();
    await expect.poll(async () => page.evaluate(() => {
      const holder = window as unknown as { __pickerCalls?: number };
      return holder.__pickerCalls ?? 0;
    })).toBe(1);
    await expect(page.getByRole("button", { name: "Download ZIP" })).toBeEnabled();
    await expect(page.getByTestId("zip-error")).toHaveCount(0);
    await expect(row.getByTestId("row-status")).toContainText("Kept original");
    expect(downloads).toBe(0);
  });

  test("streams the archive to the picked file handle when available", async ({ page }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    const image = await generateSolidJpeg(page, "stream.jpg", "#884422");
    await page.getByTestId("file-input").setInputFiles([image]);
    const row = page.getByTestId("queue-row").filter({ hasText: "stream.jpg" });
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });

    await page.evaluate(() => {
      const holder = window as unknown as {
        __zipChunks?: number[][];
        __zipSaved?: boolean;
        __zipSuggested?: string;
      };
      holder.__zipChunks = [];
      holder.__zipSaved = false;
      Object.defineProperty(window, "showSaveFilePicker", {
        configurable: true,
        value: async (options: { suggestedName?: string }) => {
          holder.__zipSuggested = options.suggestedName;
          return {
            createWritable: async () =>
              new WritableStream<Uint8Array>({
                write(chunk) {
                  holder.__zipChunks?.push(Array.from(chunk));
                },
                close() {
                  holder.__zipSaved = true;
                },
              }),
          };
        },
      });
    });

    await page.getByRole("button", { name: "Download ZIP" }).click();
    await expect.poll(async () => page.evaluate(() => {
      const holder = window as unknown as { __zipSaved?: boolean };
      return holder.__zipSaved === true;
    })).toBe(true);

    const saved = await page.evaluate(() => {
      const holder = window as unknown as {
        __zipChunks?: number[][];
        __zipSuggested?: string;
      };
      return { chunks: holder.__zipChunks ?? [], suggested: holder.__zipSuggested ?? "" };
    });
    expect(saved.suggested).toMatch(/^compressed-images_\d{4}-\d{2}-\d{2}_\d{4}\.zip$/);
    const total = saved.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of saved.chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const parsed = readZip(bytes);
    expect(parsed.map((entry) => entry.name)).toEqual(["stream.jpg"]);
    expect(Buffer.compare(Buffer.from(parsed[0]?.data ?? []), image.buffer)).toBe(0);
  });
});
