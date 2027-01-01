import { Capacitor } from "@capacitor/core";
import { feel, volume } from "./feel";
import { ask, find } from "./screen";
import { AUTO_MOVE_KEY, AUTO_ROLL_KEY, FLIP_KEY } from "./settings-keys";
import { statistics } from "./statistics";
import { listThemes, setUpThemeEditor } from "./theme-editor";
import { applyTheme, useTheme } from "./themes";

/** The website's address where there is no website around the board: in the phone apps. */
export const SITE = Capacitor.isNativePlatform() ? "https://doublecube.gg" : "";
/** Whether its pages are around this one. They aren't when only the game runs, to try it. */
export const HAS_WEBSITE = !Capacitor.isNativePlatform() && !import.meta.env.DEV;

export const settings = {
  get flips(): boolean {
    return localStorage.getItem(FLIP_KEY) !== "off";
  },
  onFlip: () => {},
  onAutomatic: () => {},
};

/** The part of the menu that is the same for playing and for replays. */
export function setUpSettings(): void {
  applyTheme();
  const menu = find<HTMLDialogElement>("options");
  menu.querySelector("[value=close]")!.addEventListener("click", () => menu.close());
  menu.addEventListener("click", (event) => { if (event.target === menu) menu.close(); });
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href^='/']")) link.href = SITE + link.getAttribute("href");

  const loudness = find<HTMLInputElement>("volume");
  loudness.value = String(Math.round(volume.value * 100));
  loudness.addEventListener("change", () => { volume.value = Number(loudness.value) / 100; feel.move(); });

  const theme = find<HTMLSelectElement>("theme");
  listThemes();
  theme.addEventListener("change", () => { useTheme(theme.value); listThemes(); });
  setUpThemeEditor();

  const sharing = find<HTMLInputElement>("share");
  find("sharing").hidden = !statistics.isAvailable;
  statistics.start();
  sharing.addEventListener("change", () => { statistics.isShared = sharing.checked; });
  find("menu").addEventListener("click", () => { sharing.checked = statistics.isShared; });

  const flip = find<HTMLInputElement>("flip");
  flip.checked = settings.flips;
  flip.addEventListener("change", () => { localStorage.setItem(FLIP_KEY, flip.checked ? "on" : "off"); settings.onFlip(); });

  for (const [id, key] of [["auto-roll", AUTO_ROLL_KEY], ["auto-move", AUTO_MOVE_KEY]]) {
    const box = find<HTMLInputElement>(id);
    box.checked = localStorage.getItem(key) !== "off";
    box.addEventListener("change", () => { localStorage.setItem(key, box.checked ? "on" : "off"); settings.onAutomatic(); });
  }
}

/** Asks about statistics if it's time to, and then goes on. */
export function askAboutStatistics(andThen: () => void): void {
  if (!statistics.shouldAsk) return andThen();
  const answer = (isYes: boolean) => () => { statistics.isShared = isYes; andThen(); };
  ask("Help improve DoubleCube?", "Share what you play, how matches end, and your type of device and country, using Google Analytics. You can change this in the menu.", [
    { label: "Share", act: answer(true) },
    { label: "No thanks", act: answer(false) },
  ]);
}
