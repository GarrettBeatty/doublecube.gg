import { BLACK_BAR, BLACK_OFF, WHITE_BAR, WHITE_OFF, type Move, type PlayerColor } from "../../../server/src/protocol";
import { BackgammonGame } from "../../../server/src/rules";
import { pathsFrom } from "../paths";

/**
 * Writes plays the way backgammon books do, with points numbered from the mover's side: "13/7, 8/7", "bar/22",
 * "6/off(2)". A star marks a hit.
 */
export function describePlay(moves: { from: number; to: number; hits: boolean }[], player: PlayerColor): string {
  const numberOf = (point: number) => (player === "white" ? 24 - point : point + 1);
  // Joins the steps of one checker, unless it hits something along the way.
  const legs: { from: number; to: number; hits: boolean }[] = [];
  for (const move of moves) {
    const [from, to] = [numberOf(move.from), numberOf(move.to)];
    const earlier = legs.find((leg) => leg.to === from && !leg.hits);
    if (earlier) Object.assign(earlier, { to, hits: move.hits });
    else legs.push({ from, to, hits: move.hits });
  }
  legs.sort((a, b) => b.from - a.from || b.to - a.to);

  const groups = new Map<string, { count: number; hits: boolean }>();
  for (const { from, to, hits } of legs) {
    const text = `${from === 25 ? "bar" : from}/${to === 0 ? "off" : to}`;
    const group = groups.get(text) ?? { count: 0, hits: false };
    groups.set(text, { count: group.count + 1, hits: group.hits || hits });
  }
  return [...groups].map(([text, { count, hits }]) => text + (hits ? "*" : "") + (count > 1 ? `(${count})` : "")).join(", ");
}

/**
 * Parses standard backgammon notation (e.g. "24/13", "24/18* 13/8", "13/11(2) 6/4(2)", "bar/22 6/off")
 * into legal Move steps for the given game position, or null if it can't be played.
 */
export function resolveNotation(notation: string, game: BackgammonGame): Move[] | null {
  const clean = notation.replace(/[*,]/g, " ").trim();
  if (!clean || /^no move$/i.test(clean)) return [];
  const clone = BackgammonGame.restore(game.save());
  const player = clone.turn;

  const toIndex = (token: string, isFrom: boolean): number | null => {
    const lower = token.toLowerCase();
    if (lower === "bar") return player === "white" ? WHITE_BAR : BLACK_BAR;
    if (lower === "off") return player === "white" ? WHITE_OFF : BLACK_OFF;
    const n = Number(lower);
    if (!Number.isInteger(n) || n < 1 || n > 24) return isFrom ? null : null;
    return player === "white" ? 24 - n : n - 1;
  };

  const result: Move[] = [];
  for (const raw of clean.split(/\s+/)) {
    const repMatch = /\((\d+)\)$/.exec(raw);
    const repeat = repMatch ? Number(repMatch[1]) : 1;
    const pathPart = repMatch ? raw.slice(0, repMatch.index) : raw;
    const stops = pathPart.split("/");
    if (stops.length < 2) return null;

    for (let r = 0; r < repeat; r++) {
      for (let i = 0; i < stops.length - 1; i++) {
        const fromIdx = toIndex(stops[i], true);
        const toIdx = toIndex(stops[i + 1], false);
        if (fromIdx === null || toIdx === null) return null;
        const steps = pathsFrom(clone, fromIdx).get(toIdx);
        if (!steps || steps.length === 0) return null;
        for (const step of steps) {
          clone.makeMove(player, step.from, step.to);
          result.push(step);
        }
      }
    }
  }
  return result;
}
