// Gathers the files to publish: Unity's WebGL build plus the headers it needs.
import { cpSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.join(here, "../unity-client/Builds/WebGL");
const output = path.join(here, "public");
const MAX_FILE_BYTES = 25 * 1024 * 1024; // Cloudflare's limit for one static file

if (!existsSync(path.join(build, "index.html"))) {
  console.error("No WebGL build found. In Unity, choose DoubleCube > Build > WebGL first.");
  process.exit(1);
}

rmSync(output, { recursive: true, force: true });
cpSync(build, output, { recursive: true });
cpSync(path.join(here, "_headers"), path.join(output, "_headers"));

const files = readdirSync(output, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name));
const tooBig = files.filter((file) => statSync(file).size > MAX_FILE_BYTES);
if (tooBig.length > 0) {
  console.error(`Too big for Cloudflare (25 MiB each): ${tooBig.join(", ")}`);
  process.exit(1);
}

const built = statSync(path.join(build, "index.html")).mtime;
console.log(`Ready to publish ${files.length} files from the build made ${built.toLocaleString()}.`);
