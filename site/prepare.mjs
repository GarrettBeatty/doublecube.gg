// Gathers the files to publish: the website's pages and the game.
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOUSE_RULES } from "../app/src/house-rules.ts";
import { addTheme, landingPage } from "./landing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const game = path.join(here, "../app/dist");
const output = path.join(here, "public");
const isStaging = process.env.SITE === "staging";
const MAX_FILE_BYTES = 25 * 1024 * 1024; // Cloudflare's limit for one static file

if (!existsSync(path.join(game, "index.html"))) {
  console.error("The game isn't built. Run npm ci and npm run build in app/ first.");
  process.exit(1);
}

rmSync(output, { recursive: true, force: true });
mkdirSync(output);
// The game is at /board. Its files have names of their own in assets/.
cpSync(path.join(game, "assets"), path.join(output, "assets"), { recursive: true });
writeFileSync(path.join(output, "board.html"), addTheme(readFileSync(path.join(game, "index.html"), "utf8")));
cpSync(path.join(game, "crashes.js"), path.join(output, "crashes.js"));
// play.html leads older links to the game.
for (const file of ["play.html", "emblem.jpg", "icon.png"]) cpSync(path.join(here, "landing", file), path.join(output, file));
const pages = ["index.html", "new.html", "learn.html", "games.html", "profile.html", "sign-in.html", "dice.html", "check-dice.html", "your-dice.html", "privacy.html"];
if (HOUSE_RULES.isApproved) {
  if (!HOUSE_RULES.contact.includes("@")) throw new Error("The house rules need an address to write to, see app/src/house-rules.ts.");
  pages.push("house-rules.html");
}
/** The address of a part of the game that the website uses, which app/vite.config.ts names. */
function partOfGame(name) {
  const file = readdirSync(path.join(output, "assets")).find((file) => file.startsWith(`${name}-`) && file.endsWith(".js"));
  if (!file) throw new Error(`The game was built without ${name}.`);
  return `/assets/${file}`;
}
const parts = { settings: partOfGame("site-settings"), dice: partOfGame("site-dice") };
for (const page of pages) writeFileSync(path.join(output, page), landingPage(path.join(here, "landing", page), parts));
cpSync(path.join(here, "_headers"), path.join(output, "_headers"));
if (isStaging) appendFileSync(path.join(output, "_headers"), "\n/*\n  X-Robots-Tag: noindex\n");

const files = readdirSync(output, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name));
const tooBig = files.filter((file) => statSync(file).size > MAX_FILE_BYTES);
if (tooBig.length > 0) {
  console.error(`Too big for Cloudflare (25 MiB each): ${tooBig.join(", ")}`);
  process.exit(1);
}

const built = statSync(path.join(game, "index.html")).mtime;
console.log(`Ready to publish ${files.length} files with the game made ${built.toLocaleString()}.`);
