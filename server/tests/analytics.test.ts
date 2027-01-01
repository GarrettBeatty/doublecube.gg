import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

// The script on the game's page. Loading something from Google is only noted down here.
const script = readFileSync(new URL("../../site/analytics.js", import.meta.url), "utf8").replaceAll("import(", "loadFromGoogle(");

function openPage() {
  const loaded: string[] = [];
  const window: Record<string, any> = {};
  runInNewContext(script, { window, location: { origin: "https://doublecube.gg" }, document: {}, loadFromGoogle: (url: string) => { loaded.push(url); return new Promise(() => {}); } });
  return { analytics: window.doubleCubeAnalytics, loaded };
}

it("loads nothing before the player agrees", () => {
  const { analytics, loaded } = openPage();
  analytics.log("match_start", {});
  analytics.setEnabled(false);
  analytics.log("match_start", {});
  expect(loaded).toEqual([]);
  analytics.setEnabled(true);
  analytics.setEnabled(false);
  analytics.setEnabled(true);
  expect(loaded.length).toBe(2);
});
