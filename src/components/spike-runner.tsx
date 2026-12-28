"use client";

import { useState } from "react";
import { runJpegSpike, type SpikeResult } from "@/lib/spike-client";

const TARGET_BYTES = 400_000;
const FIXTURE_WIDTH = 1600;
const FIXTURE_HEIGHT = 1200;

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

  const run = async (): Promise<void> => {
    setStatus("running");
    setMessage("Generating fixture JPEG...");
    setResult(null);
    try {
      const fixture = await makeFixtureJpeg();
      const output = await runJpegSpike(fixture, TARGET_BYTES, (progress) => {
        setMessage(
          `Attempt ${progress.attempt} of ${progress.maxAttempts}: quality ${progress.quality} gave ${progress.bytes} bytes`,
        );
      });
      setResult(output);
      setStatus("done");
      setMessage(
        `Kept quality ${output.quality} at ${output.outputBytes} bytes (target ${TARGET_BYTES} bytes).`,
      );
    } catch (error: unknown) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "The spike failed.");
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">jSquash JPEG worker spike</h1>
      <p>
        Generates a JPEG, then decodes and compresses it to a target of {TARGET_BYTES} bytes in a
        module worker.
      </p>
      <button
        type="button"
        onClick={() => {
          void run();
        }}
        disabled={status === "running"}
        className="w-fit rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
      >
        Run JPEG spike
      </button>
      <p role="status" aria-live="polite" data-testid="spike-status">
        {message}
      </p>
      {result ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="spike-result">
          <dt>Input</dt>
          <dd data-testid="spike-input-bytes">{result.inputBytes}</dd>
          <dt>Output</dt>
          <dd data-testid="spike-output-bytes">{result.outputBytes}</dd>
          <dt>Quality</dt>
          <dd data-testid="spike-quality">{result.quality}</dd>
          <dt>Attempts</dt>
          <dd data-testid="spike-attempts">{result.attempts}</dd>
        </dl>
      ) : null}
    </section>
  );
}
