import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./helpers";

type GenSpec = {
  name: string;
  width: number;
  height: number;
  seed: number;
  smooth?: boolean;
};

async function dropJpeg(page: Page, spec: GenSpec): Promise<void> {
  await page.evaluate(async (fileSpec) => {
    const file = await new Promise<File>((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = fileSpec.width;
      canvas.height = fileSpec.height;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("2D canvas is not available."));
        return;
      }
      const image = context.createImageData(fileSpec.width, fileSpec.height);
      let seed = fileSpec.seed;
      const rand = (): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      for (let y = 0; y < fileSpec.height; y += 1) {
        for (let x = 0; x < fileSpec.width; x += 1) {
          const i = (y * fileSpec.width + x) * 4;
          if (fileSpec.smooth) {
            const noise = (rand() - 0.5) * 6;
            image.data[i] = Math.max(0, Math.min(255, 128 + 70 * Math.sin(x / 130) + noise));
            image.data[i + 1] = Math.max(0, Math.min(255, 128 + 60 * Math.cos(y / 150) + noise));
            image.data[i + 2] = Math.max(
              0,
              Math.min(255, 128 + 55 * Math.sin((x - y) / 170) + noise),
            );
          } else {
            const noise = Math.floor(rand() * 30);
            image.data[i] = 120 + noise;
            image.data[i + 1] = 100 + noise;
            image.data[i + 2] = 140 + noise;
          }
          image.data[i + 3] = 255;
        }
      }
      context.putImageData(image, 0, 0);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Could not encode the test JPEG."));
            return;
          }
          resolve(new File([blob], fileSpec.name, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.95,
      );
    });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const zone = document.querySelector('[data-testid="drop-zone"]');
    if (!zone) {
      throw new Error("Drop zone was not found.");
    }
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    zone.dispatchEvent(event);
  }, spec);
}

async function generateJpegBuffer(
  page: Page,
  name: string,
  width: number,
  height: number,
): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const base64 = await page.evaluate(
    async ({ w, h }) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("2D canvas is not available.");
      }
      context.fillStyle = "#4466aa";
      context.fillRect(0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.9);
      });
      if (!blob) {
        throw new Error("Could not encode the test JPEG.");
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    },
    { w: width, h: height },
  );
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(base64, "base64") };
}

function formatBytes(bytes: number): string {
  const trim = (value: number): string => {
    if (value >= 100) return String(Math.round(value));
    if (value >= 10) return String(Math.round(value * 10) / 10);
    return String(Math.round(value * 100) / 100);
  };
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${trim(bytes / 1_000)} KB`;
  return `${trim(bytes / 1_000_000)} MB`;
}

test.describe("single download and summary", () => {
  test("downloads a compressed WebP with the expected name and a size at or under target", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    await page.getByRole("combobox", { name: "Target size unit" }).click();
    await page.getByRole("option", { name: "KB" }).click();
    await page.getByLabel("Target size", { exact: true }).fill("50");
    await page.getByRole("combobox", { name: "Format" }).click();
    await page.getByRole("option", { name: "WebP" }).click();

    await dropJpeg(page, {
      name: "holiday.jpg",
      width: 1000,
      height: 750,
      seed: 9,
      smooth: true,
    });
    const row = page.getByTestId("queue-row").filter({ hasText: "holiday.jpg" });
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Done", { timeout: 90_000 });
    await expect(row.getByTestId("row-status")).toContainText("WebP");

    const downloadButton = row.getByRole("button", { name: "Download holiday_compressed.webp" });
    await expect(downloadButton).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
    expect(download.suggestedFilename()).toBe("holiday_compressed.webp");
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    if (!filePath) {
      return;
    }
    const bytes = readFileSync(filePath);
    expect(bytes.length).toBeGreaterThan(0);
    expect(bytes.length).toBeLessThanOrEqual(50_000);
    expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");

    const summary = page.getByTestId("result-summary");
    await expect(summary).toBeVisible();
    await expect(page.getByTestId("summary-original")).toContainText("Original");
    await expect(page.getByTestId("summary-result")).toContainText(formatBytes(bytes.length));
    await expect(page.getByTestId("summary-savings")).toContainText("%");

    const rowMeta = (await row.getByTestId("row-meta").textContent()) ?? "";
    const sizeMatch = /· ([\d.]+ (?:B|KB|MB)) ·/.exec(rowMeta);
    expect(sizeMatch?.[1]).toBeDefined();
    if (sizeMatch?.[1]) {
      await expect(page.getByTestId("summary-original")).toContainText(sizeMatch[1]);
    }
  });

  test("keeps the original filename for a kept original and shows the summary", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    const image = await generateJpegBuffer(page, "small.jpg", 320, 240);
    await page.getByTestId("file-input").setInputFiles([image]);
    const row = page.getByTestId("queue-row").filter({ hasText: "small.jpg" });
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });

    const downloadButton = row.getByRole("button", { name: "Download small.jpg" });
    await expect(downloadButton).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
    expect(download.suggestedFilename()).toBe("small.jpg");
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    if (filePath) {
      expect(readFileSync(filePath).length).toBe(image.buffer.length);
    }

    await expect(page.getByTestId("summary-original")).toContainText(
      formatBytes(image.buffer.length),
    );
    await expect(page.getByTestId("summary-result")).toContainText(
      formatBytes(image.buffer.length),
    );
    await expect(page.getByTestId("summary-savings")).toContainText("0 B (0%)");
  });
});
