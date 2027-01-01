import { expect, test } from "vitest";
import { Match } from "../../server/src/match";
import { createRecord, type GameEvent } from "../../server/src/record";
import { BackgammonGame, opponentOf } from "../../server/src/rules";
import { copyFrom } from "../src/import";
import { timelineOf } from "../src/timeline";
import { gamesIn, levelOfOldName, unfinishedMatchIn } from "../src/unity-games";

/** Numbers that look random but are the same every time. */
function randomizer(seed: number): (below: number) => number {
  return (below) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
}

/** Plays a game and writes it down as Unity does, with moves that were taken back. Stops after some turns. */
function play(seed: number, turns: number): { game: BackgammonGame; events: GameEvent[] } {
  const random = randomizer(seed);
  const game = new BackgammonGame(() => random(6) + 1);
  const events: GameEvent[] = [];
  const note = () => { const all = game.getEvents()!; for (const event of all.slice(seen)) events.push({ ...event, ...(event.type === 0 && { a: Math.max(event.a, event.b), b: Math.min(event.a, event.b) }) }); seen = all.length; };
  let seen = 0;
  note();
  for (let turn = 0; turn < turns && game.turnPhase !== "game_over"; turn++) {
    const player = game.turn;
    if (game.turnPhase === "roll") {
      if (turn === 6 && game.cubeEnabled) { game.offerDouble(player); game.respondDouble(opponentOf(player), true); }
      const { autoEnded } = game.rollDice(player);
      note();
      if (autoEnded) continue;
    }
    while (game.turnPhase === "move" && game.getLegalMoves().length > 0) {
      const moves = game.getLegalMoves();
      const other = moves[random(moves.length)];
      events.push({ type: 1, player: player === "white" ? 0 : 1, a: other.from, b: other.to, die: 1 }, { type: 2 as never, player: player === "white" ? 0 : 1, a: 0, b: 0, die: 0 });
      game.makeMove(player, moves[0].from, moves[0].to);
      note();
      // The last turn stays unfinished.
      if (turn === turns - 1) return { game, events };
    }
    if (game.turnPhase === "move") { game.endTurn(player); note(); }
  }
  return { game, events };
}

const unityMatch = (events: GameEvent[], more = {}) => JSON.stringify({ mode: 0, difficulty: 2, matchLength: 5, whiteScore: 1, blackScore: 2, gameNumber: 3, isCrawfordGame: false, crawfordPlayed: false, cubeEnabled: true, events, ...more });

test.each([1, 2, 3, 4, 5, 6, 7, 8])("goes on with an unfinished match where it was (%i)", (seed) => {
  const { game, events } = play(seed, 5 + 6 * seed);
  const saved = unfinishedMatchIn(new Map([["obg_saved_match", unityMatch(events)]]))!;
  const restored = BackgammonGame.restore(saved.game);
  const essence = ({ dice, remainingDice, ...rest }: ReturnType<BackgammonGame["serialize"]>) => ({ ...rest, dice: [...dice].sort(), remainingDice: [...remainingDice].sort() });
  expect(essence(restored.serialize())).toEqual(essence(game.serialize()));
  expect([saved.level, Match.restore(saved.match).save()]).toEqual([3, { length: 5, whiteScore: 1, blackScore: 2, gameNumber: 3, isCrawfordGame: false, crawfordPlayed: false }]);
});

test("leaves out what can't be played on", () => {
  const { events } = play(1, 9);
  for (const text of ["", "{", "null", unityMatch([]), unityMatch(events, { matchLength: 4 }), unityMatch(events, { whiteScore: 5 }), unityMatch([events[0], events[0]])]) {
    expect(unfinishedMatchIn(new Map([["obg_saved_match", text]]))).toBeNull();
  }
  expect(unfinishedMatchIn(new Map())).toBeNull();
});

test("finished games can be replayed, and old names become levels", () => {
  const { game, events } = play(3, 1000);
  const record = { ...createRecord([], game.getGameOverResult()!, new Match(3).save(), { whiteName: "You", blackName: "Odette" }, true, 5_000_000), opponentDetail: "", endedBy: "", dice: { hash: "", secret: "" }, events };
  const save = new Map([["obg_game_ids", "4,7,9"], ["obg_game_4", JSON.stringify(record)], ["obg_game_7", "damaged"], ["obg_game_9", JSON.stringify({ ...record, finishedAt: 6000, blackName: "Computer", opponentDetail: "level 5" })]]);
  const games = gamesIn(save);
  expect(games.map(({ finishedAt, blackName, opponentDetail }) => [finishedAt, blackName, opponentDetail])).toEqual([[6000, "Computer", "level 5"], [5000, "Computer", "level 3"]]);
  expect("dice" in games[0] || "endedBy" in games[0]).toBe(false);
  const { points, whiteOff, blackOff } = game;
  expect(timelineOf(games[0]).at(-1)!.position).toMatchObject({ points, whiteOff, blackOff });
  expect([levelOfOldName("professor"), levelOfOldName("Pip"), levelOfOldName("bob"), levelOfOldName(null)]).toEqual([5, 1, null, null]);
});

test("nothing that was begun here gets lost", () => {
  const storage = (values: Record<string, string>) => { const map = new Map(Object.entries(values)); return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) }; };
  const { game, events } = play(3, 1000);
  const record = createRecord(game.getEvents()!, game.getGameOverResult()!, new Match(3).save(), { whiteName: "White", blackName: "Black" }, true, 5_000_000);
  const save = new Map([["obg_saved_match", unityMatch(play(2, 12).events, { mode: 1 })], ["obg_game_ids", "1,2"], ["obg_game_1", JSON.stringify({ ...record, events })], ["obg_game_2", JSON.stringify({ ...record, finishedAt: 7000, events })]]);

  const { map: fresh, ...empty } = storage({});
  copyFrom(save, empty);
  expect([fresh.get("doublecube.board.match"), fresh.has("doublecube.board.saved"), fresh.has("doublecube.board.earlier")]).toEqual(["Pass and play  \u00b7  1-2", true, false]);

  const { map, ...used } = storage({ "doublecube.board.match": "mine", "doublecube.board.saved": "mine", "doublecube.board.games": JSON.stringify({ games: [{ ...record, finishedAt: 6000 }, record] }) });
  copyFrom(save, used, 4);
  expect([map.get("doublecube.board.match"), map.get("doublecube.board.saved"), map.get("doublecube.board.match.earlier")]).toEqual(["mine", "mine", "Pass and play  \u00b7  1-2"]);
  expect(JSON.parse(map.get("doublecube.board.games")!).games.map(({ finishedAt }: { finishedAt: number }) => finishedAt)).toEqual([7000, 6000, 5000]);
  copyFrom(new Map([["obg_saved_match", "x"]]), used, 5);
  expect(map.get("doublecube.board.match.earlier")).toBe("Pass and play  \u00b7  1-2");
});
