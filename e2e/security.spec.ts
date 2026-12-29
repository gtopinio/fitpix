import { expect, test, type Page } from "@playwright/test";

async function dropGeneratedJpeg(page: Page, name: string): Promise<void> {
  await page.evaluate(async (fileName) => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("2D canvas is not available.");
    }
    const image = context.createImageData(400, 300);
    let seed = 12345;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = Math.floor(rand() * 220);
      image.data[i + 1] = Math.floor(rand() * 180);
      image.data[i + 2] = Math.floor(rand() * 160);
      image.data[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.92);
    });
    if (!blob) {
      throw new Error("Could not encode the test JPEG.");
    }
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], fileName, { type: "image/jpeg" }));
    const zone = document.querySelector('[data-testid="drop-zone"]');
    if (!zone) {
      throw new Error("Drop zone was not found.");
    }
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    zone.dispatchEvent(event);
  }, name);
}

test.describe("content security policy and local-only processing", () => {
  test("has no CSP violations and makes no off-origin requests during the workflow", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const holder = window as unknown as { __cspViolations?: string[] };
      holder.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        holder.__cspViolations?.push(`${event.effectiveDirective} ${event.blockedURI}`);
      });
    });

    const requests: string[] = [];
    page.on("request", (request) => {
      requests.push(request.url());
    });
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => {
      consoleErrors.push(error.message);
    });

    const response = await page.goto("/");
    expect(response).not.toBeNull();
    const csp = response?.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    await page.waitForSelector("html[data-ready='true']");

    await dropGeneratedJpeg(page, "secure.jpg");
    const row = page.getByTestId("queue-row").filter({ hasText: "secure.jpg" });
    await expect(row).toBeVisible();
    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(row.getByTestId("row-status")).toContainText(/Kept original|Done/, {
      timeout: 60_000,
    });

    const violations = await page.evaluate(() => {
      const holder = window as unknown as { __cspViolations?: string[] };
      return holder.__cspViolations ?? [];
    });
    expect(violations).toEqual([]);

    const origin = new URL(baseURL ?? "http://127.0.0.1:4173").origin;
    const offOrigin = requests.filter((url) => {
      if (url.startsWith("blob:") || url.startsWith("data:")) {
        return false;
      }
      try {
        return new URL(url).origin !== origin;
      } catch {
        return true;
      }
    });
    expect(offOrigin).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
