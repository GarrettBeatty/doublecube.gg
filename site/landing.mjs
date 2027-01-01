// Fills in the landing page with what the game itself has: its themes, opponents and lessons, and a drawing of the board.
import { readFileSync } from "node:fs";

const INK = "#FAF4E8";
const SLOTS = { table: "table", frame: "frame", board: "board", lightPoints: "light-points", darkPoints: "dark-points", lightCheckers: "light", darkCheckers: "dark", accent: "accent" };

export function landingPage(templateFile, scriptsFolder) {
  const read = (file) => readFileSync(new URL(file, scriptsFolder), "utf8");
  const themes = findThemes(read("Core/Themes/Themes.cs"));
  const opponents = findAll(read("Engine/Opponent.cs"), /Name = "([^"]+)",\s*Description = "([^"]+)"/g, 5);
  // The strongest one is defined before the list of the others.
  opponents.push(opponents.shift());
  const lessons = findAll(read("Core/Tutorial/Lessons.cs"), /new Lesson\("([^"]+)", "([^"]+)", "([^"]+)"/g, 6);

  const lengths = JSON.parse(`[${findAll(read("Core/MatchState.cs"), /SupportedLengths = \{([^}]+)\}/g, 1)[0][0]}]`);
  const [[usualLength]] = findAll(read("Core/MatchState.cs"), /DefaultLength = (\d+)/g, 1);
  const [[usualOpponent]] = findAll(read("UI/GameHUD.cs"), /DefaultOpponent = (\d+)/g, 1);

  const parts = {
    "/* THEME */": variables(themes[0]),
    "/* PAGE COLOR */": variables(themes[0]).match(/--page: ([^;]+)/)[1],
    "<!-- BOARD -->": board(),
    "<!-- LESSONS -->": lessons.map(lessonLink).join("\n          "),
    "<!-- OPPONENTS -->": opponents.map((opponent, i) => opponentChoice(opponent, i === Number(usualOpponent))).join("\n                "),
    "<!-- LENGTHS -->": lengths.map((length) => lengthChoice(length, length === Number(usualLength))).join("\n                "),
    "<!-- THEMES -->": themes.map(themeButton).join("\n          "),
  };
  let page = readFileSync(templateFile, "utf8");
  for (const [marker, content] of Object.entries(parts)) {
    if (!page.includes(marker)) throw new Error(`The landing page has no place for ${marker}`);
    page = page.replace(marker, () => content);
  }
  return page;
}

/** Fails loudly if the game's code changes shape, rather than publishing a page with holes. */
function findAll(source, pattern, expected) {
  const found = [...source.matchAll(pattern)].map(([, ...groups]) => groups);
  if (found.length !== expected) throw new Error(`Expected ${expected} matches of ${pattern}, but found ${found.length}`);
  return found;
}

/** The names in the addresses are the ones the game reads (Opponent.Slug and PlayRequest.cs). */
function opponentChoice([name, about], isUsual) {
  const short = name.replace("The ", "");
  return `<label><input type="radio" name="opponent" value="${short.toLowerCase()}" data-name="${escape(name)}" data-about="${escape(about)}"${isUsual ? " checked" : ""}><span>${escape(short)}</span></label>`;
}

function lengthChoice(length, isUsual) {
  return `<label><input type="radio" name="length" value="${length}"${isUsual ? " checked" : ""}><span>${length}</span></label>`;
}

function lessonLink([id, title, summary]) {
  return `<li><a href="/play?mode=learn&amp;lesson=${id}"><b>${escape(title)}</b><small>${escape(summary)}</small></a></li>`;
}

function escape(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

// ------------------------------------------------------------------
// Themes
// ------------------------------------------------------------------

function findThemes(source) {
  const themes = [...source.matchAll(/Create\("\w+", "([^"]+)",([^)]+)\)/g)].map(([, name, colors]) => ({
    name,
    ...Object.fromEntries([...colors.matchAll(/(\w+): "(#\w{6})"/g)].map(([, slot, color]) => [slot, color])),
  }));
  if (themes.length === 0 || themes.some((theme) => Object.keys(SLOTS).some((slot) => !theme[slot]))) throw new Error("Couldn't read the game's themes");
  return themes;
}

function variables(theme) {
  const colors = Object.entries(SLOTS).map(([slot, name]) => `--${name}: ${theme[slot]};`);
  // The page is the color of the felt, dark enough for its light text and for links in the accent color.
  return [`--page: ${darkenFor(theme.accent, darkenFor(INK, theme.board, 11), 4.6)};`, ...colors].join(" ");
}

function themeButton(theme, index) {
  const { board, lightPoints, darkPoints, frame, lightCheckers, darkCheckers } = theme;
  const swatch =
    `<svg viewBox="0 0 44 32" aria-hidden="true"><path fill="${frame}" d="M0 0h44v32H0z"/><path fill="${board}" d="M3 3h38v26H3z"/>` +
    `<path fill="${lightPoints}" d="M5 3h10l-5 16z"/><path fill="${darkPoints}" d="M17 3h10l-5 16z"/>` +
    `<circle cx="22" cy="22" r="5.5" fill="${darkCheckers}"/><circle cx="33" cy="22" r="5.5" fill="${lightCheckers}"/></svg>`;
  return `<button class="theme" type="button" aria-pressed="${index === 0}" data-colors="${variables(theme)}">${swatch}${escape(theme.name)}</button>`;
}

/** The page's text is always light, so its background has to be dark enough for it, even in the lightest themes. */
function darkenFor(text, background, contrast) {
  let channels = channelsOf(background);
  while ((luminance(channelsOf(text)) + 0.05) / (luminance(channels) + 0.05) < contrast) channels = channels.map((c) => c * 0.96);
  return `#${channels.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}

function channelsOf(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function luminance(channels) {
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// ------------------------------------------------------------------
// Board
// ------------------------------------------------------------------

const EDGE = 22;
const POINT = 70;
const BAR = 56;
const HEIGHT = 640;
const WIDTH = 2 * EDGE + 12 * POINT + BAR;
const RADIUS = 27;

/** White to play an opening 3-1, who makes the 5-point: one checker from the 8 and one from the 6. */
function board() {
  const white = { 24: 2, 13: 5, 8: 2, 6: 4 };
  const black = { 1: 2, 12: 5, 17: 3, 19: 5 };
  const points = Array.from({ length: 24 }, (_, i) => i + 1).map((point) => {
    const x = centerOf(point);
    const [base, tip] = point > 12 ? [EDGE, EDGE + 245] : [HEIGHT - EDGE, HEIGHT - EDGE - 245];
    return `<path fill="var(--${point % 2 === 0 ? "dark" : "light"}-points)" d="M${x - POINT / 2 + 2} ${base}h${POINT - 4}L${x} ${tip}z"/>`;
  });
  const checkers = [
    ...stacks(white, "light"),
    ...stacks(black, "dark"),
    checker(5, 0, "light", { from: [8, 2], order: "first" }),
    checker(5, 1, "light", { from: [6, 4], order: "second" }),
  ];
  const half = 6 * POINT;
  const inner = HEIGHT - 2 * EDGE;
  return `<svg class="board" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="A backgammon board. White has rolled 3 and 1, and makes the 5-point.">
        <path fill="var(--frame)" d="M0 0h${WIDTH}v${HEIGHT}H0z"/>
        <g fill="var(--board)" stroke="var(--accent)" stroke-width="2"><rect x="${EDGE}" y="${EDGE}" width="${half}" height="${inner}"/><rect x="${EDGE + half + BAR}" y="${EDGE}" width="${half}" height="${inner}"/></g>
        ${points.join("")}
        ${checkers.join("\n        ")}
        ${die(EDGE + half + BAR + 2.5 * POINT, 3)}${die(EDGE + half + BAR + 3.6 * POINT, 1)}
      </svg>`;
}

function centerOf(point) {
  const column = point > 12 ? point - 13 : 12 - point;
  return EDGE + (column + 0.5) * POINT + (column >= 6 ? BAR : 0);
}

function heightOf(point, level) {
  const fromEdge = EDGE + RADIUS + 2 + level * (2 * RADIUS + 1);
  return point > 12 ? fromEdge : HEIGHT - fromEdge;
}

function stacks(position, side) {
  return Object.entries(position).flatMap(([point, count]) => Array.from({ length: count }, (_, level) => checker(Number(point), level, side)));
}

function checker(point, level, side, move) {
  const [x, y] = [centerOf(point), heightOf(point, level)];
  const animation = move
    ? ` class="play ${move.order}" style="--from-x:${centerOf(move.from[0]) - x}px;--from-y:${heightOf(...move.from) - y}px"`
    : "";
  const ring = side === "light" ? "rgb(0 0 0 / .28)" : "rgb(255 255 255 / .3)";
  return `<g${animation}><circle cx="${x}" cy="${y}" r="${RADIUS}" fill="var(--${side})" stroke="rgb(0 0 0 / .55)" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${RADIUS * 0.62}" fill="none" stroke="${ring}" stroke-width="2"/></g>`;
}

function die(x, value) {
  const y = HEIGHT / 2;
  const pips = value === 3 ? [-15, 0, 15] : [0];
  return `<rect x="${x - 29}" y="${y - 29}" width="58" height="58" rx="11" fill="#F7F0E0" stroke="#5D3820" stroke-width="2"/>${pips.map((d) => `<circle cx="${x + d}" cy="${y + d}" r="5.5" fill="#28272A"/>`).join("")}`;
}
