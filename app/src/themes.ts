const INK = "#FAF4E8";
export const THEMES_KEY = "doublecube.board.themes";
/** The first version kept only the name of a theme. */
export const OLD_THEME_KEY = "doublecube.board.theme";

export interface Theme { id: string; name: string; table: string; frame: string; board: string; lightPoints: string; darkPoints: string; light: string; dark: string; accent: string }

/** The first one is used until the player picks another, in the game and on the website. */
export const THEMES: Theme[] = [
  { id: "midnight", name: "Midnight", table: "#10131F", frame: "#1B2140", board: "#2A3566", lightPoints: "#A9B8E0", darkPoints: "#6A4FA3", light: "#EEF2FF", dark: "#171826", accent: "#C3CCE8" },
  { id: "walnut", name: "Walnut", table: "#261A12", frame: "#361B0C", board: "#1F5A3E", lightPoints: "#E2CAA0", darkPoints: "#923D30", light: "#F7F0E0", dark: "#28272A", accent: "#D4A543" },
  { id: "ocean", name: "Ocean", table: "#0E2430", frame: "#123C4F", board: "#1C6B7A", lightPoints: "#E8DCC0", darkPoints: "#174258", light: "#FBF6EA", dark: "#B5452F", accent: "#E8B27D" },
  { id: "nordic", name: "Nordic", table: "#8E9AA0", frame: "#C9A77C", board: "#C6CECB", lightPoints: "#F1EDE4", darkPoints: "#5F8291", light: "#FFFFFF", dark: "#2F3A40", accent: "#B98A4E" },
  { id: "casino", name: "Casino", table: "#1A0C0E", frame: "#33120F", board: "#7A1F2B", lightPoints: "#E8D3A8", darkPoints: "#2B1719", light: "#F8F0E2", dark: "#1E1C20", accent: "#D8B04C" },
  { id: "graphite", name: "Graphite", table: "#17181A", frame: "#2A2C30", board: "#474C54", lightPoints: "#A9AFB8", darkPoints: "#25272B", light: "#F2F3F5", dark: "#121315", accent: "#C0C6CF" },
  { id: "desert", name: "Desert", table: "#2E1D14", frame: "#6B3B22", board: "#C08A55", lightPoints: "#F1DDB5", darkPoints: "#8A4526", light: "#FFF6E3", dark: "#3A2118", accent: "#E9C46A" },
  { id: "blossom", name: "Blossom", table: "#2B1A22", frame: "#6A3A4A", board: "#D9A3B2", lightPoints: "#FBE9EC", darkPoints: "#9C4A68", light: "#FFFAF7", dark: "#4A2236", accent: "#E8B9A0" },
  { id: "contrast", name: "High Contrast", table: "#000000", frame: "#1A1A1A", board: "#4B5560", lightPoints: "#8DB4EC", darkPoints: "#8A4A10", light: "#FFFFFF", dark: "#000000", accent: "#FFD400" },
];

/** The colors a player can choose, in the order they are stored in. */
export const SLOTS = [
  ["table", "Tray"], ["frame", "Frame"], ["board", "Board"], ["lightPoints", "Light points"],
  ["darkPoints", "Dark points"], ["light", "Light checkers"], ["dark", "Dark checkers"], ["accent", "Accent"],
] as const;
export const MOST_OWN = 6;
export const LONGEST_NAME = 18;

/** The player's own themes and which one is in use, in the form the Unity game also uses. */
interface Saved { current: string; own: { id: string; name: string; colors: string[] }[] }

/** Reads what it can. Damaged themes are left out, and a missing choice becomes the first theme. */
export function readThemes(text: string | null, fallback: string | null = null): { own: Theme[]; current: Theme } {
  let saved: Partial<Saved> = {};
  try {
    saved = JSON.parse(text ?? "null") ?? {};
  } catch {
    // Not JSON at all: start over.
  }
  const own: Theme[] = [];
  for (const { id, name, colors } of Array.isArray(saved.own) ? saved.own : []) {
    const isFine = typeof id === "string" && id.startsWith("own-") && Array.isArray(colors) && colors.length === SLOTS.length && colors.every((color) => parseColor(color));
    if (!isFine || own.length === MOST_OWN || own.some((theme) => theme.id === id)) continue;
    own.push({ id, name: cleanName(name), ...Object.fromEntries(SLOTS.map(([slot], i) => [slot, parseColor(colors[i])!])) } as Theme);
  }
  const wanted = saved.current ?? fallback;
  return { own, current: [...THEMES, ...own].find(({ id }) => id === wanted) ?? THEMES[0] };
}

export function writeThemes(own: Theme[], current: string): string {
  const saved: Saved = { current, own: own.map((theme) => ({ id: theme.id, name: theme.name, colors: SLOTS.map(([slot]) => theme[slot]) })) };
  return JSON.stringify(saved);
}

const load = () => readThemes(localStorage.getItem(THEMES_KEY), localStorage.getItem(OLD_THEME_KEY));

function store(own: Theme[], current: string): void {
  localStorage.setItem(THEMES_KEY, writeThemes(own, current));
  applyTheme();
}

export const ownThemes = () => load().own;
export const currentTheme = () => load().current;
export const isOwn = (theme: Theme) => theme.id.startsWith("own-");

export function useTheme(id: string): void {
  store(ownThemes(), id);
}

/** A copy to edit. It isn't kept until it is saved. */
export function copyOf(theme: Theme): Theme {
  const own = ownThemes();
  let number = 1;
  while (own.some(({ id }) => id === `own-${number}`)) number++;
  return { ...theme, id: `own-${number}`, name: `My Theme ${number}` };
}

/** Adds or replaces one of the player's own themes, and starts using it. */
export function saveTheme(theme: Theme): void {
  const own = ownThemes();
  const isNew = own.every(({ id }) => id !== theme.id);
  const named = { ...theme, name: cleanName(theme.name) };
  store(isNew ? [...own, named] : own.map((old) => (old.id === theme.id ? named : old)), theme.id);
}

export function deleteTheme(theme: Theme): void {
  store(ownThemes().filter(({ id }) => id !== theme.id), THEMES[0].id);
}

function cleanName(name: unknown): string {
  return String(name ?? "").trim().slice(0, LONGEST_NAME).trimEnd() || "My Theme";
}

/** Reads a color code with six digits, with or without the "#". */
export function parseColor(text: unknown): string | null {
  const digits = /^#?([0-9a-f]{6})$/i.exec(String(text).trim())?.[1];
  return digits ? `#${digits.toUpperCase()}` : null;
}

/** Points out checkers that would be hard to play with. Empty when they're fine. */
export function problemWith({ light, dark }: Theme): string {
  const [a, b] = [light, dark].map((color) => luminance(channelsOf(color)) + 0.05);
  if (Math.max(a, b) / Math.min(a, b) < 1.8) return "The two sides' checkers are hard to tell apart.";
  return a < b ? "The light checkers are darker than the dark ones." : "";
}

/** The CSS variables of a theme. The website's pages start with those of the first one (site/landing.mjs). */
export function colorsOf({ table, frame, board, lightPoints, darkPoints, light, dark, accent }: Theme): Record<string, string> {
  // Buttons have dark text on the accent, and links have the accent on a dark page. So neither works with a very dark one.
  const shown = lightenTo(accent, 0.2);
  // The page is the color of the felt, dark enough for its light text and for links.
  const page = darkenFor(shown, darkenFor(INK, board, 11), 4.6);
  return { page, table, frame, board, "light-points": lightPoints, "dark-points": darkPoints, light, dark, accent: shown, number: luminance(channelsOf(frame)) > 0.3 ? "#000000" : shown };
}

export function applyTheme(theme = currentTheme()): void {
  const colors = colorsOf(theme);
  for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty(`--${name}`, color);
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", colors.page);
}

function lightenTo(color: string, least: number): string {
  let channels = channelsOf(color);
  while (luminance(channels) < least) channels = channels.map((c) => c + (1 - c) * 0.04);
  return hexOf(channels);
}

/** The page's text is always light, so its background has to be dark enough for it, even in the lightest themes. */
function darkenFor(text: string, background: string, contrast: number): string {
  let channels = channelsOf(background);
  while ((luminance(channelsOf(text)) + 0.05) / (luminance(channels) + 0.05) < contrast) channels = channels.map((c) => c * 0.96);
  return hexOf(channels);
}

const hexOf = (channels: number[]) => `#${channels.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;

function channelsOf(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function luminance(channels: number[]): number {
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
