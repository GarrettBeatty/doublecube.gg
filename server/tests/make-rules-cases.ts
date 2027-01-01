// Writes shared/rules-cases.json from the server's rules: npm run make-rules-cases
// Do this only after a deliberate change to the rules. Then the game's tests show whether it agrees.
import { mkdirSync, writeFileSync } from "node:fs";
import { Match } from "../src/match.js";
import type { MatchLength, PlayerColor, SerializedBoardState } from "../src/protocol.js";
import { MatchRoom } from "../src/room.js";
import { BackgammonGame } from "../src/rules.js";
import { boardText, countWays, fromText, legalMoves, parseMove, type GameCase, type MatchCase, type PositionCase, type RecordCase, type RulesCases, type WinCase } from "./rules-cases.js";
import { diceOf, hashOf } from "../src/dice.js";

const COLORS: PlayerColor[] = ["white", "black"];

/** The same numbers every time, so that the file only changes when the rules do. */
let seed = 20261231;
function random(below: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % below;
}
const pick = <T>(items: readonly T[]): T => items[random(items.length)];
const die = () => random(6) + 1;

/** Checkers anywhere within reach of the rules being tested, not only where good play would put them. */
function randomPosition(kind: "middle" | "blocked" | "bearing off" | "last few"): string {
  const points = new Array<number>(24).fill(0);
  const [bar, off] = [[0, 0], [0, 0]];
  const total = kind === "last few" ? 1 + random(4) : 15;
  const bothHome = kind === "bearing off" || kind === "last few";
  for (const side of random(2) ? [0, 1] : [1, 0]) {
    const sign = side === 0 ? 1 : -1;
    off[side] = bothHome && kind === "bearing off" ? random(13) : 15 - total;
    let left = 15 - off[side];
    if (kind !== "last few" && !(bothHome && random(3)) && random(3) === 0) left -= bar[side] = 1 + random(Math.min(2, left));
    while (left > 0) {
      const fromHome = bothHome ? random(6) : random(24);
      const point = side === 0 ? 23 - fromHome : fromHome;
      if (points[point] * sign < 0) continue;
      // Made points are what blocks the other side.
      const count = Math.min(left, kind === "blocked" ? 2 : 1 + random(3));
      points[point] += sign * count;
      left -= count;
    }
  }
  return [...points, ...bar, ...off].join(",");
}

function positionCase(kind: Parameters<typeof randomPosition>[0]): PositionCase {
  const [position, turn, dice] = [randomPosition(kind), pick(COLORS), [die(), die()]];
  const game = fromText(position, turn, dice.join(","));
  return { position, turn, dice: dice.join(","), moves: legalMoves(game), waysToPlay: dice[0] === dice[1] ? 0 : countWays(game) };
}

function gameCase(): GameCase {
  const game = new BackgammonGame(die, true);
  game.turn = pick(COLORS);
  const steps: string[] = [];
  for (;;) {
    const { turn } = game;
    const { dice, autoEnded } = game.rollDice(turn);
    if (autoEnded) steps.push(`${turn} ${dice.join(",")}: `);
    while (!autoEnded && game.turnPhase === "move") {
      const moves = legalMoves(game);
      if (!moves) {
        game.endTurn(turn);
        break;
      }
      const move = pick(moves.split(" "));
      steps.push(`${turn} ${dice.join(",")}: ${moves} > ${move}`);
      game.makeMove(turn, ...parseMove(move));
    }
    const result = game.getGameOverResult();
    if (result) return { steps, end: boardText(game), winner: result.winner, winType: result.winType };
  }
}

function winCase(): WinCase {
  const turn = pick(COLORS);
  const [winner, loser] = turn === "white" ? [0, 1] : [1, 0];
  const points = new Array<number>(24).fill(0);
  const [bar, off] = [[0, 0], [0, 0]];
  off[winner] = 14;
  const last = turn === "white" ? 23 : 0;
  points[last] = turn === "white" ? 1 : -1;
  off[loser] = random(3) ? 0 : 1 + random(14);
  let left = 15 - off[loser];
  if (random(4) === 0) left -= bar[loser] = 1;
  const reach = pick([6, 18, 24]); // At home, out of the winner's home, or anywhere
  while (left > 0) {
    const fromHome = random(reach);
    const point = turn === "white" ? fromHome : 23 - fromHome;
    if (point === last) continue;
    points[point] += turn === "white" ? -1 : 1;
    left--;
  }
  const position = [...points, ...bar, ...off].join(",");
  const [dice, cube] = [`${die()},${die()}`, 2 ** random(7)];
  const move = turn === "white" ? "23-24" : "0--1";
  const { gameOver } = fromText(position, turn, dice, cube).makeMove(turn, ...parseMove(move));
  return { position, turn, dice, move, cube, winType: gameOver!.winType, points: gameOver!.pointsAwarded };
}

function matchCase(): MatchCase {
  const match = new Match(pick([1, 3, 5, 7] as const));
  const steps: string[] = [];
  while (!match.isOver) {
    const [winner, pointsAwarded] = [pick(COLORS), pick([1, 1, 1, 2, 2, 3, 4])];
    match.recordResult({ winner, pointsAwarded });
    if (!match.isOver) match.startNextGame();
    steps.push(`${winner} ${pointsAwarded}: ${[match.whiteScore, match.blackScore, match.isOver, match.isCrawfordGame, match.isCubeInPlay].join(",")}`);
  }
  return { length: match.length, steps };
}

/** Two people who play, double, take back moves and sometimes resign at random, through the same room as real matches. */
function recordCases(length: MatchLength): RecordCase[] {
  const found: RecordCase[] = [];
  let position = "";
  let state: SerializedBoardState | undefined;
  const room = MatchRoom.create("ABC234", "Ann", length, 0, {
    rollDie: die,
    send: (_, message) => {
      if ("state" in message) [state, position] = [message.state, boardText(message.state)];
      if (message.type === "game_over") found.at(-1)!.end = position;
    },
    keepGame: ({ record }) => found.push({ record, end: "" }),
  });
  room.connect(0);
  room.join("Bob", 0);
  room.connect(1);
  for (let now = 1_798_761_600_000; ; now += 5000) {
    const { turn, turnPhase, legalMoves } = state!;
    const [mover, waiting] = turn === "white" ? ([0, 1] as const) : ([1, 0] as const);
    if (turnPhase === "game_over") {
      if (room.summary(room.hostGrant().seatToken)!.status === "finished") return found;
      room.act(0, { type: "next_game" }, now);
      room.act(1, { type: "next_game" }, now);
    } else if (state!.resignOffer) room.act(state!.resignOffer.by === "white" ? 1 : 0, { type: "respond_resign", accept: random(2) === 0 }, now);
    else if (turnPhase !== "double_response" && random(900) === 0) {
      room.act(pick([0, 1] as const), { type: "resign", winType: pick(["normal", "gammon", "backgammon"] as const) }, now);
    }
    else if (turnPhase === "double_response") room.act(waiting, { type: "respond_double", accept: random(3) > 0 }, now);
    else if (turnPhase === "roll") {
      const { cubeEnabled, cubeOwner, doublingCube } = state!;
      const mayDouble = cubeEnabled && doublingCube < 64 && (cubeOwner === "none" || cubeOwner === turn);
      room.act(mover, { type: mayDouble && random(12) === 0 ? "offer_double" : "roll_dice" }, now);
    } else if (random(10) === 0) room.act(mover, { type: "undo_turn" }, now);
    else if (legalMoves.length > 0) room.act(mover, { type: "make_move", ...pick(legalMoves) }, now);
    else room.act(mover, { type: "end_turn" }, now);
  }
}

const many = <T>(count: number, make: () => T): T[] => Array.from({ length: count }, make);
const cases: RulesCases = {
  positions: (["middle", "blocked", "bearing off", "last few"] as const).flatMap((kind) => many(750, () => positionCase(kind))),
  games: many(20, gameCase),
  wins: many(200, winCase),
  matches: many(60, matchCase),
  records: ([1, 3, 5, 7] as const).flatMap(recordCases),
};

// One case on each line, which keeps changes readable.
const sections = Object.entries(cases).map(([name, list]) => `"${name}": [\n${list.map((item: unknown) => JSON.stringify(item)).join(",\n")}\n]`);
const folder = new URL("../../shared/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("rules-cases.json", folder), `{\n${sections.join(",\n")}\n}\n`);
// The dice of a few made-up games, for DiceProof.cs.
const diceCases = ["", "0123456789abcdef".repeat(2)].flatMap((blackSeed) =>
  ["first", "second", "third"].map((name) => {
    const proof = { secret: hashOf(name), whiteSeed: "f0".repeat(16), blackSeed };
    const all = diceOf(proof);
    return { proof: { hash: hashOf(proof.secret), ...proof }, dice: Array.from({ length: 200 }, () => all.next().value).join("") };
  }),
);
writeFileSync(new URL("dice-cases.json", folder), `[\n${diceCases.map((item) => JSON.stringify(item)).join(",\n")}\n]\n`);
console.log(sections.map((text) => `${text.slice(0, text.indexOf(":"))} ${text.split("\n").length - 2}`).join(", "));
