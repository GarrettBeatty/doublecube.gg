import { expect, test } from "vitest";
import type { SavedMatch } from "../../server/src/match";
import { BackgammonGame } from "../../server/src/rules";
import { Opponent } from "../../server/src/engine/opponent";
import { createRecord } from "../../server/src/record";
import { timelineOf } from "../src/timeline";
import { newAnalyst } from "./engine-cases";

const analyst = newAnalyst();

test.each([1, 2, 3, 4, 5])("level %i plays whole games by the rules", (level) => {
  const opponent = new Opponent(level, analyst);
  const match: SavedMatch = { length: 5, whiteScore: 0, blackScore: 0, gameNumber: 1, isCrawfordGame: false, crawfordPlayed: false };
  for (let n = 0; n < (level === 5 ? 1 : 15); n++) {
    const game = new BackgammonGame();
    for (let turn = 0; turn < 600 && game.turnPhase !== "game_over"; turn++) {
      const player = game.turn;
      if (game.turnPhase === "roll" && game.rollDice(player).autoEnded) continue;
      for (const { from, to } of opponent.chooseMoves(game.serialize(), match)) game.makeMove(player, from, to);
      if (game.getGameOverResult()) break;
      game.endTurn(player); // Fails when a die is left that could be played.
    }
    expect(game.turnPhase).toBe("game_over");

    // Its recording leads to the same end.
    const record = createRecord(game.getEvents()!, game.getGameOverResult()!, match, { whiteName: "White", blackName: "Black" }, true, 0);
    const { position } = timelineOf(record).at(-1)!;
    const { points, whiteBar, blackBar, whiteOff, blackOff } = game;
    expect(position).toMatchObject({ points, whiteBar, blackBar, whiteOff, blackOff });
  }
}, 120_000);
