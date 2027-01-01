// Fills in the website's pages with what they share and what the game itself has: the colors of its first theme, its
// difficulty levels and lessons, and a drawing of the board.
import { readFileSync } from "node:fs";
import path from "node:path";
import { HOUSE_RULES } from "../app/src/house-rules.ts";
import { LESSONS } from "../app/src/lessons/lessons.ts";
import { THEMES } from "../app/src/themes.ts";
import { chanceOf, rollsIn, tallyOf } from "../server/src/rolls.ts";

const INK = "#FAF4E8";
const SLOTS = { table: "table", frame: "frame", board: "board", lightPoints: "light-points", darkPoints: "dark-points", light: "light", dark: "dark", accent: "accent" };

// What a level is called, for screen readers, and what "New game" starts with.
const LEVELS = ["Beginner", "Casual", "Intermediate", "Advanced", "Expert"];
const LENGTHS = [1, 3, 5, 7]; // MATCH_LENGTHS in server/src/protocol.ts
const USUAL_LEVEL = 2;
const USUAL_LENGTH = 3;

/** Every page is one file, so that it shows at once. */
export function landingPage(templateFile) {
  const [theme] = THEMES;
  const shared = {
    "/* THE SHARED STYLES */": readShared(templateFile, "base.css"),
    "/* THEME */": variables(theme),
    "/* PAGE COLOR */": variables(theme).match(/--page: ([^;]+)/)[1],
    "/* THE SHARED SCRIPT */": readShared(templateFile, "player.js"),
  };
  const own = {
    "index.html": {
      "<!-- BOARD -->": board(),
      "<!-- HOUSE RULES -->": HOUSE_RULES.isApproved ? '<a href="/house-rules">House rules</a>' : "",
      "<!-- LESSONS -->": LESSONS.map(lessonLink).join("\n          "),
    },
    "new.html": {
      "<!-- LEVELS -->": LEVELS.map((word, i) => levelChoice(word, i + 1, i + 1 === USUAL_LEVEL)).join("\n          "),
      "<!-- LENGTHS -->": LENGTHS.map((length) => lengthChoice(length, length === USUAL_LENGTH)).join("\n          "),
    },
    "house-rules.html": { "<!-- CONTACT -->": `<a href="mailto:${escape(HOUSE_RULES.contact)}">${escape(HOUSE_RULES.contact)}</a>` },
    "your-dice.html": {
      // Node has taken the types out, so they run in a browser as they are.
      "/* COUNTING ROLLS */": [rollsIn, tallyOf, chanceOf].join("\n"),
    },
  };
  let page = readFileSync(templateFile, "utf8");
  for (const [marker, content] of Object.entries({ ...shared, ...own[path.basename(templateFile)] })) {
    if (!page.includes(marker)) throw new Error(`${templateFile} has no place for ${marker}`);
    page = page.replace(marker, () => content);
  }
  return page;
}

function readShared(templateFile, name) {
  return readFileSync(path.join(path.dirname(templateFile), name), "utf8").trim().replaceAll("\n", "\n    ").replaceAll(/^ +$/gm, "");
}

/** The numbers in the addresses are the ones the game reads (app/src/play.ts). */
function levelChoice(word, level, isUsual) {
  return `<label><input type="radio" name="level" value="${level}" aria-label="${level}, ${escape(word)}"${isUsual ? " checked" : ""}><span>${level}</span></label>`;
}

function lengthChoice(length, isUsual) {
  return `<label><input type="radio" name="length" value="${length}"${isUsual ? " checked" : ""}><span>${length}</span></label>`;
}

function lessonLink({ id, title, summary }) {
  return `<li><a href="/board?mode=learn&amp;lesson=${id}"><b>${escape(title)}</b><small>${escape(summary)}</small></a></li>`;
}

function escape(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

// ------------------------------------------------------------------
// Themes
// ------------------------------------------------------------------

function variables(theme) {
  const colors = Object.entries(SLOTS).map(([slot, name]) => `--${name}: ${theme[slot]};`);
  // The page is the color of the felt, dark enough for its light text and for links in the accent color.
  return [`--page: ${darkenFor(theme.accent, darkenFor(INK, theme.board, 11), 4.6)};`, ...colors].join(" ");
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

/**
 * The first turns of a game, as the engine at its best plays them, with one checker hit. The points are White's for both
 * players, so Black's numbers go up. "bar" is where a checker comes from after a hit.
 */
const TURNS = [
  { side: "light", dice: [3, 1], moves: [[8, 5], [6, 5]] },
  { side: "dark", dice: [5, 3], moves: [[17, 22], [19, 22]] },
  { side: "light", dice: [5, 3], moves: [[13, 8], [24, 21]] },
  { side: "dark", dice: [4, 2], moves: [[17, 21], [19, 21]] },
  { side: "light", dice: [6, 5], moves: [["bar", 20], [20, 14]] },
  { side: "dark", dice: [4, 3], moves: [[12, 16], [12, 15]] },
  { side: "light", dice: [4, 2], moves: [[8, 4], [6, 4]] },
  { side: "dark", dice: [3, 3], moves: [[12, 15], [15, 18], [15, 18], [16, 19]] },
];
// In seconds: a look at the dice, a checker on its way, a short rest after it, and a longer one after the turn.
const TIMES = { look: 0.8, move: 0.55, rest: 0.1, turn: 0.55 };

/** The board plays these turns once and keeps the last position, which is all that shows where motion isn't wanted. */
function board() {
  const { checkers, rolls, length } = playTurns();
  const percent = (time) => `${((100 * time) / length).toFixed(2)}%`;
  const rules = [];
  const animate = (name, frames) => {
    rules.push(`@keyframes ${name} { ${frames} }`, `.board .${name} { animation: ${name} ${length.toFixed(2)}s linear both; }`);
    return ` class="${name}"`;
  };

  // Those that move last are drawn last, on top of the others.
  const drawn = checkers.sort((a, b) => a.trips.length - b.trips.length || (a.trips.at(-1)?.end ?? 0) - (b.trips.at(-1)?.end ?? 0)).map(({ side, place, trips }, i) => {
    const end = spotOf(place);
    const shift = (at) => `transform: translate(${spotOf(at)[0] - end[0]}px, ${spotOf(at)[1] - end[1]}px)`;
    const frames = trips.map(({ start, end: stop, from, to }) => `${percent(start)} { ${shift(from)}; animation-timing-function: cubic-bezier(.3, .7, .2, 1); } ${percent(stop)} { ${shift(to)}; }`);
    return checker(end, side, trips.length > 0 ? animate(`c${i}`, `0% { ${shift(trips[0].from)}; } ${frames.join(" ")}`) : "");
  });
  const dice = rolls.map(({ side, dice: [first, second], start, end }, i) => {
    const isLast = i === rolls.length - 1;
    const middle = EDGE + 3 * POINT + (side === "light" ? 6 * POINT + BAR : 0);
    const shown = `${percent(start)} { opacity: 1; } ${isLast ? "100%" : percent(end - 0.01)} { opacity: 1; }`;
    const frames = `${i > 0 ? `0%, ${percent(start - 0.01)} { opacity: 0; } ` : ""}${shown}${isLast ? "" : ` ${percent(end)}, 100% { opacity: 0; }`}`;
    return `<g${animate(`d${i}`, frames)}${isLast ? "" : ' opacity="0"'}>${die(middle - 38, first)}${die(middle + 38, second)}</g>`;
  });

  const points = Array.from({ length: 24 }, (_, i) => i + 1).map((point) => {
    const x = centerOf(point);
    const [base, tip] = point > 12 ? [EDGE, EDGE + 245] : [HEIGHT - EDGE, HEIGHT - EDGE - 245];
    return `<path fill="var(--${point % 2 === 0 ? "dark" : "light"}-points)" d="M${x - POINT / 2 + 2} ${base}h${POINT - 4}L${x} ${tip}z"/>`;
  });
  const half = 6 * POINT;
  const inner = HEIGHT - 2 * EDGE;
  return `<svg class="board" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="A backgammon board, on which the first turns of a game are played.">
        <style>@media (prefers-reduced-motion: no-preference) {
          ${rules.join("\n          ")}
        }</style>
        <path fill="var(--frame)" d="M0 0h${WIDTH}v${HEIGHT}H0z"/>
        <g fill="var(--board)" stroke="var(--accent)" stroke-width="2"><rect x="${EDGE}" y="${EDGE}" width="${half}" height="${inner}"/><rect x="${EDGE + half + BAR}" y="${EDGE}" width="${half}" height="${inner}"/></g>
        ${points.join("")}
        ${dice.join("")}
        ${drawn.join("\n        ")}
      </svg>`;
}

/** Follows every checker through the turns: where it ends, and its trips there with their times. */
function playTurns() {
  const start = { light: { 24: 2, 13: 5, 8: 3, 6: 5 }, dark: { 1: 2, 12: 5, 17: 3, 19: 5 } };
  const checkers = Object.entries(start).flatMap(([side, position]) =>
    Object.entries(position).flatMap(([point, count]) => Array.from({ length: count }, (_, level) => ({ side, place: [Number(point), level], trips: [] }))));
  const on = (point) => checkers.filter(({ place }) => place[0] === point);
  const send = (checker, point, from, to) => {
    const place = [point, on(point).length];
    checker.trips.push({ start: from, end: to, from: checker.place, to: place });
    checker.place = place;
  };

  let time = 0;
  const rolls = TURNS.map(({ side, dice, moves }) => {
    const begin = time;
    time += TIMES.look;
    for (const [from, to] of moves) {
      const mover = on(from).filter((checker) => checker.side === side).sort((a, b) => b.place[1] - a.place[1])[0];
      const others = on(to).filter((checker) => checker.side !== side);
      if (!mover || others.length > 1) throw new Error(`The home page's board can't play ${from}/${to} for ${side}`);
      const arrival = time + TIMES.move;
      for (const hit of others) send(hit, "bar", arrival - 0.1, arrival + 0.35);
      send(mover, to, time, arrival);
      time = arrival + TIMES.rest;
    }
    time += TIMES.turn;
    return { side, dice, start: begin, end: time };
  });
  return { checkers, rolls, length: time };
}

function centerOf(point) {
  const column = point > 12 ? point - 13 : 12 - point;
  return EDGE + (column + 0.5) * POINT + (column >= 6 ? BAR : 0);
}

function spotOf([point, level]) {
  if (point === "bar") return [WIDTH / 2, HEIGHT / 2];
  const fromEdge = EDGE + RADIUS + 2 + level * (2 * RADIUS + 1);
  return [centerOf(point), point > 12 ? fromEdge : HEIGHT - fromEdge];
}

function checker([x, y], side, animation) {
  const ring = side === "light" ? "rgb(0 0 0 / .28)" : "rgb(255 255 255 / .3)";
  return `<g${animation}><circle cx="${x}" cy="${y}" r="${RADIUS}" fill="var(--${side})" stroke="rgb(0 0 0 / .55)" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${RADIUS * 0.62}" fill="none" stroke="${ring}" stroke-width="2"/></g>`;
}

/** Where a die has its pips, counted from its middle. */
const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, 1], [-1, 1], [1, -1]],
  5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]],
  6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]],
};

function die(x, value) {
  const y = HEIGHT / 2;
  return `<rect x="${x - 29}" y="${y - 29}" width="58" height="58" rx="11" fill="#F7F0E0" stroke="#5D3820" stroke-width="2"/>${PIPS[value].map(([dx, dy]) => `<circle cx="${x + 15 * dx}" cy="${y + 15 * dy}" r="5.5" fill="#28272A"/>`).join("")}`;
}
