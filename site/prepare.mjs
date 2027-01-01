// Gathers the files to publish: the website's pages and the game.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOUSE_RULES } from "../app/src/house-rules.ts";
import { landingPage } from "./landing.mjs";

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
writeFileSync(path.join(output, "board.html"), withAnalytics(withCrashReports(readFileSync(path.join(game, "index.html"), "utf8"))));
cpSync(path.join(here, "crashes.js"), path.join(output, "crashes.js"));
// play.html leads older links to the game.
for (const file of ["play.html", "emblem.jpg", "icon.png"]) cpSync(path.join(here, "landing", file), path.join(output, file));
const pages = ["index.html", "new.html", "games.html", "profile.html", "sign-in.html", "dice.html", "your-dice.html"];
if (HOUSE_RULES.isApproved) {
  if (!HOUSE_RULES.contact.includes("@")) throw new Error("The house rules need an address to write to, see app/src/house-rules.ts.");
  pages.push("house-rules.html");
}
for (const page of pages) writeFileSync(path.join(output, page), landingPage(path.join(here, "landing", page)));
cpSync(path.join(here, "_headers"), path.join(output, "_headers"));
if (isStaging) appendFileSync(path.join(output, "_headers"), "\n/*\n  X-Robots-Tag: noindex\n");

/** Adds crash reports to the game's page. They say which commit was published. */
function withCrashReports(page) {
  let version = "board";
  try {
    version += `+${execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: here, encoding: "utf8" }).trim()}`;
  } catch {
    // Not every copy of the project is a Git repository.
  }
  // First, because it has to be there before anything that could fail.
  return page.replace("<head>", () => `<head>\n  <script src="crashes.js" data-version="${version}"></script>`);
}

/** Adds analytics to the game's page if they are set up here. A copy of this project shouldn't report to our account. */
function withAnalytics(page) {
  if (isStaging) return page;
  const configFile = path.join(here, "firebase.config.json");
  if (!existsSync(configFile)) {
    console.log("No firebase.config.json, so this site won't have analytics.");
    return page;
  }
  const config = JSON.stringify(JSON.parse(readFileSync(configFile, "utf8"))).replaceAll("<", "\\u003c");
  cpSync(path.join(here, "analytics.js"), path.join(output, "analytics.js"));
  return page.replace("</head>", () => `  <script>window.doubleCubeFirebaseConfig = ${config};</script>\n  <script src="analytics.js"></script>\n</head>`);
}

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
