# Performance

Measured with `node scripts/perf-run.mjs desktop` and `node scripts/perf-run.mjs mobile`
against the built static export (`out/`).

## Environment

- Windows desktop, 16 logical cores, Node 24.24.0
- Playwright 1.66.1 Chromium (headless) against `scripts/serve-out.mjs`
- `mobile` uses Playwright's Pixel 7 emulation (same desktop hardware, mobile device
  profile: 1 worker, 40 MP pixel budget, 50 MP limit). **No physical phone has been
  measured yet.**

## Workloads

1. **200 images**: 200 unique 640 × 480 JPEGs (8.8 MB total), target 100 KB each, Auto format.
   Timings start when `Compress images` is clicked and end when the UI shows
   `200 of 200 finished`. ZIP time is measured from clicking `Download ZIP` to the
   download event (Blob fallback path).
2. **50 MP image**: one 8000 × 6250 JPEG (50,000,000 pixels), target 5 MB, Auto format.
   Timings start when `Compress images` is clicked and end when the row leaves
   Queued/Compressing. Generation time is reported separately.

Peak memory is the sampled combined working set of the Playwright Chromium processes
(400 ms sampling). Peak JS heap is `performance.memory.usedJSHeapSize` sampled during the
batch.

## Results

| Profile | Workload | Total time | ZIP time | Peak working set | Peak JS heap | Outcome |
|---|---|---|---|---|---|---|
| Desktop (4 workers) | 200 images | 30.9 s | 183 ms (17.8 MB ZIP) | 621 MB | 51 MB | 200 of 200 finished; 32% saved |
| Mobile emulation (1 worker) | 200 images | 97.5 s | 178 ms (17.8 MB ZIP) | 435 MB | 54 MB | 200 of 200 finished; 32% saved |
| Desktop (4 workers) | 50 MP image | 6.6 s | 55 ms | 2,198 MB (includes fixture generation) | — | Done: 4.89 MB JPEG, 8000 × 6250 |
| Mobile emulation (1 worker) | 50 MP image | 6.6 s | 57 ms | 2,164 MB (includes fixture generation) | — | Done: 4.89 MB JPEG, 8000 × 6250 |

The 200-image summary reported `Saved 8.49 MB (32%)`; intake plus compression plus a
17.8 MB ZIP completed with no console errors.

## Observations

- The batch is dominated by encoding, not scheduling or ZIP creation: ZIP time stayed
  under 200 ms even for 200 results.
- The 50 MP run is allowed on both profiles (desktop limit 100 MP, mobile limit 50 MP)
  and runs alone because it exceeds the mobile 40 MP pixel budget. Its peak working set
  is dominated by the decoded 50 MP RGBA bitmap (~200 MB), the 50 MP canvas used to
  generate the fixture, and the encoder's WASM memory.
- Worker recycling (after jobs > 24 MP or 20 jobs) kept the 200-image batch's peak JS
  heap around 51–54 MB.

## Configuration tuning

The values in `src/core/config.ts` were kept as designed after this run:

- Worker count and pixel budget behaved as intended: desktop used 4 workers at
  100 MP, mobile used 1 worker and ran the 50 MP image alone.
- Recycle thresholds (24 MP / 20 jobs) kept memory bounded without excessive worker
  churn.
- ZIP part limits (1 GB desktop / 500 MB mobile) are far above the measured 17.8 MB
  archive for 200 typical web images.

## Real-phone check (pending)

To measure on a physical phone before release:

1. Run `npm run build`.
2. Serve `out/` on the LAN: `$env:HOST="0.0.0.0"; node scripts/serve-out.mjs`.
3. Open the printed network URL on the phone (same Wi-Fi) and run the same workflows
   (200 small JPEGs, then one 50 MP JPEG), recording wall-clock time and memory from the
   phone's browser task manager / developer tools.
