import { Capacitor } from "@capacitor/core";
import { feel, volume } from "./feel";
import { isImported } from "./import";
import { find } from "./screen";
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

  // In browsers it is at the bottom of the website's pages. The phone apps have none, and the stores want it inside the app.
  find("privacy").hidden = !Capacitor.isNativePlatform();

  const loudness = find<HTMLInputElement>("volume");
  loudness.value = String(Math.round(volume.value * 100));
  loudness.addEventListener("change", () => { volume.value = Number(loudness.value) / 100; feel.move(); });

  const theme = find<HTMLSelectElement>("theme");
  listThemes();
  theme.addEventListener("change", () => { useTheme(theme.value); listThemes(); });
  setUpThemeEditor();
  // The phone apps have no page with the settings, so the menu is the only place for it there.
  find("edit-theme").hidden = !Capacitor.isNativePlatform();

  const sharing = find<HTMLInputElement>("share");
  find("sharing").hidden = !statistics.isAvailable;
  sharing.checked = statistics.isShared;
  sharing.addEventListener("change", () => { statistics.isShared = sharing.checked; });
  // Who said no in the Unity game must not be counted in the meantime.
  if (isImported()) statistics.start();

  const flip = find<HTMLInputElement>("flip");
  flip.checked = settings.flips;
  flip.addEventListener("change", () => { localStorage.setItem(FLIP_KEY, flip.checked ? "on" : "off"); settings.onFlip(); });

  for (const [id, key] of [["auto-roll", AUTO_ROLL_KEY], ["auto-move", AUTO_MOVE_KEY]]) {
    const box = find<HTMLInputElement>(id);
    box.checked = localStorage.getItem(key) !== "off";
    box.addEventListener("change", () => { localStorage.setItem(key, box.checked ? "on" : "off"); settings.onAutomatic(); });
  }
}
