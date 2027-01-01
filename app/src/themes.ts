const INK = "#FAF4E8";
const KEY = "doublecube.board.theme";

interface Theme { id: string; name: string; table: string; frame: string; board: string; lightPoints: string; darkPoints: string; light: string; dark: string; accent: string }

/** The same as in Themes.cs. */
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

export function currentTheme(): Theme {
  return THEMES.find(({ id }) => id === localStorage.getItem(KEY)) ?? THEMES[0];
}

export function useTheme(id: string): void {
  localStorage.setItem(KEY, id);
  applyTheme();
}

export function applyTheme(): void {
  const { table, frame, board, lightPoints, darkPoints, light, dark, accent } = currentTheme();
  // The same colors as the website works out for its pages (site/landing.mjs).
  const page = darkenFor(accent, darkenFor(INK, board, 11), 4.6);
  const colors = { table, frame, board, "light-points": lightPoints, "dark-points": darkPoints, light, dark, accent, page, number: luminance(channelsOf(frame)) > 0.3 ? "#000000" : accent };
  for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty(`--${name}`, color);
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", page);
}

/** The page's text is always light, so its background has to be dark enough for it, even in the lightest themes. */
function darkenFor(text: string, background: string, contrast: number): string {
  let channels = channelsOf(background);
  while ((luminance(channelsOf(text)) + 0.05) / (luminance(channels) + 0.05) < contrast) channels = channels.map((c) => c * 0.96);
  return `#${channels.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}

function channelsOf(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function luminance(channels: number[]): number {
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
