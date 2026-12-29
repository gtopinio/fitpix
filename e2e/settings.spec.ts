import { expect, test } from "@playwright/test";
import { buildPng } from "../src/core/__fixtures__/image-builders";
import { gotoApp } from "./helpers";

test.describe("settings bar", () => {
  test("validates the target size and blocks compression when it is invalid", async ({ page }) => {
    await gotoApp(page);
    const compress = page.getByRole("button", { name: "Compress images" });
    await expect(compress).toBeDisabled();

    await page.getByTestId("file-input").setInputFiles([
      {
        name: "photo.png",
        mimeType: "image/png",
        buffer: Buffer.from(buildPng({ width: 100, height: 100 })),
      },
    ]);
    await expect(compress).toBeEnabled();

    const input = page.getByLabel("Target size", { exact: true });
    await expect(input).toHaveValue("1");

    await input.fill("");
    await expect(page.locator("#target-error")).toHaveText("Enter a target size.");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(compress).toBeDisabled();

    await input.fill("0");
    await expect(page.locator("#target-error")).toHaveText("Target size must be greater than zero.");
    await expect(compress).toBeDisabled();

    await input.fill("-5");
    await expect(page.locator("#target-error")).toHaveText("Target size must be greater than zero.");
    await expect(compress).toBeDisabled();

    await input.fill("abc");
    await expect(page.locator("#target-error")).toHaveText("Enter a number, like 500 KB or 1.5 MB.");
    await expect(compress).toBeDisabled();

    await input.fill("500");
    await expect(page.locator("#target-error")).toHaveCount(0);
    await expect(input).toHaveAttribute("aria-invalid", "false");
    await expect(page.locator("#target-help")).toBeVisible();
    await expect(compress).toBeEnabled();
  });

  test("converts the target between KB and MB using decimal units", async ({ page }) => {
    await gotoApp(page);
    const input = page.getByLabel("Target size", { exact: true });
    await expect(input).toHaveValue("1");

    await page.getByRole("combobox", { name: "Target size unit" }).click();
    await page.getByRole("option", { name: "KB" }).click();
    await expect(input).toHaveValue("1000");

    await input.fill("250");
    await expect(input).toHaveValue("250");
    await expect(page.locator("#target-error")).toHaveCount(0);

    await page.getByRole("combobox", { name: "Target size unit" }).click();
    await page.getByRole("option", { name: "MB" }).click();
    await expect(input).toHaveValue("0.25");
  });

  test("keeps format and option checkboxes in sync with the store", async ({ page }) => {
    await gotoApp(page);
    const format = page.getByRole("combobox", { name: "Format" });
    await expect(format).toContainText("Auto");
    await format.click();
    await page.getByRole("option", { name: "WebP" }).click();
    await expect(format).toContainText("WebP");

    const strip = page.getByRole("checkbox", { name: "Remove metadata" });
    await expect(strip).not.toBeChecked();
    await strip.click();
    await expect(strip).toBeChecked();
    await strip.click();
    await expect(strip).not.toBeChecked();

    const resize = page.getByRole("checkbox", { name: "Allow resizing" });
    await expect(resize).not.toBeChecked();
    await resize.click();
    await expect(resize).toBeChecked();
  });

  test("enables and disables the JPEG background color control", async ({ page }) => {
    await gotoApp(page);
    const useBackground = page.getByRole("checkbox", { name: "Use background color" });
    const color = page.getByLabel("Background color", { exact: true });
    await expect(useBackground).not.toBeChecked();
    await expect(color).toBeDisabled();

    await useBackground.click();
    await expect(useBackground).toBeChecked();
    await expect(color).toBeEnabled();
    await expect(color).toHaveValue("#ffffff");

    await color.evaluate((element) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "#00ff00");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(color).toHaveValue("#00ff00");

    await useBackground.click();
    await expect(useBackground).not.toBeChecked();
    await expect(color).toBeDisabled();
  });
});
