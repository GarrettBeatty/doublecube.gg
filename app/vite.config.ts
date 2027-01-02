import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

/** Adds crash reports to the finished game, for the website and the phone apps. They say which commit it was made from. */
function crashReports(): Plugin {
  return {
    name: "crash-reports",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "crashes.js", source: readFileSync(new URL("../site/crashes.js", import.meta.url), "utf8") });
    },
    // First on the page, because it has to be there before anything that could fail.
    transformIndexHtml: {
      order: "post",
      handler: (page) => page.replace("<head>", () => `<head>\n  <script src="./crashes.js" data-commit="${commit()}"></script>`),
    },
  };
}

function commit(): string {
  try {
    return `+${execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: import.meta.dirname, encoding: "utf8" }).trim()}`;
  } catch {
    return ""; // Not every copy of the project is a Git repository.
  }
}

// The rules come from ../server and the website's styles from ../site. Relative addresses, because the app has no server.
export default defineConfig({
  base: "./",
  plugins: [crashReports()],
  assetsInclude: ["**/*.bin"],
  worker: { format: "es" },
  build: {
    target: "es2022",
    rolldownOptions: {
      // The others are parts of the website that use the game's code. site/prepare.mjs looks for them by their names.
      input: { index: "index.html", "site-settings": "src/site-settings.ts", "site-dice": "src/site-dice.ts" },
      preserveEntrySignatures: "exports-only",
    },
  },
  server: { fs: { allow: [".."] } },
});
