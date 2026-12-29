// Performance run for task 6.2: 200 images plus one 50 MP image.
// Usage: node scripts/perf-run.mjs [desktop|mobile|all]
// Requires a built out/ directory (npm run build).
import { spawn } from "node:child_process";
import { chromium, devices } from "@playwright/test";

const PORT = 4180;
const BASE = `http://127.0.0.1:${PORT}`;
const profileArg = process.argv[2] ?? "all";

function startServer() {
  const server = spawn(process.execPath, ["scripts/serve-out.mjs"], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server did not start in time.")), 10000);
    server.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Serving out/")) {
        clearTimeout(timer);
        resolve(server);
      }
    });
    server.on("error", reject);
  });
}

function startMemorySampler() {
  const script =
    "while ($true) { $sum = (Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*ms-playwright*' } | Measure-Object WorkingSetSize -Sum).Sum; if ($sum) { Write-Output $sum }; Start-Sleep -Milliseconds 400 }";
  const child = spawn("powershell", ["-NoProfile", "-Command", script], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  let peakBytes = 0;
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += String(chunk);
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const value = Number(line.trim());
      if (Number.isFinite(value) && value > peakBytes) {
        peakBytes = value;
      }
    }
  });
  return {
    stop() {
      child.kill();
      return peakBytes;
    },
  };
}

async function waitForProgress(page, total, timeoutMs) {
  const started = Date.now();
  let peakJsHeap = 0;
  while (Date.now() - started < timeoutMs) {
    const state = await page.evaluate(() => {
      const progress = document.querySelector('[data-testid="overall-progress"]')?.textContent ?? "";
      const memory = performance.memory;
      return {
        progress,
        heap: memory ? memory.usedJSHeapSize : 0,
      };
    });
    if (state.heap > peakJsHeap) peakJsHeap = state.heap;
    if (state.progress.includes(`${total} of ${total} finished`)) {
      return { elapsedMs: Date.now() - started, peakJsHeap };
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`Timed out waiting for ${total} of ${total} finished.`);
}

async function dropGenerated(page, spec) {
  await page.evaluate(async (runSpec) => {
    const canvas = document.createElement("canvas");
    canvas.width = runSpec.width;
    canvas.height = runSpec.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas is not available.");
    const image = context.createImageData(runSpec.width, runSpec.height);
    let seed = runSpec.seed;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let y = 0; y < runSpec.height; y += 1) {
      for (let x = 0; x < runSpec.width; x += 1) {
        const i = (y * runSpec.width + x) * 4;
        const noise = Math.floor(rand() * runSpec.noise);
        image.data[i] = Math.min(
          255,
          Math.floor(128 + 80 * Math.sin((x + runSpec.seed) / 90)) + noise,
        );
        image.data[i + 1] = Math.min(255, Math.floor(128 + 70 * Math.cos(y / 70)) + noise);
        image.data[i + 2] = Math.min(
          255,
          Math.floor(128 + 70 * Math.sin((x - y) / 110)) + noise,
        );
        image.data[i + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    const transfer = new DataTransfer();
    if (runSpec.count > 1) {
      for (let index = 0; index < runSpec.count; index += 1) {
        // Make each image content unique by drawing a unique marker.
        context.fillStyle = `hsl(${(index * 37) % 360} 80% 50%)`;
        context.fillRect(index % 80, Math.floor(index / 80) * 40, 30, 24);
        const uniqueBlob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (result) =>
              result ? resolve(result) : reject(new Error("Could not encode test JPEG.")),
            "image/jpeg",
            0.92,
          );
        });
        transfer.items.add(
          new File([uniqueBlob], `batch-${String(index + 1).padStart(3, "0")}.jpg`, {
            type: "image/jpeg",
          }),
        );
      }
    } else {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (result) =>
            result ? resolve(result) : reject(new Error("Could not encode test JPEG.")),
          "image/jpeg",
          runSpec.quality ?? 0.9,
        );
      });
      transfer.items.add(new File([blob], runSpec.name, { type: "image/jpeg" }));
    }
    const zone = document.querySelector('[data-testid="drop-zone"]');
    if (!zone) throw new Error("Drop zone was not found.");
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    zone.dispatchEvent(event);
  }, spec);
}

async function runProfile(profile) {
  const browser = await chromium.launch();
  const context = await browser.newContext(
    profile === "mobile" ? devices["Pixel 7"] : { viewport: { width: 1280, height: 800 } },
  );
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await page.goto(BASE);
  await page.waitForSelector("html[data-ready='true']");
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  });
  const cores = await page.evaluate(() => navigator.hardwareConcurrency);

  // Set target to 100 KB.
  await page.getByRole("combobox", { name: "Target size unit" }).click();
  await page.getByRole("option", { name: "KB" }).click();
  await page.getByLabel("Target size", { exact: true }).fill("100");

  const sampler = startMemorySampler();
  await dropGenerated(page, {
    count: 200,
    width: 640,
    height: 480,
    noise: 40,
    seed: 1234,
  });
  await page.waitForFunction(
    () => (document.querySelector('#queue-heading')?.textContent ?? "").includes("200"),
    undefined,
    { timeout: 60000 },
  );

  const batchStart = Date.now();
  await page.getByRole("button", { name: "Compress images" }).click();
  const batch = await waitForProgress(page, 200, 420000);
  const batchTotalMs = Date.now() - batchStart;

  const zipStart = Date.now();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 120000 }),
    page.getByRole("button", { name: "Download ZIP" }).click(),
  ]);
  const zipMs = Date.now() - zipStart;
  const zipPath = await download.path();
  const zipBytes = zipPath ? (await import("node:fs")).statSync(zipPath).size : 0;
  const batchPeakMemory = sampler.stop();
  const batchSummary = await page.evaluate(() => {
    const progress = document.querySelector('[data-testid="overall-progress"]')?.textContent ?? "";
    const summary = document.querySelector('[data-testid="summary-savings"]')?.textContent ?? "";
    return { progress, summary };
  });

  // Fresh page for the 50 MP image.
  await page.goto(BASE);
  await page.waitForSelector("html[data-ready='true']");
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  });
  await page.getByRole("combobox", { name: "Target size unit" }).click();
  await page.getByRole("option", { name: "MB" }).click();
  await page.getByLabel("Target size", { exact: true }).fill("5");
  const sampler2 = startMemorySampler();
  const genStart = Date.now();
  await dropGenerated(page, {
    count: 1,
    name: "fifty-mp.jpg",
    width: 8000,
    height: 6250,
    noise: 25,
    seed: 99,
    quality: 0.88,
  });
  const genMs = Date.now() - genStart;
  await page.waitForFunction(
    () => (document.querySelector('#queue-heading')?.textContent ?? "").includes("1"),
    undefined,
    { timeout: 120000 },
  );
  const bigStart = Date.now();
  await page.getByRole("button", { name: "Compress images" }).click();
  let bigStatus = "";
  const bigDeadline = Date.now() + 300000;
  while (Date.now() < bigDeadline) {
    bigStatus = (await page.getByTestId("row-status").textContent()) ?? "";
    if (/Done|Needs attention|Failed|Kept original/.test(bigStatus) && !/Compressing|Queued/.test(bigStatus)) {
      break;
    }
    await page.waitForTimeout(250);
  }
  const bigMs = Date.now() - bigStart;
  const bigZipStart = Date.now();
  let bigZipMs = 0;
  if (bigStatus.includes("Done") || bigStatus.includes("Kept original")) {
    const [bigDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 120000 }),
      page.getByRole("button", { name: "Download ZIP" }).click(),
    ]);
    bigZipMs = Date.now() - bigZipStart;
    await bigDownload.path();
  }
  const bigPeakMemory = sampler2.stop();

  await browser.close();
  return {
    profile,
    cores,
    batch: {
      images: 200,
      totalMs: batchTotalMs,
      zipMs,
      peakWorkingSetMb: Math.round(batchPeakMemory / 1048576),
      peakJsHeapMb: Math.round(batch.peakJsHeap / 1048576),
      progress: batchSummary.progress,
      summary: batchSummary.summary,
      zipBytes,
    },
    fiftyMp: {
      generateMs: genMs,
      totalMs: bigMs,
      zipMs: bigZipMs,
      status: bigStatus,
      peakWorkingSetMb: Math.round(bigPeakMemory / 1048576),
    },
    consoleErrors,
  };
}

const server = await startServer();
try {
  const profiles = profileArg === "all" ? ["desktop", "mobile"] : [profileArg];
  const results = [];
  for (const profile of profiles) {
    results.push(await runProfile(profile));
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  server.kill();
}

