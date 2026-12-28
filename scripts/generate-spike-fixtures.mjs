// Generates large JPEG fixtures for the task 1.5 iPhone spike. Output goes to
// public/spike-fixtures/ (gitignored) and is copied into out/ by `next build`.
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const OUT_DIR = "public/spike-fixtures";
const SIZES = [
  { name: "mp12.jpg", width: 4000, height: 3000 },
  { name: "mp24.jpg", width: 6000, height: 4000 },
  { name: "mp48.jpg", width: 8000, height: 6000 },
];

await mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("about:blank");

for (const size of SIZES) {
  const base64 = await page.evaluate(
    async ({ width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("2D canvas is not available.");
      const image = context.createImageData(width, height);
      let seed = 987654321;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4;
          const noise = Math.floor(rand() * 80);
          image.data[i] = Math.min(255, Math.floor((x / width) * 200) + noise);
          image.data[i + 1] = Math.min(255, Math.floor((y / height) * 200) + noise);
          image.data[i + 2] = Math.min(
            255,
            Math.floor((Math.sin(x / 37) * Math.cos(y / 53) + 1) * 100) + noise,
          );
          image.data[i + 3] = 255;
        }
      }
      context.putImageData(image, 0, 0);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error("toBlob failed"))),
          "image/jpeg",
          0.92,
        );
      });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    },
    { width: size.width, height: size.height },
  );
  const buffer = Buffer.from(base64, "base64");
  await writeFile(`${OUT_DIR}/${size.name}`, buffer);
  console.log(`${OUT_DIR}/${size.name}: ${size.width}x${size.height}, ${buffer.length} bytes`);
}

await browser.close();
