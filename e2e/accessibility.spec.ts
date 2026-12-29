import { statSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { buildPng } from "../src/core/__fixtures__/image-builders";
import { gotoApp } from "./helpers";

test.use({ reducedMotion: "reduce" });

async function generateJpegFile(
  page: Page,
  name: string,
  width = 320,
  height = 240,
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
      context.fillStyle = "#2f6fed";
      context.fillRect(0, 0, w, h);
      context.fillStyle = "#f4c542";
      context.fillRect(w / 4, h / 4, w / 2, h / 2);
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

async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const summary = results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.help} [${violation.nodes
        .map((node) => node.target.join(" "))
        .join(", ")}]`,
  );
  expect(summary).toEqual([]);
}

type ActiveInfo = {
  tag: string;
  text: string;
  ariaLabel: string | null;
  id: string;
};

async function activeInfo(page: Page): Promise<ActiveInfo | null> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) {
      return null;
    }
    return {
      tag: element.tagName,
      text: (element.textContent ?? "").trim(),
      ariaLabel: element.getAttribute("aria-label"),
      id: element.id,
    };
  });
}

async function tabTo(
  page: Page,
  match: (info: ActiveInfo) => boolean,
  maxTabs = 80,
): Promise<void> {
  for (let i = 0; i < maxTabs; i += 1) {
    await page.keyboard.press("Tab");
    const info = await activeInfo(page);
    if (info && match(info)) {
      return;
    }
  }
  throw new Error("Target was not reachable with Tab.");
}

async function expectVisibleFocus(page: Page): Promise<void> {
  const styles = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) {
      return null;
    }
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    };
  });
  expect(styles).not.toBeNull();
  const hasOutline =
    styles !== null && styles.outlineStyle !== "none" && styles.outlineWidth !== "0px";
  const hasShadow =
    styles !== null && styles.boxShadow !== "none" && styles.boxShadow !== "";
  expect(hasOutline || hasShadow).toBe(true);
}

async function openPickerWithKeyboard(page: Page) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await expect(page.getByRole("button", { name: "Add images" })).toBeFocused();
    const chooserPromise = page.waitForEvent("filechooser", { timeout: 3_000 });
    await page.keyboard.press(attempt % 2 === 0 ? "Enter" : "Space");
    try {
      return await chooserPromise;
    } catch {
      await expectVisibleFocus(page);
    }
  }
  throw new Error("File picker did not open from the keyboard.");
}

test.describe("accessibility and responsive layout", () => {
  test("mobile cards at 360 px without horizontal scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await gotoApp(page);
    await page.getByTestId("file-input").setInputFiles([
      {
        name: "card-one.png",
        mimeType: "image/png",
        buffer: Buffer.from(buildPng({ width: 320, height: 240 })),
      },
      {
        name: "card-two.png",
        mimeType: "image/png",
        buffer: Buffer.from(buildPng({ width: 640, height: 480 })),
      },
    ]);
    await expect(page.getByTestId("queue-row")).toHaveCount(2);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    const direction = await page
      .getByTestId("queue-row")
      .first()
      .evaluate((element) => getComputedStyle(element).flexDirection);
    expect(direction).toBe("column");

    for (const name of ["Add images", "Compress images"]) {
      const button = page.getByRole("button", { name });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(360);
      }
    }
  });

  test("keyboard-only workflow adds, compresses, and downloads with visible focus", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    const image = await generateJpegFile(page, "keyboard.jpg");

    await tabTo(page, (info) => info.tag === "BUTTON" && info.text.includes("Add images"));
    await expectVisibleFocus(page);
    const chooser = await openPickerWithKeyboard(page);
    await chooser.setFiles([image]);

    const row = page.getByTestId("queue-row").filter({ hasText: "keyboard.jpg" });
    await expect(row).toBeVisible();

    await tabTo(page, (info) => info.tag === "BUTTON" && info.text.includes("Compress images"));
    await expectVisibleFocus(page);
    await page.keyboard.press("Enter");
    await expect(row.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });

    await tabTo(page, (info) => info.ariaLabel === "Select keyboard.jpg");
    await expectVisibleFocus(page);
    await page.keyboard.press("Space");
    await expect(page.getByTestId("selection-count")).toHaveText("1 selected");

    await tabTo(page, (info) => (info.ariaLabel ?? "").startsWith("Download keyboard.jpg"));
    await expectVisibleFocus(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.keyboard.press("Enter"),
    ]);
    expect(download.suggestedFilename()).toBe("keyboard.jpg");
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    if (filePath) {
      expect(statSync(filePath).size).toBe(image.buffer.length);
    }
  });

  test("has zero axe violations on empty, queued, completed, and comparison states", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await gotoApp(page);
    await expectNoAxeViolations(page);

    await page.getByTestId("file-input").setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: Buffer.from(buildPng({ width: 320, height: 240 })) },
      { name: "two.png", mimeType: "image/png", buffer: Buffer.from(buildPng({ width: 640, height: 480 })) },
    ]);
    await expect(page.getByTestId("queue-row")).toHaveCount(2);
    await expectNoAxeViolations(page);

    const image = await generateJpegFile(page, "axe.jpg");
    await page.getByTestId("file-input").setInputFiles([image]);
    const row = page.getByTestId("queue-row").filter({ hasText: "axe.jpg" });
    await expect(row).toBeVisible();
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText("Kept original", {
      timeout: 60_000,
    });
    await expectNoAxeViolations(page);

    await row.getByRole("button", { name: "Compare axe.jpg" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Compare axe.jpg" })).toBeFocused();

    await page.getByLabel("Target size", { exact: true }).fill("");
    await expect(page.locator("#target-error")).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByLabel("Target size", { exact: true }).fill("1");
    await expect(page.locator("#target-error")).toHaveCount(0);

    await row.getByRole("button", { name: "Customize axe.jpg" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Customize axe.jpg" })).toBeFocused();
  });
});
