import type { PlayerColor } from "../../../server/src/protocol";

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
