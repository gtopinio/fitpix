# AGENTS.md

## Project
Browser-based batch image compressor. Users add images, set a target file size, and download the results. Everything runs on the user's device. There is no backend, database, account, or analytics.

## Stack
- Next.js 16 (App Router, static export), React 19, TypeScript 6 (strict)
- Tailwind CSS 4, shadcn/ui, TanStack Virtual
- Web Workers, OffscreenCanvas, @jsquash/jpeg, @jsquash/webp, @jsquash/oxipng, client-zip
- Vitest (node and browser mode), Playwright, axe
- Node 24, npm. Deployed to Vercel.

Next.js may differ from what you learned in training. Read the matching guide in `node_modules/next/dist/docs/` before using a Next.js API.

## Commands
`npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:browser`, `npm run test:e2e`, `npm run build` (output in `out/`).

## Modules and allowed imports
| Path | Responsibility | May import |
|---|---|---|
| `src/core/` | Pure TypeScript: formats, parsing, quality search, metadata, naming, scheduler policy, config, types | `core` only |
| `src/workers/` | Decode, encode, thumbnails, typed message protocol | `core`, encoders |
| `src/lib/` | Worker pool, queue store, downloads | `core`, worker protocol types |
| `src/components/` | React UI (`components/ui` holds shadcn files) | `core` types, `lib` |
| `src/app/` | Routes, layout, global styles | `components`, `lib` |

`core` MUST NOT import React, Next.js, or browser UI APIs. Components MUST NOT call encoders or create workers. Enforce with ESLint `no-restricted-imports`.

## TypeScript
- `strict` and `noUncheckedIndexedAccess` on. No `any`, no non-null `!`, no `@ts-ignore`.
- Explicit return types on exports. Discriminated unions for item status and worker messages.
- Sizes are integers in bytes. Variable names carry units (`targetBytes`, `maxPixels`).
- Tunable values live in `src/core/config.ts`, never inline.

## Components
- Function components, one per file, kebab-case file names, PascalCase exports.
- Add `'use client'` only where needed.
- Queue state lives in one store read through `useSyncExternalStore`. Local UI state uses `useState`. No state library.
- Do not use API routes, server actions, middleware, or `next/image` for user files.

## Image rules (non-negotiable)
1. Image bytes, names, and metadata never leave the device.
2. A result marked Done is never larger than its target.
3. Transparency is never flattened without a user-chosen background color.
4. Animated images are rejected, never flattened.
5. Dimensions change only when the user opts in to resizing.
6. Lossy output is never described as lossless.
7. 1 KB = 1,000 bytes and 1 MB = 1,000,000 bytes.

## Errors
- Expected failures (unsupported, animated, unreachable target, decode failure) are typed results, not thrown strings.
- One failed image never stops the batch.
- User messages say what happened and what to do next. No silent `catch`.

## Accessibility
WCAG 2.2 AA. Full keyboard operation, visible focus, labelled controls, status shown with text and icon, progress announced through a polite live region, respect `prefers-reduced-motion`.

## Performance and memory
- No decode or encode on the main thread.
- Keep `File` references, not decoded pixels. Close every `ImageBitmap` and revoke every object URL.
- All heavy work goes through the scheduler's pixel budget.

## Testing
- Every change ships with tests in the same task. Fix a bug with a failing test first.
- Unit: `*.test.ts` beside the source. Real codecs: `*.browser.test.ts`. E2E: `e2e/`.
- Do not weaken or skip a test to make it pass.

## Dependencies
Ask before adding any dependency not listed above. State its size, license, and why native APIs are not enough. Pin exact versions and commit the lockfile.

## Git
Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`). One logical change per commit. Do not commit or push unless asked.

## Agent workflow
1. Read this file and the active change's proposal, design, specs, and tasks.
2. Do one task at a time, in order.
3. Tick a task only after its stated verification passes.
4. If a spec is ambiguous, contradicts the code, or a "Needs verification" item fails, stop and ask. Do not invent behavior.
5. Report anything you could not verify.
