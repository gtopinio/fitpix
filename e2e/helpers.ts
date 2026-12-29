import type { Page } from "@playwright/test";

export async function gotoApp(page: Page): Promise<void> {
  await page.goto("/");
  await page.waitForSelector("html[data-ready='true']");
}
