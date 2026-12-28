# Proposal

## Why
People often need several images under a size limit for uploads and email. Doing this one at a time is slow, and server-based tools require handing over private photos.

## What Changes
- A static web app that accepts multiple images and compresses each to a target size on the user's device.
- A global target and format, with per-image overrides.
- Queued processing with progress, cancel, and retry.
- Before and after preview, savings summary, single and ZIP downloads.
- Expected outcome: every finished result is at or under its target, or the user is told why it cannot be.

**Out of scope:** HEIC/HEIF, TIFF, GIF, BMP, SVG; animated images; AVIF output; lossy PNG palette quantization; manual resize and crop; resume after refresh; offline PWA; accounts, backend, analytics.

## Capabilities

### New Capabilities
- `image-intake`: adding, inspecting, validating, de-duplicating, and removing images.
- `image-compression`: meeting a target size, format choice, transparency, metadata, unreachable targets.
- `batch-processing`: queueing, progress, cancel, retry, resource limits.
- `result-download`: naming, single download, ZIP, summary.
- `app-experience`: settings, selection, preview, privacy, accessibility, responsive layout.

### Modified Capabilities
None.

## Impact
- New repository; no existing code or APIs.
- Dependencies: Next.js, React, Tailwind, shadcn/ui, TanStack Virtual, jSquash (jpeg, webp, oxipng), client-zip, and test tooling.
- Hosting: Vercel. The Hobby plan is for non-commercial use only.
- Assumption: current Chrome, Edge, Firefox, and Safari, desktop and mobile.
