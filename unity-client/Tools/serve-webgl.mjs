// Serves a WebGL build locally, with the headers Unity's compressed files need.
// Usage: node unity-client/Tools/serve-webgl.mjs [folder] [port]
import { createReadStream, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(process.argv[2] ?? fileURLToPath(new URL("../Builds/WebGL", import.meta.url)));
const port = Number(process.argv[3] ?? process.env.PORT ?? 8090);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".css": "text/css",
  ".png": "image/png",
};
const ENCODINGS = { ".br": "br", ".gz": "gzip" };

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const file = path.join(root, decodeURIComponent(pathname.endsWith("/") ? `${pathname}index.html` : pathname));
    const isInside = file.startsWith(root + path.sep);
    const stats = isInside ? statSync(file, { throwIfNoEntry: false }) : undefined;
    if (!stats?.isFile()) {
      res.writeHead(404).end("Not found");
      return;
    }

    const encoding = ENCODINGS[path.extname(file)];
    const type = TYPES[path.extname(encoding ? file.slice(0, file.lastIndexOf(".")) : file)];
    res.writeHead(200, {
      "Content-Type": type ?? "application/octet-stream",
      "Content-Length": stats.size,
      "Cache-Control": "no-cache",
      ...(encoding ? { "Content-Encoding": encoding } : {}),
    });
    createReadStream(file).pipe(res);
  })
  .listen(port, "127.0.0.1", () => console.log(`Serving ${root} at http://localhost:${port}`));
