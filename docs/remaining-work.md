# Remaining verification and follow-ups

All OpenSpec tasks for `add-image-compressor-mvp` are ticked and the change is archived.
The items below were deferred, could not be executed in the build environment, or are
deliberate follow-ups to revisit after deployment or on real devices.

## After Vercel deployment

1. **Preview CSP and local-only check (task 6.1)**
   - Open the deployed URL, add a JPEG, compress, open Compare, download one result,
     and download the ZIP.
   - DevTools Console: no `Content-Security-Policy` violations.
   - DevTools Network: every request is same-origin (the app's own assets only);
     no image bytes, names, or metadata leave the origin.
   - The same checks run locally against `out/` with the `vercel.json` headers in
     `e2e/security.spec.ts`; the preview confirms Vercel applies them as written.
2. **jSquash WASM in production (task 1.4)**
   - Confirm compression works on the deployed build and that the WASM files are served
     from `/_next/static/media/` (MozJPEG, WebP, single-threaded OxiPNG).
3. **Real save dialog (task 5.2)**
   - In Chrome/Edge, click **Download ZIP** and check both saving and cancelling the
     native file picker (`showSaveFilePicker`). E2E tests cover the streaming path and
     cancel path with stubbed handles plus the Blob fallback, but not the real OS dialog.
4. **Real Firefox WebP download**
   - Download a compressed `.webp` result in desktop Firefox. The download URL uses a
     neutral Blob MIME type because Playwright's Firefox did not start a save for
     `image/webp`; confirm real Firefox saves `*_compressed.webp` correctly.

## Device checks

5. **iPhone 12 / 24 / 48 MP photos (task 1.5, skipped)**
   - On iOS Safari 16.4+ (which provides `OffscreenCanvas`), add 12 MP, 24 MP, and
     48 MP JPEG photos (HEIC is intentionally unsupported) and compress each.
   - Expect 24 MP and 48 MP to run alone on mobile (40 MP pixel budget; 50 MP limit).
   - If canvas limits cause failures at 24 MP or 48 MP, implement the D5 tiling
     fallback (read pixels in tiles from the `ImageBitmap`) and add worker tests.
6. **Physical-phone performance (task 6.2)**
   - Follow "Real-phone check" in `docs/performance.md`; record wall-clock time and
     memory for 200 images and one 50 MP image.
   - Current recorded numbers are desktop Chromium plus Pixel 7 emulation on the same
     desktop hardware; no physical phone has been measured.
   - Re-check `src/core/config.ts` if phone timings show pressure (mobile pixel budget
     40 MP, 1 worker, recycle after 24 MP / 20 jobs, ZIP part limit 500 MB).

## Known limitations and decisions to revisit

- **Playwright WebKit vs real Safari:** Playwright's WebKit on Windows has no
  `OffscreenCanvas`. JPEG/WebP compression falls back to jSquash WASM decoders with
  JS resampling/flattening; thumbnail generation and PNG/AVIF decode still require
  `OffscreenCanvas` there, so in that test browser thumbnails show "Preview
  unavailable" and PNG/AVIF lossy conversion fails with a typed decode error.
  Current Safari 16.4+ provides `OffscreenCanvas`, so this does not affect supported
  browsers, but a PNG decoder fallback would make Playwright WebKit fully green for
  PNG conversion too.
- **AVIF metadata:** AVIF→WebP conversions drop metadata (fresh encoder output) but do
  not add a "Metadata was removed" note because AVIF metadata presence is not
  inspected.
- **Failed rows and settings changes:** changing global settings resets Done and
  Needs-attention rows for non-overridden items, but leaves Failed rows failed (there
  is no result to invalidate). Failed rows offer Retry and Remove.
- **Device classification:** desktop vs mobile (pixel limits/worker budget) uses a
  user-agent heuristic in `src/lib/device.ts`. Revisit if tablets or desktop-mode
  browsers need different budgets.
- **Naming:** collision suffixes are appended after `_compressed`
  (`A_compressed-2.jpg`; kept originals use `A-2.jpg`), compared case-insensitively.
- **ZIP parts UI:** splitting is covered by unit tests for the part planner and browser
  tests for stored ZIP creation, and the UI lists parts with `Download ..._part-N.zip`
  buttons. A full >500 MB E2E run was not generated because it is impractical in CI.
- **Very large batches:** results are kept in memory as Blobs. `RESULT_WARNING_BYTES`
  exists in config, but the warn-above-1 GB UI notice from the design risks list is not
  implemented; disk-backed storage is a later change.
- **Performance scope:** 50 MP peak working set includes the browser-side fixture
  generation canvas (~2.2 GB total process working set). That figure is not a
  steady-state measurement of compression alone.
- **Vercel plan:** the Hobby plan is for non-commercial use only; move to a paid plan
  before commercial use.
- **Test browser setup:** fresh checkouts need `npx playwright install chromium
  firefox webkit` before `npm run test:browser` / `npm run test:e2e`.
