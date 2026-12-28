import { expect, test } from "@playwright/test";

const TARGET_BYTES = 400_000;

test("module worker compresses a JPEG below the target with jSquash", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
  });

  await page.goto("/spike");
  await page.getByRole("button", { name: "Run JPEG spike" }).click();
  await expect(page.getByTestId("spike-result")).toBeVisible({ timeout: 60_000 });

  const outputBytes = Number(await page.getByTestId("spike-output-bytes").textContent());
  const inputBytes = Number(await page.getByTestId("spike-input-bytes").textContent());
  const attempts = Number(await page.getByTestId("spike-attempts").textContent());
  const quality = Number(await page.getByTestId("spike-quality").textContent());

  expect(outputBytes).toBeGreaterThan(0);
  expect(outputBytes).toBeLessThanOrEqual(TARGET_BYTES);
  expect(inputBytes).toBeGreaterThan(outputBytes);
  expect(attempts).toBeGreaterThan(0);
  expect(attempts).toBeLessThanOrEqual(7);
  expect(quality).toBeGreaterThanOrEqual(30);
  expect(quality).toBeLessThanOrEqual(95);
  expect(consoleErrors).toEqual([]);
});
