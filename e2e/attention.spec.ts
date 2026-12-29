import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./helpers";

type NoiseSpec = {
  name: string;
  width: number;
  height: number;
  seed: number;
  kind?: "noise" | "smooth";
};

async function dropNoiseJpeg(page: Page, spec: NoiseSpec): Promise<void> {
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
      if (fileSpec.kind === "smooth") {
        for (let y = 0; y < fileSpec.height; y += 1) {
          for (let x = 0; x < fileSpec.width; x += 1) {
            const i = (y * fileSpec.width + x) * 4;
            const noise = (rand() - 0.5) * 6;
            image.data[i] = Math.max(
              0,
              Math.min(255, 128 + 70 * Math.sin(x / 130) + 25 * Math.sin((x + y) / 190) + noise),
            );
            image.data[i + 1] = Math.max(
              0,
              Math.min(255, 128 + 60 * Math.cos(y / 150) + noise),
            );
            image.data[i + 2] = Math.max(
              0,
              Math.min(255, 128 + 55 * Math.sin((x - y) / 170) + noise),
            );
            image.data[i + 3] = 255;
          }
        }
      } else {
        for (let i = 0; i < image.data.length; i += 4) {
          const noise = Math.floor(rand() * 110);
          image.data[i] = Math.min(255, Math.floor(rand() * 140) + noise);
          image.data[i + 1] = Math.min(255, Math.floor(rand() * 140) + noise);
          image.data[i + 2] = Math.min(255, Math.floor(rand() * 140) + noise);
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

function rowFor(page: Page, name: string) {
  return page.getByTestId("queue-row").filter({ hasText: name });
}

function parseSmallestBytes(text: string): number {
  const match = /Smallest reached: ([\d.]+) (B|KB|MB)/.exec(text);
  if (!match) {
    throw new Error(`Could not parse smallest size from: ${text}`);
  }
  const value = Number(match[1]);
  const unit = match[2];
  if (unit === "KB") {
    return value * 1_000;
  }
  if (unit === "MB") {
    return value * 1_000_000;
  }
  return value;
}

async function selectUnit(page: Page, unit: "KB" | "MB"): Promise<void> {
  await page.getByRole("combobox", { name: "Target size unit" }).click();
  await page.getByRole("option", { name: unit }).click();
}

test.describe("needs-attention actions and comparison", () => {
  test("lowering the quality floor makes a previously unreachable target succeed", async ({ page }) => {
    test.setTimeout(150_000);
    await gotoApp(page);
    await selectUnit(page, "KB");
    await page.getByLabel("Target size", { exact: true }).fill("5");
    const spec: NoiseSpec = { name: "noise.jpg", width: 1000, height: 750, seed: 42 };

    await dropNoiseJpeg(page, spec);
    const probeRow = rowFor(page, "noise.jpg");
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(probeRow.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });
    await expect(probeRow.getByTestId("unreachable-actions")).toBeVisible();

    // Probe the smallest size at the 30 quality floor (the 5 KB target is still unreachable).
    await probeRow.getByRole("button", { name: "Lower floor to 30" }).click();
    await expect(probeRow.getByTestId("row-status")).toContainText(/Compressing|Queued/, {
      timeout: 20_000,
    });
    await expect(probeRow.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });
    await expect(probeRow.getByRole("button", { name: "Lower floor to 30" })).toHaveCount(0);
    const smallestAtFloor30 = parseSmallestBytes(
      (await probeRow.getByTestId("row-status").textContent()) ?? "",
    );

    await probeRow.getByRole("button", { name: "Remove noise.jpg" }).click();
    const targetKb = Math.ceil((smallestAtFloor30 * 1.15) / 1_000);
    await page.getByLabel("Target size", { exact: true }).fill(String(targetKb));

    await dropNoiseJpeg(page, spec);
    const row = rowFor(page, "noise.jpg");
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });

    await row.getByRole("button", { name: "Lower floor to 30" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Done", { timeout: 60_000 });
    await expect(row.getByTestId("row-custom")).toHaveText("Custom");
  });

  test("allowing resizing keeps the aspect ratio and shows the new dimensions", async ({ page }) => {
    test.setTimeout(150_000);
    await gotoApp(page);
    await selectUnit(page, "KB");
    await page.getByLabel("Target size", { exact: true }).fill("50");

    await dropNoiseJpeg(page, { name: "resize-me.jpg", width: 1200, height: 900, seed: 31 });
    const row = rowFor(page, "resize-me.jpg");
    await expect(row.getByTestId("row-meta")).toContainText("1200 × 900");

    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });

    await row.getByRole("button", { name: "Allow resizing and retry" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Done", { timeout: 90_000 });
    const statusText = (await row.getByTestId("row-status").textContent()) ?? "";
    expect(statusText).toMatch(/Resized/);
    const dims = /(\d+) × (\d+)/.exec(statusText);
    expect(dims).not.toBeNull();
    const width = Number(dims?.[1]);
    const height = Number(dims?.[2]);
    expect(width).toBeLessThan(1200);
    expect(height).toBeLessThan(900);
    expect(Math.abs(width / height - 1200 / 900)).toBeLessThan(0.03);
  });

  test("converting to WebP reaches a target JPEG could not", async ({ page }) => {
    test.setTimeout(150_000);
    await gotoApp(page);
    await selectUnit(page, "KB");
    await page.getByLabel("Target size", { exact: true }).fill("5");
    const spec: NoiseSpec = {
      name: "convert-me.jpg",
      width: 1000,
      height: 750,
      seed: 555,
      kind: "smooth",
    };

    // Probe the smallest WebP size at its default floor with the tiny target.
    await dropNoiseJpeg(page, spec);
    const probe = rowFor(page, "convert-me.jpg");
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(probe.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });
    await probe.getByRole("button", { name: "Convert to WebP and retry" }).click();
    await expect(probe.getByTestId("row-status")).toContainText(/Compressing|Queued/, {
      timeout: 20_000,
    });
    await expect(probe.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });
    const webpSmallest = parseSmallestBytes(
      (await probe.getByTestId("row-status").textContent()) ?? "",
    );
    await expect(probe.getByRole("button", { name: "Convert to WebP and retry" })).toHaveCount(0);

    await probe.getByRole("button", { name: "Remove convert-me.jpg" }).click();
    const targetKb = Math.ceil((webpSmallest * 1.15) / 1_000);
    await page.getByLabel("Target size", { exact: true }).fill(String(targetKb));

    await dropNoiseJpeg(page, spec);
    const row = rowFor(page, "convert-me.jpg");
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Needs attention", {
      timeout: 60_000,
    });

    await row.getByRole("button", { name: "Convert to WebP and retry" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Done", { timeout: 90_000 });
    await expect(row.getByTestId("row-status")).toContainText("WebP");
    await expect(row.getByTestId("row-custom")).toHaveText("Custom");
  });

  test("compares original and compressed versions at the same scale with sizes", async ({ page }) => {
    await gotoApp(page);
    await dropNoiseJpeg(page, { name: "compare.jpg", width: 320, height: 240, seed: 5 });
    const row = rowFor(page, "compare.jpg");
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });

    await row.getByRole("button", { name: "Compare compare.jpg" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Before and after" })).toBeVisible();

    const original = dialog.getByTestId("compare-original");
    const compressed = dialog.getByTestId("compare-compressed");
    await expect(original).toContainText("Original —");
    await expect(original).toContainText("320 × 240");
    await expect(compressed).toContainText("Compressed —");
    await expect(compressed).toContainText("320 × 240");

    const originalImage = dialog.getByRole("img", { name: "Original image" });
    const compressedImage = dialog.getByRole("img", { name: "Compressed image" });
    await expect(originalImage).toBeVisible();
    await expect(compressedImage).toBeVisible();
    const originalSize = await originalImage.evaluate((element) => {
      const htmlElement = element as HTMLElement;
      return { width: htmlElement.offsetWidth, height: htmlElement.offsetHeight };
    });
    const compressedSize = await compressedImage.evaluate((element) => {
      const htmlElement = element as HTMLElement;
      return { width: htmlElement.offsetWidth, height: htmlElement.offsetHeight };
    });
    expect(originalSize.width).toBeGreaterThan(0);
    expect(originalSize.height).toBeGreaterThan(0);
    expect(compressedSize).toEqual(originalSize);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});
