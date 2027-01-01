import type { MatchSummary } from "../../../server/src/protocol";

/** What happened in the player's matches since they were last looked at, apart from the one on screen. */
export function newsBetween(before: MatchSummary[], after: MatchSummary[], current: string | undefined): { joined: MatchSummary[]; yourTurn: MatchSummary[] } {
  const known = (match: MatchSummary) => before.find(({ roomCode }) => roomCode === match.roomCode);
  const others = after.filter((match) => match.status !== "closed" && !match.computerLevel && match.roomCode !== current && known(match));
  const joined = others.filter((match) => known(match)!.status === "waiting" && match.status !== "waiting");
  return { joined, yourTurn: others.filter((match) => !joined.includes(match) && match.isYourTurn && !known(match)!.isYourTurn) };
}
