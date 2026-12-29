import { expect, test, type Page } from "@playwright/test";
import { buildPng } from "../src/core/__fixtures__/image-builders";
import { gotoApp } from "./helpers";

type GeneratedSpec = {
  name: string;
  width: number;
  height: number;
  kind: "noise" | "solid";
  quality?: number;
  seed?: number;
  color?: string;
};

async function dropGeneratedJpegs(page: Page, specs: GeneratedSpec[]): Promise<void> {
  await page.evaluate(async (fileSpecs) => {
    const makeFile = (spec: GeneratedSpec): Promise<File> =>
      new Promise((resolve, reject) => {
        const canvas = document.createElement("canvas");
        canvas.width = spec.width;
        canvas.height = spec.height;
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("2D canvas is not available."));
          return;
        }
        if (spec.kind === "solid") {
          context.fillStyle = spec.color ?? "#3366cc";
          context.fillRect(0, 0, spec.width, spec.height);
        } else {
          const image = context.createImageData(spec.width, spec.height);
          let seed = spec.seed ?? 123456789;
          const rand = (): number => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 0xffffffff;
          };
          for (let i = 0; i < image.data.length; i += 4) {
            const noise = Math.floor(rand() * 90);
            image.data[i] = Math.min(255, Math.floor(rand() * 150) + noise);
            image.data[i + 1] = Math.min(255, Math.floor(rand() * 150) + noise);
            image.data[i + 2] = Math.min(255, Math.floor(rand() * 150) + noise);
            image.data[i + 3] = 255;
          }
          context.putImageData(image, 0, 0);
        }
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Could not encode the test JPEG."));
              return;
            }
            resolve(new File([blob], spec.name, { type: "image/jpeg" }));
          },
          "image/jpeg",
          spec.quality ?? 0.95,
        );
      });

    const transfer = new DataTransfer();
    for (const spec of fileSpecs) {
      transfer.items.add(await makeFile(spec));
    }
    const zone = document.querySelector('[data-testid="drop-zone"]');
    if (!zone) {
      throw new Error("Drop zone was not found.");
    }
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    zone.dispatchEvent(event);
  }, specs);
}

function rowFor(page: Page, name: string) {
  return page.getByTestId("queue-row").filter({ hasText: name });
}

test.describe("queue list", () => {
  test("applies a target override to selected rows only", async ({ page }) => {
    await gotoApp(page);
    await page.getByTestId("file-input").setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: Buffer.from(buildPng({ width: 100, height: 100 })) },
      { name: "two.png", mimeType: "image/png", buffer: Buffer.from(buildPng({ width: 120, height: 100 })) },
      { name: "three.png", mimeType: "image/png", buffer: Buffer.from(buildPng({ width: 140, height: 100 })) },
    ]);
    await expect(page.getByTestId("queue-row")).toHaveCount(3);

    const one = rowFor(page, "one.png");
    const two = rowFor(page, "two.png");
    const three = rowFor(page, "three.png");

    await one.getByRole("checkbox", { name: "Select one.png" }).click();
    await two.getByRole("checkbox", { name: "Select two.png" }).click();
    await expect(page.getByTestId("selection-count")).toHaveText("2 selected");

    const targetInput = page.getByLabel("Target for selected");
    await targetInput.fill("200");
    await page.getByRole("button", { name: "Apply target" }).click();

    await expect(one.getByTestId("row-custom")).toHaveText("Custom");
    await expect(two.getByTestId("row-custom")).toHaveText("Custom");
    await expect(one.getByTestId("row-target")).toHaveText("Target 200 KB");
    await expect(two.getByTestId("row-target")).toHaveText("Target 200 KB");
    await expect(three.getByTestId("row-custom")).toHaveCount(0);
    await expect(three.getByTestId("row-target")).toHaveText("Target 1 MB");

    await one.getByRole("button", { name: "Reset one.png" }).click();
    await expect(one.getByTestId("row-custom")).toHaveCount(0);
    await expect(one.getByTestId("row-target")).toHaveText("Target 1 MB");
    await expect(two.getByTestId("row-custom")).toHaveText("Custom");
  });

  test("edits a single image override in the customize dialog", async ({ page }) => {
    await gotoApp(page);
    await page.getByTestId("file-input").setInputFiles([
      { name: "single.png", mimeType: "image/png", buffer: Buffer.from(buildPng({ width: 100, height: 100 })) },
    ]);
    const row = rowFor(page, "single.png");
    await row.getByRole("button", { name: "Customize single.png" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Custom settings" })).toBeVisible();
    await dialog.getByLabel("Target size").fill("0.5");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(row.getByTestId("row-custom")).toHaveText("Custom");
    await expect(row.getByTestId("row-target")).toHaveText("Target 500 KB");
  });

  test("cancels a running batch, returning unfinished rows to ready and keeping finished results", async ({ page }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    await dropGeneratedJpegs(page, [
      { name: "small-solid.jpg", width: 320, height: 240, kind: "solid" },
    ]);
    const smallRow = rowFor(page, "small-solid.jpg");
    await expect(smallRow).toBeVisible();

    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(smallRow.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 30_000,
    });

    await dropGeneratedJpegs(page, [
      { name: "big-noise-a.jpg", width: 2600, height: 1900, kind: "noise", seed: 11 },
      { name: "big-noise-b.jpg", width: 2600, height: 1900, kind: "noise", seed: 29 },
    ]);
    const bigA = rowFor(page, "big-noise-a.jpg");
    const bigB = rowFor(page, "big-noise-b.jpg");
    await expect(bigA).toBeVisible();
    await expect(bigB).toBeVisible();

    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(
      page.getByTestId("queue-row").filter({ hasText: /Compressing/ }).first(),
    ).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Cancel batch" }).click();

    await expect(bigA.getByTestId("row-status")).toContainText("Ready", { timeout: 20_000 });
    await expect(bigB.getByTestId("row-status")).toContainText("Ready", { timeout: 20_000 });
    await expect(smallRow.getByTestId("row-status")).toContainText("Kept original");
  });

  test("retries a failed image", async ({ page }) => {
    test.setTimeout(90_000);
    await gotoApp(page);

    // Target 10 bytes forces re-encoding; the fixture PNG has a valid header but corrupt pixel data.
    await page.getByRole("combobox", { name: "Target size unit" }).click();
    await page.getByRole("option", { name: "KB" }).click();
    await page.getByLabel("Target size", { exact: true }).fill("0.01");

    const corruptBytes = buildPng({ width: 320, height: 240 });
    await page.getByTestId("file-input").setInputFiles([
      { name: "broken.png", mimeType: "image/png", buffer: Buffer.from(corruptBytes) },
    ]);
    const row = rowFor(page, "broken.png");
    await expect(row).toBeVisible();

    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Failed", { timeout: 30_000 });
    const retry = row.getByRole("button", { name: "Retry broken.png" });
    await expect(retry).toBeVisible();

    await page.evaluate(() => {
      const status = document.querySelector(
        '[data-testid="queue-row"] [data-testid="row-status"]',
      );
      const store = window as unknown as {
        __statuses?: string[];
        __observer?: MutationObserver;
      };
      store.__statuses = status ? [status.textContent ?? ""] : [];
      if (status) {
        const observer = new MutationObserver(() => {
          store.__statuses?.push(status.textContent ?? "");
        });
        observer.observe(status, { childList: true, subtree: true, characterData: true });
        store.__observer = observer;
      }
    });

    await retry.click();
    await expect(row.getByTestId("row-status")).toContainText("Failed", { timeout: 30_000 });
    const statuses = await page.evaluate(() => {
      const store = window as unknown as {
        __statuses?: string[];
        __observer?: MutationObserver;
      };
      store.__observer?.disconnect();
      return store.__statuses ?? [];
    });
    expect(statuses.some((text) => /Queued|Compressing/.test(text))).toBe(true);
    expect(statuses.some((text) => /Failed/.test(text))).toBe(true);
  });
});
