import { expect, test, type Page } from "@playwright/test";
import {
  asciiBytes,
  buildJpeg,
  buildPng,
  buildWebpExtended,
  buildWebpLossy,
  concatBytes,
} from "../src/core/__fixtures__/image-builders";

function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes);
}

function heicBytes(): Uint8Array {
  return concatBytes(
    new Uint8Array([0, 0, 0, 24]),
    asciiBytes("ftypheic"),
    new Uint8Array([0, 0, 0, 0]),
    asciiBytes("mif1heic"),
  );
}

async function gotoApp(page: Page): Promise<void> {
  await page.goto("/");
  await page.waitForSelector("html[data-ready='true']");
}

async function dropFile(page: Page, name: string, mimeType: string, bytes: Uint8Array): Promise<void> {
  const base64 = Buffer.from(bytes).toString("base64");
  await page.evaluate(
    ({ fileName, type, data }) => {
      const binary = atob(data);
      const content = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        content[i] = binary.charCodeAt(i);
      }
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], fileName, { type }));
      const zone = document.querySelector('[data-testid="drop-zone"]');
      if (!zone) {
        throw new Error("Drop zone was not found.");
      }
      const event = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", { value: transfer });
      zone.dispatchEvent(event);
    },
    { fileName: name, type: mimeType, data: base64 },
  );
}

test.describe("image intake", () => {
  test("adds images through the file picker and shows their details", async ({ page }) => {
    await gotoApp(page);
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: "Add images" }).click(),
    ]);
    await chooser.setFiles([
      { name: "photo.png", mimeType: "image/png", buffer: toBuffer(buildPng({ width: 640, height: 480 })) },
      {
        name: "pic.jpg",
        mimeType: "image/jpeg",
        buffer: toBuffer(buildJpeg({ width: 800, height: 600 })),
      },
    ]);

    const items = page.getByTestId("queue-item");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("photo.png");
    await expect(items.nth(0)).toContainText("PNG");
    await expect(items.nth(0)).toContainText("640 × 480");
    await expect(items.nth(1)).toContainText("pic.jpg");
    await expect(items.nth(1)).toContainText("JPEG");
    await expect(items.nth(1)).toContainText("800 × 600");
    await expect(page.getByTestId("intake-status")).toHaveText("Added 2 images.");
  });

  test("adds images dropped onto the drop zone", async ({ page }) => {
    await gotoApp(page);
    await dropFile(page, "dropped.webp", "image/webp", buildWebpLossy({ width: 320, height: 240 }));

    const items = page.getByTestId("queue-item");
    await expect(items).toHaveCount(1);
    await expect(items.nth(0)).toContainText("dropped.webp");
    await expect(items.nth(0)).toContainText("WEBP");
    await expect(items.nth(0)).toContainText("320 × 240");
  });

  test("shows rejection reasons while queueing valid files from the same selection", async ({ page }) => {
    await gotoApp(page);
    await page.getByTestId("file-input").setInputFiles([
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
      {
        name: "anim.webp",
        mimeType: "image/webp",
        buffer: toBuffer(buildWebpExtended({ width: 100, height: 80, animated: true })),
      },
      {
        name: "huge.jpg",
        mimeType: "image/jpeg",
        buffer: toBuffer(buildJpeg({ width: 12000, height: 9000 })),
      },
      { name: "file.heic", mimeType: "image/heic", buffer: toBuffer(heicBytes()) },
      // PNG bytes with a .jpg name: format is detected from content.
      {
        name: "mislabeled.jpg",
        mimeType: "image/jpeg",
        buffer: toBuffer(buildPng({ width: 320, height: 240 })),
      },
    ]);

    const items = page.getByTestId("queue-item");
    await expect(items).toHaveCount(1);
    await expect(items.nth(0)).toContainText("mislabeled.jpg");
    await expect(items.nth(0)).toContainText("PNG");

    const rejectionBlock = page.getByTestId("intake-rejections");
    await expect(rejectionBlock).toBeVisible();
    await expect(rejectionBlock).toHaveAttribute("role", "alert");
    const rejections = page.getByTestId("intake-rejection");
    await expect(rejections).toHaveCount(4);
    await expect(rejections.nth(0)).toContainText("notes.txt");
    await expect(rejections.nth(0)).toContainText(/unsupported file type/i);
    await expect(rejections.nth(1)).toContainText("anim.webp");
    await expect(rejections.nth(1)).toContainText(/animation|animated/i);
    await expect(rejections.nth(2)).toContainText("huge.jpg");
    await expect(rejections.nth(2)).toContainText(/MP limit/i);
    await expect(rejections.nth(3)).toContainText("file.heic");
    await expect(rejections.nth(3)).toContainText(/unsupported file type/i);
  });

  test("skips identical files and adds them anyway on request", async ({ page }) => {
    await gotoApp(page);
    const pngBuffer = toBuffer(buildPng({ width: 200, height: 150 }));
    const file = { name: "photo.png", mimeType: "image/png", buffer: pngBuffer };

    await page.getByTestId("file-input").setInputFiles([file]);
    await expect(page.getByTestId("queue-item")).toHaveCount(1);

    await page.getByTestId("file-input").setInputFiles([file]);
    await expect(page.getByTestId("queue-item")).toHaveCount(1);
    const duplicates = page.getByTestId("intake-duplicate");
    await expect(duplicates).toHaveCount(1);
    await expect(duplicates).toContainText("photo.png");
    await expect(duplicates).toContainText("has the same content as photo.png");

    await page.getByRole("button", { name: "Add anyway" }).click();
    await expect(page.getByTestId("queue-item")).toHaveCount(2);
    await expect(page.getByTestId("intake-duplicate")).toHaveCount(0);
  });

  test("queues same-name files with different content separately", async ({ page }) => {
    await gotoApp(page);
    await page.getByTestId("file-input").setInputFiles([
      {
        name: "IMG.jpg",
        mimeType: "image/jpeg",
        buffer: toBuffer(buildJpeg({ width: 400, height: 300 })),
      },
      {
        name: "IMG.jpg",
        mimeType: "image/jpeg",
        buffer: toBuffer(buildJpeg({ width: 640, height: 480 })),
      },
    ]);

    const items = page.getByTestId("queue-item");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("400 × 300");
    await expect(items.nth(1)).toContainText("640 × 480");
    await expect(page.getByTestId("intake-duplicate")).toHaveCount(0);
  });
});

