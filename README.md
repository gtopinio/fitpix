# FitPix

FitPix is a browser-based batch image compressor. Add images, set a target file size,
and download the results. Everything runs on the user's device: there is no backend,
database, account, or analytics, and image bytes, names, and metadata never leave the
browser.

## Requirements

- Node.js 24.x (`engines` enforces this) and npm
- First-time test setup: `npx playwright install chromium firefox webkit`

## Setup

```bash
npm install
npm run dev
```

Open the URL printed by Next.js (usually http://localhost:3000).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Build the static export into `out/` |
| `npm run lint` | ESLint, including the module-boundary import rules |
| `npm run typecheck` | Generate Next route types and run `tsc --noEmit` |
| `npm test` | Vitest unit tests for `src/core` and `src/lib` (Node) |
| `npm run test:browser` | Vitest browser-mode tests (Chromium) for the workers and ZIP streaming |
| `npm run test:e2e` | Build, serve `out/`, and run Playwright tests on Chromium, Firefox, WebKit, and a mobile viewport |
| `node scripts/perf-run.mjs desktop` | Optional performance run (see `docs/performance.md`) |

`npm run test:e2e` builds the static export and serves it with the same security
headers as `vercel.json`.

## Supported input and output

- **Input:** JPEG, PNG, still WebP, and still AVIF, identified by file content rather
  than by extension. AVIF needs a browser that can decode it; otherwise the row is
  marked Failed with the reason.
- **Output formats:** Auto, JPEG, WebP, PNG. Auto keeps JPEG and WebP, converts AVIF to
  WebP, and optimizes PNG losslessly with OxiPNG before falling back to WebP when a
  target still cannot be reached.
- **Rejected at intake with a reason:** unsupported file types (HEIC/HEIF, TIFF, GIF,
  BMP, SVG, documents), animated images (APNG, animated WebP, animated AVIF), and
  images above the device pixel limit (100 MP on desktop, 50 MP on mobile).
- **Target size:** 1 KB = 1,000 bytes and 1 MB = 1,000,000 bytes. A result marked Done
  is never larger than its target; otherwise the row is marked Needs attention and
  shows the smallest size reached together with options to convert to WebP, lower the
  quality floor to 30, or allow resizing.
- Resizing only happens when the user enables it. Transparency is preserved, and a
  transparent image is only flattened onto a background color the user chooses.

## Limitations

- **Color:** pixels are converted to sRGB and the source ICC profile is not copied
  (copying it onto converted pixels would distort color). Photos in wide-gamut
  Display P3 lose some gamut; the JPEG encoder writes sRGB output.
- **Metadata:** by default metadata is kept only for JPEG-to-JPEG output, where the
  EXIF segment is copied with orientation reset to 1, pixel dimensions updated, and the
  embedded thumbnail removed. That also keeps other EXIF fields such as GPS location
  unless **Remove metadata** is enabled. Every other re-encode (format conversion,
  WebP/PNG output) drops metadata and adds a note to the row. Source ICC profiles are
  never copied.
- **Not supported:** HEIC/HEIF, TIFF, GIF, BMP, SVG, animated images, AVIF output,
  lossy PNG palette quantization, manual crop, resume after refresh, offline PWA.
- **Browser support:** current Chrome, Edge, Firefox, and Safari (desktop and mobile).
  Where a worker lacks `OffscreenCanvas`, JPEG and WebP compression fall back to the
  jSquash WASM decoders; real Safari 16.4+ provides `OffscreenCanvas`.
- **Memory:** compression runs single-threaded per image inside up to 4 workers on
  desktop (1 on mobile) under a pixel budget. Results stay in memory as Blobs, so very
  large batches use significant memory; see `docs/performance.md`.
- **Accessibility:** the interface is keyboard operable, respects reduced-motion
  settings, announces progress politely, and is checked with axe in E2E tests.
- **Deployment note:** the project deploys as a static export on Vercel. The Vercel
  Hobby plan is for non-commercial use only.

## Security headers

`vercel.json` sets the Content-Security-Policy from the design: self-hosted scripts,
styles, images (`blob:`/`data:` allowed for previews), workers (`'self' blob:`),
`connect-src 'self'`, `wasm-unsafe-eval` for the WASM codecs, and no framing. All
assets are self-hosted.

## Project layout

- `src/core/` — pure TypeScript: formats and headers, quality search, metadata,
  naming, duplicate detection, scheduler policy, config
- `src/workers/` — typed worker protocol, thumbnails, compression pipeline
- `src/lib/` — worker pool, queue store, intake, downloads, ZIP, formatting
- `src/components/` — React UI (shadcn/ui primitives in `src/components/ui`)
- `src/app/` — routes, layout, global styles
- `openspec/` — specifications, design, and task list

See `docs/performance.md` for the performance methodology and measurements.
See `docs/deployment.md` for Vercel deployment steps and `docs/remaining-work.md` for
post-deploy and real-device follow-ups.
