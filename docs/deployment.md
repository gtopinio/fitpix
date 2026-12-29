# Deploying to Vercel

FitPix is a static Next.js export (`output: "export"` → `out/`). There is no backend,
database, API route, or environment variable. `vercel.json` applies the
Content-Security-Policy header to all routes.

## 1. Push the repository

The repository currently has local commits on `main` and no remote. Create an empty
GitHub repository, then run:

```bash
git remote add origin https://github.com/<your-account>/<repo>.git
git branch -M main
git push -u origin main
```

(If a remote already exists, just `git push -u origin main`.)

## 2. Import into Vercel

1. Go to https://vercel.com → **Add New...** → **Project**.
2. **Import Git Repository** and select the repository.
3. Project settings:
   - **Framework Preset:** Next.js (auto-detected)
   - **Root Directory:** `./`
   - **Build Command:** `npm run build` (default)
   - **Output Directory:** `out` (Vercel normally detects this for Next.js static
     export; set it explicitly if prompted)
   - **Install Command:** `npm install` (default)
   - **Node.js Version:** `24.x` (also declared in `package.json` `engines.node`)
   - **Environment Variables:** none
4. Click **Deploy**.

Every push to `main` creates a production deployment; other branches and pull requests
get preview deployments. Roll back by promoting a previous deployment.

## 3. Post-deploy verification

- Open the deployment URL and run the full workflow: add images, compress, open
  Compare, download one result, download the ZIP.
- Browser DevTools → Console: no `Content-Security-Policy` violations.
- DevTools → Network: only same-origin requests (plus `blob:`/`data:` URLs created
  locally); confirm `/_next/static/media/*.wasm` loads and no image data is sent off
  origin.
- Check the remaining checklist in `docs/remaining-work.md` (real Chrome save dialog,
  Firefox WebP download, real phone tests).

## Local equivalents

```bash
npm run build
node scripts/serve-out.mjs            # http://127.0.0.1:4173 with vercel.json headers
$env:HOST="0.0.0.0"; node scripts/serve-out.mjs   # test from a phone on the same Wi-Fi
```

`npm run test:e2e` builds `out/` and runs the full Playwright suite against this local
server with the same headers.

## Notes

- `.vercel/` is gitignored; no secrets or environment variables are required.
- The Vercel Hobby plan is for non-commercial use only (see the proposal).
- Images never leave the browser; the deployment only serves static HTML/JS/CSS/WASM.
