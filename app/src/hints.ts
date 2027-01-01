import type { SavedMatch } from "../../server/src/match";
import { BackgammonGame, canDouble } from "../../server/src/rules";
import { describePlay } from "./engine/notation";
import { think } from "./engine/think";
import { withHits, type PlayedMove } from "./paths";
import { percent } from "./screen";

/** What the engine would do here at full strength, and how the player stands. */
export async function hintFor(game: BackgammonGame, match: SavedMatch): Promise<{ text: string; steps: PlayedMove[] }> {
  if (game.turnPhase === "move") {
    const best = await think("bestPlay", game, match);
    const steps = withHits(game, best.moves);
    return { text: `Best: ${describePlay(steps, game.turn)}. ${percent(best.chances.win)} to win.`, steps };
  }
  const { chances, advice } = await think("position", game, match);
  const text = !canDouble(game) ? "Roll the dice"
    : advice.isTooGood ? "Don't double, play on for a gammon"
    : !advice.shouldDouble ? "Don't double yet"
    : advice.shouldTake ? "Double, and expect them to take"
    : "Double, they should drop";
  return { text: `${text}. ${percent(chances.win)} to win.`, steps: [] };
}

/** For the player who has been doubled. */
export async function adviseOnDouble(game: BackgammonGame, match: SavedMatch): Promise<string> {
  const { chances, advice } = await think("position", game, match);
  return `${advice.shouldTake ? "Take" : "Drop"}: you'd win ${percent(1 - chances.win)} of games from here.`;
}
