import { BLACK_BAR, BLACK_OFF, WHITE_BAR, WHITE_OFF, type Move, type PlayerColor } from "../../../server/src/protocol";
import { BackgammonGame, opponentOf } from "../../../server/src/rules";
import { whyNot } from "./explain";

/**
 * One instruction in a lesson. Places are written with the numbers printed on the board, 24 to 1 the way White travels,
 * plus "bar" and "off". So "24x2 bar" is three checkers, and "8/4 6/4" is two moves.
 */
export interface LessonStep {
  /** Something to read when missing. In "watch", Black does something while the player looks on. */
  kind?: "roll" | "move" | "endTurn" | "double" | "choice" | "watch";
  /** What to do or know, in one plain sentence or two short ones. */
  text: string;
  /** Said once the step is done. */
  praise?: string;
  /** Said after a legal move or an answer that isn't the one asked for. */
  nudge?: string;
  /** Both sides' checkers. Leave these out to carry on from the step before. */
  white?: string;
  black?: string;
  /** The cube is on the board, and Black has just offered a double. Both are only read together with a position. */
  cube?: boolean;
  blackDoubles?: boolean;
  /** Roll and watch: what comes up. Move: already rolled, together with a position. */
  dice?: [number, number];
  /** Move: the play that is asked for, in any order, or every legal play when missing. Watch: what Black plays, if it can. */
  play?: string;
  /** Watch: Black accepts the player's double. */
  blackAccepts?: boolean;
  /** Choice: the two answers, and which one is right. When Black has offered a double, the first accepts it. */
  answers?: [string, string];
  rightAnswer?: number;
  /** Points to draw attention to. */
  marks?: number[];
  /** A route to draw, as the points it passes. */
  arrow?: number[];
}

export interface Lesson { id: string; title: string; summary: string; steps: readonly LessonStep[] }

/** After this many wrong tries, showing the answer is kinder than saying it again. */
const TRIES_BEFORE_HELP = 2;

/** Converts between a point's place in the list and the number printed next to it, in both directions. */
export const printed = (point: number) => 24 - point;

/**
 * Takes a player through one lesson: sets up each step, judges what they do, and says so. What is legal comes from the
 * game's rules. This only decides whether it's what was asked for.
 */
export class LessonRunner {
  index = 0;
  game!: BackgammonGame;
  /** The step's task is done, and the player has yet to go on. */
  isStepDone = false;
  /** The last step is behind us. */
  isFinished = false;
  /** A comment on what just happened. */
  feedback = "";
  isPraise = false;
  private start!: BackgammonGame;
  private wrongTries = 0;

  constructor(readonly lesson: Lesson, index = 0) {
    this.enter(lesson.steps[index] ? index : 0);
  }

  get step(): LessonStep { return this.lesson.steps[this.index]; }
  get needsHelp(): boolean { return this.wrongTries >= TRIES_BEFORE_HELP; }
  /** The player has done something in this step that can be taken back. */
  get canRetry(): boolean { return this.isStepDone || keyOf(this.game) !== keyOf(this.start); }
  get canGoBack(): boolean { return this.canRetry || this.index > 0; }

  // ------------------------------------------------------------------
  // What the player does. Each returns false, changing nothing on the board, when it isn't what was asked for.
  // ------------------------------------------------------------------

  roll(): boolean {
    if (this.isStepDone) return false;
    // Rolling would throw away the chance to double, so say that instead.
    if (this.step.kind === "double") return this.refuse(this.step.nudge!);
    return this.finishIf("roll");
  }

  endTurn(): boolean { return this.finishIf("endTurn"); }
  offerDouble(): boolean { return this.finishIf("double"); }

  choose(answer: number): boolean {
    if (this.isStepDone || this.step.kind !== "choice") return false;
    return answer === this.step.rightAnswer ? this.finishIf("choice") : this.refuse(this.step.nudge!);
  }

  play(moves: Move[]): boolean {
    if (this.isStepDone || this.step.kind !== "move") return false;
    const after = copyOf(this.game);
    for (const { from, to } of moves) {
      if (!after.getLegalMoves().some((move) => move.from === from && move.to === to)) return this.refuse(this.step.nudge ?? whyNot(after, from, to));
      after.makeMove(after.turn, from, to);
    }
    const rest = this.restFrom(after);
    if (!rest) return this.refuse(this.step.nudge!);
    this.game = after;
    this.feedback = "";
    this.wrongTries = 0;
    if (rest.length === 0) this.finish();
    return true;
  }

  /** Says why something that isn't a legal move doesn't work. */
  explain(from: number, to: number): void {
    this.refuse(whyNot(this.game, from, to));
  }

  /** In a "watch" step the dice come first, so that they can be seen before the moves. */
  rollForBlack(): void {
    if (this.step.kind === "watch" && this.step.dice && !this.isStepDone) startBlackTurn(this.game, this.step.dice);
  }

  finishWatching(): void {
    this.finishIf("watch");
  }

  // ------------------------------------------------------------------
  // Getting around
  // ------------------------------------------------------------------

  /** True when finishing this step leads straight into the next, because the board stays as it is. */
  get flowsOn(): boolean {
    const next = this.lesson.steps[this.index + 1];
    return this.step.kind !== undefined && this.step.kind !== "watch" && next !== undefined && next.white === undefined;
  }

  /** Goes on to the next step, which begins as if this one was done even when it's skipped. */
  goOn(): void {
    if (this.index + 1 >= this.lesson.steps.length) {
      this.isFinished = true;
      return;
    }
    // What was said about this step still helps when the next one follows directly.
    const praise = this.isStepDone && this.flowsOn ? this.feedback : "";
    this.enter(this.index + 1);
    this.feedback = praise;
    this.isPraise = true;
  }

  /** Starts this step over, or goes to the one before when there is nothing to start over. */
  back(): void {
    this.enter(this.canRetry || this.index === 0 ? this.index : this.index - 1);
  }

  /** The moves that would complete a "move" step from here. */
  solve(): Move[] | null {
    return this.step.kind === "move" && !this.isStepDone ? this.restFrom(this.game) : null;
  }

  private enter(index: number): void {
    this.index = index;
    this.isStepDone = this.isFinished = this.isPraise = false;
    this.feedback = "";
    this.wrongTries = 0;
    this.start = gameAtStart(this.lesson, index);
    this.game = copyOf(this.start);
  }

  private finishIf(kind: LessonStep["kind"]): boolean {
    if (this.isStepDone || this.step.kind !== kind) return false;
    complete(this.game, this.step);
    this.finish();
    return true;
  }

  private finish(): void {
    this.isStepDone = this.isPraise = true;
    this.feedback = this.step.praise ?? "";
  }

  private refuse(reason: string): false {
    this.wrongTries++;
    this.feedback = reason;
    this.isPraise = false;
    return false;
  }

  /** The moves still missing when the player has got this far, or null when that isn't on the way to what was asked. */
  private restFrom(game: BackgammonGame): Move[] | null {
    if (!this.step.play) return anyPlay(game);
    const target = copyOf(this.start);
    const asked = findPlay(target, this.step.play);
    for (const { from, to } of asked) target.makeMove(target.turn, from, to);
    // Winning clears the dice, so then only the position can tell.
    if (game.turnPhase === "game_over") return keyOf(game) === keyOf(target) ? [] : null;
    const made = this.start.remainingDice.length - game.remainingDice.length;
    return findWay(game, keyOf(target), asked.length - made);
  }
}

// ------------------------------------------------------------------
// Working out positions
// ------------------------------------------------------------------

/** The game as a step begins, played forward from the last position that was written down. */
export function gameAtStart(lesson: Lesson, index: number): BackgammonGame {
  let first = index;
  while (lesson.steps[first].white === undefined) first--;
  const game = readPosition(lesson.steps[first]);
  for (const step of lesson.steps.slice(first, index)) {
    if (step.kind === "watch" && step.dice) startBlackTurn(game, step.dice);
    complete(game, step);
  }
  return game;
}

/** Does what a step asks for. */
function complete(game: BackgammonGame, step: LessonStep): void {
  switch (step.kind) {
    case "roll": return setDice(game, step.dice!);
    case "endTurn": return game.endTurn(game.turn);
    case "double": return void game.offerDouble(game.turn);
    case "choice": {
      if (game.pendingDouble) game.respondDouble(opponentOf(game.turn), step.rightAnswer === 0);
      return;
    }
    case "watch":
      if (step.blackAccepts) game.respondDouble("black", true);
      if (!step.play) return;
  }
  if (step.kind === undefined) return;
  for (const { from, to } of step.play ? findPlay(game, step.play) : anyPlay(game)) game.makeMove(game.turn, from, to);
}

function setDice(game: BackgammonGame, dice: [number, number]): void {
  game.loadState({ dice, remainingDice: dice[0] === dice[1] ? [...dice, ...dice] : dice, turnPhase: "move" });
}

function startBlackTurn(game: BackgammonGame, dice: [number, number]): void {
  game.loadState({ turn: "black" });
  setDice(game, dice);
}

const copyOf = (game: BackgammonGame) => BackgammonGame.restore(game.save());
const keyOf = ({ points, whiteBar, blackBar, whiteOff, blackOff }: BackgammonGame) => [points, whiteBar, blackBar, whiteOff, blackOff].join();

/** The asked-for moves, in an order that works. */
function findPlay(game: BackgammonGame, play: string): Move[] {
  const found = inOrder(game, readPlay(play, game.turn));
  if (!found) throw new Error(`"${play}" isn't legal here.`);
  return found;
}

function inOrder(game: BackgammonGame, missing: Move[]): Move[] | null {
  if (missing.length === 0) return [];
  for (const move of game.getLegalMoves()) {
    const i = missing.findIndex(({ from, to }) => from === move.from && to === move.to);
    if (i < 0) continue;
    const rest = inOrder(afterMove(game, move), missing.filter((_, other) => other !== i));
    if (rest) return [move, ...rest];
  }
  return null;
}

function anyPlay(game: BackgammonGame): Move[] {
  const [move] = game.getLegalMoves();
  return move ? [move, ...anyPlay(afterMove(game, move))] : [];
}

function findWay(game: BackgammonGame, position: string, moves: number): Move[] | null {
  if (moves >= 0 && keyOf(game) === position) return [];
  if (moves <= 0) return null;
  for (const move of game.getLegalMoves()) {
    const rest = findWay(afterMove(game, move), position, moves - 1);
    if (rest) return [move, ...rest];
  }
  return null;
}

function afterMove(game: BackgammonGame, { from, to }: Move): BackgammonGame {
  const next = copyOf(game);
  next.makeMove(next.turn, from, to);
  return next;
}

// ------------------------------------------------------------------
// Reading what is written in lessons
// ------------------------------------------------------------------

function readPosition(step: LessonStep): BackgammonGame {
  const game = new BackgammonGame(undefined, true, step.cube ?? false);
  game.points.fill(0);
  place(game, step.white!, "white");
  place(game, step.black!, "black");
  game.loadState({ turn: step.blackDoubles ? "black" : "white", turnPhase: "roll" });
  if (step.blackDoubles) game.offerDouble("black");
  else if (step.kind === "move" && step.dice) setDice(game, step.dice);
  return game;
}

function place(game: BackgammonGame, checkers: string, color: PlayerColor): void {
  for (const part of checkers.split(" ")) {
    const [where, times = "1"] = part.split("x");
    const count = Number(times);
    if (where === "bar") game[`${color}Bar`] += count;
    else if (where === "off") game[`${color}Off`] += count;
    else {
      const point = readPlace(where, color, "from");
      if (game.points[point] !== 0) throw new Error(`The ${where}-point is used twice.`);
      game.points[point] = color === "white" ? count : -count;
    }
  }
}

function readPlay(play: string, color: PlayerColor): Move[] {
  return play.split(" ").map((part) => {
    const [from, to] = part.split("/");
    return { from: readPlace(from, color, "from"), to: readPlace(to, color, "to") };
  });
}

function readPlace(place: string, color: PlayerColor, end: "from" | "to"): number {
  if (place === (end === "from" ? "bar" : "off")) return end === "from" ? (color === "white" ? WHITE_BAR : BLACK_BAR) : color === "white" ? WHITE_OFF : BLACK_OFF;
  const number = Number(place);
  if (!Number.isInteger(number) || number < 1 || number > 24) throw new Error(`There is no place called ${place}.`);
  return printed(number);
}
