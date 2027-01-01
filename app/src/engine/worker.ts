import type { SavedMatch } from "../../../server/src/match";
import type { Move, PlayerColor, WinType } from "../../../server/src/protocol";
import brainFile from "../../data/brain.bytes?url";
import { judgePlay, judgePuzzle } from "../puzzle/judge";
import { Analyst } from "./analyst";
import type { Position } from "./cells";
import { adviseCube } from "./cube";
import { Brain } from "./network";
import { Opponent } from "./opponent";
import { reviewGame } from "./review";

export interface Details { level?: number; winType?: WinType; me?: PlayerColor; played?: Move[] }

const loading = fetch(new URL(brainFile, self.location.href)).then(async (response) => {
  if (!response.ok) throw new Error(`The engine's file answered ${response.status}`);
  return new Analyst(new Brain(await response.arrayBuffer()));
});

const answers = {
  moves: (analyst: Analyst, position: Position, match: SavedMatch, { level }: Details) => new Opponent(level!, analyst).chooseMoves(position, match),
  offersDouble: (analyst: Analyst, position: Position, match: SavedMatch, { level }: Details) => new Opponent(level!, analyst).offersDouble(position, match),
  takesDouble: (analyst: Analyst, position: Position, match: SavedMatch, { level }: Details) => new Opponent(level!, analyst).takesDouble(position, match),
  acceptsResign: (analyst: Analyst, position: Position, match: SavedMatch, { level, winType, me }: Details) => new Opponent(level!, analyst).acceptsResign(position, match, winType!, me!),
  bestPlay: (analyst: Analyst, position: Position, match: SavedMatch) => analyst.rankPlays(position, match, 2)[0],
  position: (analyst: Analyst, position: Position, match: SavedMatch) => {
    const chances = analyst.judge(position, match, 2);
    return { chances, advice: adviseCube(position, match, chances) };
  },
  play: (analyst: Analyst, position: Position, match: SavedMatch, { played }: Details) => judgePlay(analyst, position, match, played),
  puzzle: (analyst: Analyst, position: Position, _: SavedMatch, { played }: Details) => judgePuzzle(analyst, position, played),
};
export type Answers = typeof answers;

addEventListener("message", async ({ data: { id, question, position, match, details, record, players } }) => {
  try {
    if (question === "review") {
      const answer = reviewGame(record, players, await loading, (progress) => postMessage({ id, progress }));
      return postMessage({ id, answer });
    }
    postMessage({ id, answer: answers[question as keyof Answers](await loading, position, match, details) });
  } catch (error) {
    postMessage({ id, problem: String(error) });
  }
});
