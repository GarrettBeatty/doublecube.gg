// Gathers the files to publish: the website's pages, and Unity's WebGL build with the headers it needs.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { landingPage } from "./landing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const build = path.join(here, "../unity-client/Builds/WebGL");
const newGame = path.join(here, "../app/dist");
const output = path.join(here, "public");
const isStaging = process.env.SITE === "staging";
const MAX_FILE_BYTES = 25 * 1024 * 1024; // Cloudflare's limit for one static file

if (!existsSync(path.join(build, "index.html"))) {
  console.error("No WebGL build found. In Unity, choose DoubleCube > Build > WebGL first.");
  process.exit(1);
}

if (!existsSync(path.join(newGame, "index.html"))) {
  console.error("The new game isn't built. Run npm ci and npm run build in app/ first.");
  process.exit(1);
}

rmSync(output, { recursive: true, force: true });
cpSync(build, output, { recursive: true });
// Unity's game is at /play, and the landing page takes its place.
writeFileSync(path.join(output, "play.html"), withRedirect(withCrashReports(readFileSync(path.join(output, "index.html"), "utf8"))));
// The game without Unity (docs/PARITY.md) is at /board. Its files have names of their own in assets/.
cpSync(path.join(newGame, "assets"), path.join(output, "assets"), { recursive: true });
writeFileSync(path.join(output, "board.html"), withAnalytics(withCrashReports(readFileSync(path.join(newGame, "index.html"), "utf8"))));
cpSync(path.join(here, "crashes.js"), path.join(output, "crashes.js"));
for (const picture of ["emblem.jpg", "icon.png"]) cpSync(path.join(here, "landing", picture), path.join(output, picture));
const scripts = new URL("../unity-client/Assets/Scripts/", import.meta.url);
for (const page of ["index.html", "new.html", "games.html", "profile.html", "sign-in.html"]) writeFileSync(path.join(output, page), landingPage(path.join(here, "landing", page), scripts));
cpSync(path.join(here, "_headers"), path.join(output, "_headers"));
if (isStaging) appendFileSync(path.join(output, "_headers"), "\n/*\n  X-Robots-Tag: noindex\n");

/** Adds crash reports to the game's page. They say which commit was published, because the version number rarely changes. */
function withCrashReports(page) {
  let version = /productVersion: "([\w.-]+)"/.exec(page)?.[1] ?? "board";
  try {
    version += `+${execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: here, encoding: "utf8" }).trim()}`;
  } catch {
    // Not every copy of the project is a Git repository.
  }
  // First, because it has to be there before anything that could fail.
  return page.replace("<head>", () => `<head>\n  <script src="crashes.js" data-version="${version}"></script>`);
}

/**
 * Sends bookmarks and older links from the Unity game to the same thing in the new one. Until Unity is removed, its game
 * still opens at /play?unity, to compare the two and to try what it saved.
 */
function withRedirect(page) {
  return page.replace("<head>", () => `<head>\n  <script>(${redirect})();</script>`);
}

/** Runs in the browser. The names after the "?" are the same in both games, apart from these. */
function redirect() {
  const asked = new URLSearchParams(location.search);
  if (asked.has("unity")) return;
  const mode = asked.get("mode");
  const invite = asked.get("invite");
  const game = asked.get("game");
  location.replace(
    invite ? `/j/${encodeURIComponent(invite)}`
    : mode === "history" ? (game ? `/board?mode=replay&game=${encodeURIComponent(game)}` : "/games")
    : mode === "profile" ? "/profile"
    : mode === "support" ? "/"
    : "/board" + location.search,
  );
}

/** Adds analytics to a game's page if they are set up here. A copy of this project shouldn't report to our account. */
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

const built = statSync(path.join(build, "index.html")).mtime;
console.log(`Ready to publish ${files.length} files from the build made ${built.toLocaleString()}.`);
