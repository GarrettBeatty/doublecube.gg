import { Capacitor } from "@capacitor/core";
import { feel, volume } from "./feel";
import { applyTheme, currentTheme, THEMES, useTheme } from "./themes";
import { find } from "./screen";

const FLIP_KEY = "doublecube.flip";

/** The website's address where there is no website around the board: in the phone apps. */
export const SITE = Capacitor.isNativePlatform() ? "https://doublecube.gg" : "";

export const settings = {
  get flips(): boolean {
    return localStorage.getItem(FLIP_KEY) !== "off";
  },
  onFlip: () => {},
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
  theme.append(...THEMES.map(({ id, name }) => new Option(name, id)));
  theme.value = currentTheme().id;
  theme.addEventListener("change", () => useTheme(theme.value));

  const flip = find<HTMLInputElement>("flip");
  flip.checked = settings.flips;
  flip.addEventListener("change", () => { localStorage.setItem(FLIP_KEY, flip.checked ? "on" : "off"); settings.onFlip(); });
}
