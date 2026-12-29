// Serves the static export in `out/` for local E2E runs and device testing.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve("out");
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? "127.0.0.1";

// Mirror the response headers from vercel.json so local runs exercise the CSP.
const extraHeaders = {};
try {
  const vercelConfig = JSON.parse(readFileSync("vercel.json", "utf8"));
  for (const rule of vercelConfig.headers ?? []) {
    for (const header of rule.headers ?? []) {
      extraHeaders[header.key] = header.value;
    }
  }
} catch {
  // No vercel.json present; serve without extra headers.
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".zip": "application/zip",
};

function isFile(path) {
  return existsSync(path) && statSync(path).isFile();
}

function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split("?")[0] ?? "/"));
  if (clean.includes("..")) return null;
  const file = resolve(root, "." + clean);
  if (!file.startsWith(root)) return null;
  if (isFile(file)) return file;
  if (isFile(file + ".html")) return file + ".html";
  const index = join(file, "index.html");
  if (isFile(index)) return index;
  return null;
}

createServer((req, res) => {
  const file = resolveFile(req.url ?? "/");
  if (!file) {
    const notFound = join(root, "404.html");
    if (existsSync(notFound)) {
      res.writeHead(404, { "content-type": types[".html"], ...extraHeaders });
      createReadStream(notFound).pipe(res);
      return;
    }
    res.writeHead(404, { "content-type": types[".txt"], ...extraHeaders });
    res.end("Not found");
    return;
  }
  res.writeHead(200, {
    "content-type": types[extname(file).toLowerCase()] ?? "application/octet-stream",
    ...extraHeaders,
  });
  createReadStream(file).pipe(res);
}).listen(port, host, () => {
  console.log(`Serving out/ at http://${host === "0.0.0.0" ? "localhost" : host}:${port}`);
  if (host === "0.0.0.0") {
    for (const addresses of Object.values(networkInterfaces())) {
      for (const address of addresses ?? []) {
        if (address.family === "IPv4" && !address.internal) {
          console.log(`On your network: http://${address.address}:${port}`);
        }
      }
    }
  }
});
