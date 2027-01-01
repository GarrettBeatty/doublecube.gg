import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

// The script on both games' pages. Loading something from Google is only noted down here.
const script = readFileSync(new URL("../../site/analytics.js", import.meta.url), "utf8").replaceAll("import(", "loadFromGoogle(");

function openPage(storage: Map<string, string>) {
  const loaded: string[] = [];
  const window: Record<string, any> = {};
  const localStorage = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) };
  runInNewContext(script, { window, localStorage, location: { origin: "https://doublecube.gg", pathname: "/play" }, document: {}, loadFromGoogle: (url: string) => { loaded.push(url); return new Promise(() => {}); } });
  return { analytics: window.doubleCubeAnalytics, loaded, answer: () => storage.get("doublecube.statistics") };
}

it("loads nothing before the player agrees", () => {
  const { analytics, loaded, answer } = openPage(new Map());
  analytics.setEnabled(false); // How the Unity game starts when there is no answer yet.
  analytics.log("match_start", {});
  expect(loaded).toEqual([]);
  expect(answer()).toBeUndefined();
  analytics.setEnabled(true);
  expect(loaded.length).toBe(2);
  expect(answer()).toBe("yes");
});

it("goes by a no given in the new game, until the player says yes in the other one", () => {
  const { analytics, loaded, answer } = openPage(new Map([["doublecube.statistics", "no"]]));
  analytics.setEnabled(true); // The Unity game starts with an older yes.
  expect(loaded).toEqual([]);
  expect(answer()).toBe("no");
  analytics.setEnabled(false);
  analytics.setEnabled(true);
  expect(loaded.length).toBe(2);
  expect(answer()).toBe("yes");
});

it("tells the new game about an earlier yes, and about a later no", () => {
  const { analytics, answer } = openPage(new Map());
  analytics.setEnabled(true);
  expect(answer()).toBe("yes");
  analytics.setEnabled(false);
  expect(answer()).toBe("no");
});
