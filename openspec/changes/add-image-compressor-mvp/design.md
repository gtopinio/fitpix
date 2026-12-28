# Design

## Context
Empty repository apart from OpenSpec and `AGENTS.md`. See proposal.md for motivation and `specs/` for behavior. The main constraints are browser memory and encoder cost.

## Goals / Non-Goals
**Goals:** a testable pure-TypeScript core, a responsive UI during large batches, identical encoder output across browsers.
**Non-Goals:** server rendering of user data, multithreaded WASM (avoids COOP/COEP headers), a plugin system for formats.

## Decisions

### D1. Next.js static export
`output: 'export'` in `next.config.ts`. The page shell is static; the compressor is client-only. Alternatives: Angular or Vite, both viable; Next.js was chosen by the owner.

### D2. Layout
`src/{app,components,lib,workers,core}` with the import rules in `AGENTS.md`.

### D3. Data model (`src/core/types.ts`)
- `QueueItem`: `id`, `file`, `inputFormat`, `width?`, `height?`, `hasAlpha?`, `override?: Settings`, `selected`, `status`.
- `status` union: `ready | queued | processing | done | attention | failed`, each carrying its own data (`done`: blob, format, bytes, width, height, notes, keptOriginal).
- `Settings`: `targetBytes`, `format: 'auto' | 'jpeg' | 'webp' | 'png'`, `stripMetadata`, `background?`, `minQuality?`, `allowResize`.

Changing the settings of a finished item returns it to `ready` and drops its result.

### D4. Worker protocol
Requests: `thumbnail`, `compress` (job id, file, settings). Responses: `progress` (attempt n of max), `done`, `unreachable` (smallest bytes), `error` (typed code). Messages for a cancelled or superseded job id are ignored. Cancel terminates that worker and spawns a new one.

### D5. Decode
Header parsing in `core` reads format, dimensions, orientation, alpha hints, and animation markers (APNG `acTL`, WebP animation flag, AVIF `avis` brand) without decoding. Workers decode with `createImageBitmap` (EXIF orientation applied) and draw to OffscreenCanvas to get `ImageData`. Alpha is confirmed by scanning pixels. If dimensions are unknown before decode, the job runs alone.

### D6. Compression pipeline
1. If the input already fits and no format change was requested, keep the original bytes. With `stripMetadata`, remove metadata blocks without re-encoding, keeping orientation.
2. Resolve format. `auto`: JPEG to JPEG, WebP to WebP, AVIF to WebP, PNG to lossless optimization and then WebP if still too big.
3. PNG output: run oxipng on the original PNG bytes (`optimiseAlpha: false`) so pixels stay exact. Converting another format to PNG encodes losslessly and may be unreachable.
4. Lossy output: binary search integer quality in `[minQuality, 95]`, keeping the best result at or under budget. Stop when a result is at least 95% of budget or the range is empty (at most 7 encodes). Defaults: `minQuality` JPEG 60, WebP 65; user can lower it to 30.
5. Unreachable: report the smallest size reached. No over-target file is offered.
6. With `allowResize`: scale by `sqrt(budget / smallest) * 0.95`, preserve aspect ratio, search again, at most 3 rounds.

Alternative considered: Canvas `toBlob`. Rejected because output varies by browser and Safari cannot encode WebP.

### D7. Metadata and color
- Default keeps metadata only for JPEG to JPEG: copy the EXIF segment, set orientation to 1, update pixel dimensions, drop the embedded thumbnail. Its size is subtracted from the budget; if it alone exceeds the target, drop it and add a note.
- Every other re-encode drops metadata and adds a note.
- Pixels are converted to sRGB and the source ICC profile is not copied, since copying it onto converted pixels would distort color.

### D8. Scheduler
Policy is a pure function in `core`. Budget of pixels in flight: 100 MP desktop, 40 MP mobile. Workers: `min(4, max(1, cores - 1))` desktop, 1 mobile. An image above the budget runs alone. Reject above 100 MP desktop or 50 MP mobile. Replace a worker after any job over 24 MP or after 20 jobs, because WASM memory does not shrink. All values live in `config.ts` and are tuned by measurement.

### D9. Results and ZIP
Results stay as `Blob`s. ZIP uses client-zip (store only), with inputs yielded lazily. Where `showSaveFilePicker` exists, call it directly from the click and stream to disk. Elsewhere build a Blob, split into parts above 1 GB desktop or 500 MB mobile, each part saved by its own click.

### D10. Duplicates
Compare byte size first; only on a match compare SHA-256. Names alone never decide.

### D11. Naming
`{stem}_compressed.{ext}` computed over the whole queue in queue order, so single and ZIP downloads agree. Comparison is case-insensitive; suffixes are `-2`, `-3`. Strip path and reserved characters, cap the stem at 100 characters.

### D12. UI
Tailwind and shadcn/ui, system font stack, one accent color, light and dark from the system setting, TanStack Virtual for the list, cards below 640px.

### D13. Security headers (`vercel.json`)
CSP: `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`. Inline scripts are needed by the static export. `connect-src 'self'` blocks sending data elsewhere. All assets are self-hosted.

### D14. Testing
Vitest (node) for `core`; Vitest browser mode for codecs and workers; Playwright on Chromium, Firefox, WebKit, and a mobile viewport against the built `out/`; axe in E2E. Fixtures are generated by script, not committed as large binaries.

## Risks / Trade-offs
- Needs verification: jSquash WASM loads inside module workers in a Next.js 16 production build → task group 1 proves it. Fallback: copy `.wasm` to `public/` and pass the URL to each codec's initializer.
- Needs verification: iOS Safari canvas size limits allow 24 MP and larger → test on a device in task group 1. Fallback: read pixels in tiles from the `ImageBitmap`.
- Needs verification: Next.js 16 tooling with TypeScript 7 → stay on 6.0.x.
- Display P3 photos lose some gamut → note in the UI help.
- Encoding is single-threaded per image → parallel workers, early stop, cancel.
- Results of huge batches can exhaust memory → warn above 1 GB of results; disk-backed storage is a later change.

## Migration Plan
Connect the repository to Vercel. Each push builds a preview. Roll back by promoting the previous deployment.

## Open Questions
None that change the specs or tasks.
