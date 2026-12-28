import { expect, test, type Page } from "@playwright/test";

const SYNTHETIC_TARGET_BYTES = 400_000;
const PHOTO_TARGET_BYTES = 5_000_000;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });
  return errors;
}

test("module worker compresses a JPEG below the target with jSquash", async ({ page }) => {
  const consoleErrors = collectErrors(page);
  await page.goto("/spike");
  await page.getByRole("button", { name: "Run JPEG spike" }).click();
  await expect(page.getByTestId("spike-result")).toBeVisible({ timeout: 60_000 });

  const outputBytes = Number(await page.getByTestId("spike-output-bytes").textContent());
  const inputBytes = Number(await page.getByTestId("spike-input-bytes").textContent());
  const attempts = Number(await page.getByTestId("spike-attempts").textContent());
  const quality = Number(await page.getByTestId("spike-quality").textContent());

  expect(outputBytes).toBeGreaterThan(0);
  expect(outputBytes).toBeLessThanOrEqual(SYNTHETIC_TARGET_BYTES);
  expect(inputBytes).toBeGreaterThan(outputBytes);
  expect(attempts).toBeGreaterThan(0);
  expect(attempts).toBeLessThanOrEqual(7);
  expect(quality).toBeGreaterThanOrEqual(30);
  expect(quality).toBeLessThanOrEqual(95);
  await expect(page.getByTestId("spike-dimensions")).toHaveText("1600 x 1200");
  await expect(page.getByTestId("spike-decode-path")).toHaveText(/^(canvas|wasm)$/);
  expect(consoleErrors).toEqual([]);
});

test("chosen JPEG file is compressed in the worker", async ({ page }) => {
  const consoleErrors = collectErrors(page);
  await page.goto("/spike");

  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas is not available.");
    const gradient = context.createLinearGradient(0, 0, 800, 600);
    gradient.addColorStop(0, "#1e3a8a");
    gradient.addColorStop(1, "#f59e0b");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 800, 600);
    for (let i = 0; i < 400; i += 1) {
      context.fillStyle = `hsl(${(i * 37) % 360} 80% 50%)`;
      context.fillRect((i * 53) % 760, (i * 97) % 560, 80, 80);
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.95);
    });
    if (!blob) throw new Error("Could not build the JPEG buffer.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0);
    return btoa(binary);
  });

  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from(base64, "base64") });
  await expect(page.getByTestId("spike-result")).toBeVisible({ timeout: 60_000 });

  const outputBytes = Number(await page.getByTestId("spike-output-bytes").textContent());
  expect(outputBytes).toBeGreaterThan(0);
  expect(outputBytes).toBeLessThanOrEqual(PHOTO_TARGET_BYTES);
  await expect(page.getByTestId("spike-dimensions")).toHaveText("800 x 600");
  await expect(page.getByTestId("spike-decode-path")).toHaveText(/^(canvas|wasm)$/);
  expect(consoleErrors).toEqual([]);
});
