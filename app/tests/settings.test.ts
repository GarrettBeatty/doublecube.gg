import { expect, test } from "vitest";
import { copyFrom } from "../src/import";
import { colorsOf, parseColor, problemWith, readThemes, THEMES, writeThemes } from "../src/themes";
import { parseUnitySave, type UnitySave } from "../src/unity-save";

const OWN = { id: "own-2", name: "Mine", colors: ["#000000", "#111111", "#222222", "#333333", "#444444", "#FFFFFF", "#101010", "#FFD400"] };
const text = (value: string) => [...new TextEncoder().encode(value)];
const int = (value: number) => [...new Uint8Array(new Int32Array([value]).buffer)];

function unityFile(values: [string, string | number, "float"?][]): Uint8Array {
  const bytes = [...text("UnityPrf"), 0, 0, 1, 0, 0, 0, 16, 0];
  for (const [key, value, kind] of values) {
    bytes.push(key.length, ...text(key));
    if (typeof value === "string") {
      const content = text(value);
      bytes.push(...(content.length < 0x80 ? [content.length] : [0x80, ...int(content.length)]), ...content);
    } else if (kind) bytes.push(0xfd, ...new Uint8Array(new Float32Array([value]).buffer));
    else bytes.push(0xfe, ...int(value));
  }
  return new Uint8Array(bytes);
}

function storageWith(values: Record<string, string> = {}) {
  const map = new Map(Object.entries(values));
  return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
}

test("reads the file that Unity keeps its settings in", () => {
  const save = parseUnitySave(unityFile([["short", "Zoë"], ["long", "x".repeat(300)], ["half", 0.5, "float"], ["minus", -3], ["empty", ""]]));
  expect([...save]).toEqual([["short", "Zoë"], ["long", "x".repeat(300)], ["half", 0.5], ["minus", -3], ["empty", ""]]);
  expect(() => parseUnitySave(unityFile([["long", "x".repeat(300)]]).slice(0, 100))).toThrow();
  expect(() => parseUnitySave(new Uint8Array(40))).toThrow();
});

const SAVE: UnitySave = new Map<string, string | number>([
  ["obg_themes", JSON.stringify({ current: "own-2", own: [OWN] })], ["obg_sfx_volume", 0.30000001192092896], ["obg_flip_board", 0],
  ["DoubleCube.AnalyticsConsent", 0], ["obg_skill", "100:20:900;200:30:600"],
]);

test("brings along what was chosen in the Unity game", () => {
  const { map, ...storage } = storageWith({ "doublecube.board.skill": "200:10:0;300:10:0" });
  copyFrom(SAVE, storage);
  expect(readThemes(map.get("doublecube.board.themes")!).current.name).toBe("Mine");
  expect(Object.fromEntries(map)).toMatchObject({
    "doublecube.volume": "0.3", "doublecube.flip": "off", "doublecube.statistics": "no", "doublecube.board.skill": "100:20:900;200:10:0;300:10:0",
  });
});

test("keeps what has been chosen here already", () => {
  const { map, ...storage } = storageWith({ "doublecube.board.theme": "ocean", "doublecube.volume": "1", "doublecube.statistics": "yes" });
  copyFrom(SAVE, storage);
  const { own, current } = readThemes(map.get("doublecube.board.themes")!);
  expect([current.id, own.length, map.get("doublecube.volume"), map.get("doublecube.statistics")]).toEqual(["ocean", 1, "1", "yes"]);
});

test("nobody has agreed to statistics who never answered", () => {
  const { map, ...storage } = storageWith();
  copyFrom(new Map(), storage);
  expect(map.size).toBe(0);
});

test("themes survive storage, and damaged ones are left out", () => {
  const { own, current } = readThemes(JSON.stringify({ current: "own-2", own: [OWN, { ...OWN, id: "own-3", colors: ["red"] }, { ...OWN, id: "midnight" }, OWN] }));
  expect(own.length).toBe(1);
  expect(readThemes(writeThemes(own, current.id))).toEqual({ own, current });
  expect(readThemes("nonsense", "walnut").current.id).toBe("walnut");
  expect(readThemes(JSON.stringify({ current: "gone", own: "x" })).current).toBe(THEMES[0]);
});

test("reads color codes, and warns about checkers that look alike", () => {
  expect([parseColor("1f5a3e"), parseColor(" #1F5A3E "), parseColor("#12345"), parseColor("green")]).toEqual(["#1F5A3E", "#1F5A3E", null, null]);
  for (const theme of THEMES) expect(problemWith(theme)).toBe("");
  expect(problemWith({ ...THEMES[0], light: "#333333", dark: "#303030" })).toContain("hard to tell apart");
  expect(problemWith({ ...THEMES[0], light: "#000000", dark: "#FFFFFF" })).toContain("darker");
});

test("keeps the page dark and its buttons light, whatever the player's colors are", () => {
  const brightness = (color: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0);
  for (const accent of ["#000000", "#101040", "#FF0000", "#FFFFFF"]) {
    for (const board of ["#000000", "#FFFFFF"]) {
      const { page, accent: shown } = colorsOf({ ...THEMES[0], accent, board });
      expect(page).toMatch(/^#[0-9a-f]{6}$/);
      expect(brightness(shown)).toBeGreaterThan(brightness(page) + 150);
    }
  }
  for (const theme of THEMES) expect(colorsOf(theme).accent.toUpperCase()).toBe(theme.accent);
});
