"use client";

import { useState, type ChangeEvent } from "react";
import { runJpegSpike, type SpikeResult } from "@/lib/spike-client";

const SYNTHETIC_TARGET_BYTES = 400_000;
const PHOTO_TARGET_BYTES = 5_000_000;
const FIXTURE_WIDTH = 1600;
const FIXTURE_HEIGHT = 1200;

const SAMPLES = [
  { label: "12 MP", pixels: "4000 x 3000", url: "/spike-fixtures/mp12.jpg" },
  { label: "24 MP", pixels: "6000 x 4000", url: "/spike-fixtures/mp24.jpg" },
  { label: "48 MP", pixels: "8000 x 6000", url: "/spike-fixtures/mp48.jpg" },
];

// Output is deterministic so the spike result is stable between runs.
function makeFixtureJpeg(): Promise<ArrayBuffer> {
  const canvas = document.createElement("canvas");
  canvas.width = FIXTURE_WIDTH;
  canvas.height = FIXTURE_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    return Promise.reject(new Error("2D canvas is not available."));
  }
  const image = context.createImageData(FIXTURE_WIDTH, FIXTURE_HEIGHT);
  let seed = 123456789;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let y = 0; y < FIXTURE_HEIGHT; y += 1) {
    for (let x = 0; x < FIXTURE_WIDTH; x += 1) {
      const i = (y * FIXTURE_WIDTH + x) * 4;
      const noise = Math.floor(rand() * 70);
      image.data[i] = Math.min(255, Math.floor((x / FIXTURE_WIDTH) * 180) + noise);
      image.data[i + 1] = Math.min(255, Math.floor((y / FIXTURE_HEIGHT) * 180) + noise);
      image.data[i + 2] = Math.min(
        255,
        Math.floor((Math.sin((x + y) / 50) + 1) * 90) + noise,
      );
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not generate the fixture JPEG."));
          return;
        }
        blob.arrayBuffer().then(resolve, reject);
      },
      "image/jpeg",
      0.95,
    );
  });
}

export function SpikeRunner() {
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<SpikeResult | null>(null);

  const runBytes = async (jpeg: ArrayBuffer, targetBytes: number): Promise<void> => {
    setStatus("running");
    setMessage("Compressing in a module worker...");
    setResult(null);
    try {
      const output = await runJpegSpike(jpeg, targetBytes, (progress) => {
        setMessage(
          `Attempt ${progress.attempt} of ${progress.maxAttempts}: quality ${progress.quality} gave ${progress.bytes} bytes`,
        );
      });
      setResult(output);
      setStatus("done");
      setMessage(
        `Kept quality ${output.quality} at ${output.outputBytes} bytes (target ${targetBytes} bytes).`,
      );
    } catch (error: unknown) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "The spike failed.");
    }
  };

  const runSynthetic = async (): Promise<void> => {
    setStatus("running");
    setMessage("Generating fixture JPEG...");
    setResult(null);
    try {
      const fixture = await makeFixtureJpeg();
      await runBytes(fixture, SYNTHETIC_TARGET_BYTES);
    } catch (error: unknown) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "The spike failed.");
    }
  };

  const runSample = async (url: string): Promise<void> => {
    setStatus("running");
    setMessage("Loading sample photo...");
    setResult(null);
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(
          `Sample ${url} was not found (HTTP ${response.status}). Run npm run fixtures:spike and rebuild.`,
        );
      }
      const buffer = await response.arrayBuffer();
      await runBytes(buffer, PHOTO_TARGET_BYTES);
    } catch (error: unknown) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "The spike failed.");
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    file.arrayBuffer().then(
      (buffer) => runBytes(buffer, PHOTO_TARGET_BYTES),
      (error: unknown) => {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "Could not read the file.");
      },
    );
  };

  const busy = status === "running";

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">jSquash JPEG worker spike</h1>
      <p>
        Decodes a JPEG with createImageBitmap and OffscreenCanvas in a module worker, then
        compresses it with jSquash to the target size. Where the worker has no OffscreenCanvas it
        falls back to the jSquash decoder and reports that.
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            void runSynthetic();
          }}
          disabled={busy}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Run JPEG spike
        </button>
        {SAMPLES.map((sample) => (
          <button
            key={sample.url}
            type="button"
            onClick={() => {
              void runSample(sample.url);
            }}
            disabled={busy}
            className="rounded-md border border-zinc-400 px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            Run {sample.label} sample
          </button>
        ))}
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Samples: 12 MP (4000 x 3000), 24 MP (6000 x 4000), 48 MP (8000 x 6000). The self-test
        targets {SYNTHETIC_TARGET_BYTES} bytes; the samples and chosen photos target{" "}
        {PHOTO_TARGET_BYTES} bytes.
      </p>

      <label className="flex flex-col gap-1 text-sm">
        <span>Choose a JPEG photo from this device</span>
        <input type="file" accept="image/jpeg,.jpg,.jpeg" onChange={onFileChange} disabled={busy} />
      </label>

      <p role="status" aria-live="polite" data-testid="spike-status">
        {message}
      </p>
      {result ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="spike-result">
          <dt>Decode path</dt>
          <dd data-testid="spike-decode-path">{result.decodePath}</dd>
          <dt>Dimensions</dt>
          <dd data-testid="spike-dimensions">
            {result.width} x {result.height}
          </dd>
          <dt>Input</dt>
          <dd data-testid="spike-input-bytes">{result.inputBytes}</dd>
          <dt>Output</dt>
          <dd data-testid="spike-output-bytes">{result.outputBytes}</dd>
          <dt>Quality</dt>
          <dd data-testid="spike-quality">{result.quality}</dd>
          <dt>Attempts</dt>
          <dd data-testid="spike-attempts">{result.attempts}</dd>
          <dt>Elapsed</dt>
          <dd data-testid="spike-elapsed-ms">{result.elapsedMs} ms</dd>
        </dl>
      ) : null}
    </section>
  );
}
