# Tasks

## 1. Scaffold and feasibility
- [x] 1.1 Run `create-next-app@16` (TypeScript, Tailwind, ESLint, App Router, `src/`, npm) in a temporary folder and merge into the repo without overwriting `AGENTS.md` or `openspec/`; verify `git diff` shows both unchanged and `npm run dev` starts
- [x] 1.2 Set strict TypeScript 6.0.x, `output: 'export'`, Node 24 in `engines`, and the scripts listed in `AGENTS.md`; verify `npm run typecheck` and `npm run build` produce `out/`
- [x] 1.3 Configure Vitest (node and browser mode), Playwright, and the import restrictions; verify a sample test per runner passes and a `core` import of React fails lint
- [x] 1.4 Spike: compress one JPEG to a target in a module worker with jSquash; verify it works in the built `out/` and on a Vercel preview
- [x] 1.5 On an iPhone, run the spike with 12, 24, and 48 MP photos; record results in `design.md` and apply the D5 tiling fallback if needed, verified by a successful rerun

## 2. Core (pure TypeScript)
- [x] 2.1 Add `types.ts`, `config.ts`, and byte unit helpers; verify unit tests for KB and MB parsing and invalid targets
- [x] 2.2 Add format detection and header parsing (dimensions, orientation, animation); verify tests with fixtures for each format, mislabelled and corrupt files
- [x] 2.3 Add quality search with an injected encoder; verify tests for in-band stop, never over budget, unreachable, and at most 7 attempts
- [x] 2.4 Add metadata copy and strip for JPEG, PNG, and WebP; verify tests for GPS removal, orientation, and thumbnail removal
- [x] 2.5 Add naming and duplicate detection; verify tests for case collisions, reserved characters, and same-name different-content
- [x] 2.6 Add scheduler policy; verify tests for budget, oversize exclusivity, and unknown dimensions

## 3. Workers and queue
- [x] 3.1 Add the typed protocol and thumbnail job; verify browser tests including EXIF rotation
- [x] 3.2 Add the compression pipeline (D6, D7); verify browser tests for kept original, Auto PNG fallback, transparency guard, dimensions, and resize rounds
- [x] 3.3 Add worker pool with cancel and recycling; verify tests that stale messages are ignored and the batch survives a worker crash
- [x] 3.4 Add the queue store; verify tests for status changes, overrides, result invalidation, retry, and removal

## 4. Interface
- [x] 4.1 Add shadcn/ui, layout, theme, and drop zone; verify E2E for picker and drop, rejection messages, and "Add anyway"
- [x] 4.2 Add settings bar with validation and background color; verify component behavior in E2E
- [x] 4.3 Add virtualized queue, row states, selection, overrides, and progress; verify E2E for apply to selected, cancel, and retry
- [x] 4.4 Add unreachable actions and comparison dialog; verify E2E for lower floor, resize, and convert
- [x] 4.5 Verify mobile cards at 360 px, keyboard-only workflow, and zero axe violations in E2E

## 5. Downloads
- [x] 5.1 Add single download and summary; verify E2E file name and size at or under target
- [x] 5.2 Add ZIP with streaming and split fallback; verify tests that unzip contents and check names, exclusions, parts, and dialog cancel

## 6. Release
- [x] 6.1 Add `vercel.json` headers (D13); verify on a preview that there are no CSP violations and no off-origin requests in the E2E run
- [x] 6.2 Performance run with 200 images and a 50 MP image on desktop and a phone; record peak memory, total time, and ZIP time in `docs/performance.md` and tune `config.ts`
- [x] 6.3 Write `README.md` with setup, supported formats, limitations (including color and metadata), and Vercel plan note; verify the commands run as written
- [x] 6.4 Run lint, typecheck, all tests, build, and `openspec validate add-image-compressor-mvp --strict`; verify all pass
