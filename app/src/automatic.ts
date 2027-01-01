import type { Move } from "../../server/src/protocol";
import { BackgammonGame } from "../../server/src/rules";
import { AUTO_MOVE_KEY, AUTO_ROLL_KEY } from "./settings-keys";

const ROLL_MS = 500;
/** Long enough to see the dice come to rest. */
const FIRST_MOVE_MS = 1000;
const MOVE_MS = 450;
const DONE_MS = 700;

export type Step = "roll" | "done" | Move;
type Storage = Pick<globalThis.Storage, "getItem">;

const isOn = (key: string, storage: Storage) => storage.getItem(key) !== "off";

/** Whether the player whose turn it is may double before rolling. */
export function canDouble(game: BackgammonGame): boolean {
  return game.cubeEnabled && game.turnPhase === "roll" && (game.cubeOwner === "none" || game.cubeOwner === game.turn) && game.doublingCube < 64;
}

/** The next move when the player has no choice: it is the only one, or every way to play the rest ends the same. */
export function forcedMove(game: BackgammonGame): Move | null {
  const moves = game.getLegalMoves();
  if (moves.length < 2) return moves[0] ?? null;
  const seen = new Set<string>();
  let end: string | null = null;
  /** False as soon as a second ending turns up, which is soon when there is a choice. */
  const hasOneEnd = (current: BackgammonGame): boolean => {
    const { points, whiteBar, blackBar, whiteOff, blackOff, remainingDice } = current;
    const position = JSON.stringify([points, whiteBar, blackBar, whiteOff, blackOff]);
    const key = position + [...remainingDice].sort();
    if (seen.has(key)) return true;
    seen.add(key);
    const next = current.getLegalMoves();
    if (next.length === 0) return (end ??= position) === position;
    return next.every(({ from, to }) => {
      const after = BackgammonGame.restore(current.save());
      after.makeMove(after.turn, from, to);
      return hasOneEnd(after);
    });
  };
  return hasOneEnd(game) ? moves[0] : null;
}

interface Turn {
  /** The game while this player may act, or else null. */
  game(): BackgammonGame | null;
  /** How many moves the turn has so far. */
  moveCount(): number;
  /** Whether something is in the way right now, such as an open menu. */
  isInterrupted(): boolean;
  act(step: Step): void;
}

/** Does what needs no decision: rolls when doubling isn't possible, and plays moves that are forced. */
export class Automatic {
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** How many of this turn's moves were made here. */
  private made = 0;
  private isStopped = false;

  constructor(private readonly turn: Turn, private readonly storage: Storage = localStorage) {}

  /** A new roll or game. */
  begin(): void {
    this.made = 0;
    this.isStopped = false;
  }

  /** For the rest of this turn, such as after an undo: otherwise the same move would come right back. */
  stop(): void {
    clearTimeout(this.timer);
    this.isStopped = true;
  }

  /** To be called whenever the position or whose turn it is has changed. Returns whether a forced move comes next. */
  plan(): boolean {
    clearTimeout(this.timer);
    const step = this.next();
    if (!step) return false;
    const ms = step === "roll" ? ROLL_MS : step === "done" ? DONE_MS : this.turn.moveCount() === 0 ? FIRST_MOVE_MS : MOVE_MS;
    this.wait(ms);
    return typeof step === "object";
  }

  private wait(ms: number): void {
    this.timer = setTimeout(() => {
      if (this.turn.isInterrupted()) return this.wait(ROLL_MS);
      const step = this.next();
      if (!step) return;
      if (typeof step === "object") this.made++;
      this.turn.act(step);
    }, ms);
  }

  private next(): Step | null {
    const game = this.turn.game();
    if (!game || game.pendingDouble) return null;
    if (game.turnPhase === "roll") return isOn(AUTO_ROLL_KEY, this.storage) && !canDouble(game) ? "roll" : null;
    if (game.turnPhase !== "move" || this.isStopped || !isOn(AUTO_MOVE_KEY, this.storage)) return null;
    const move = forcedMove(game);
    if (move) return move;
    // A turn with a move of the player's own stays open, so that it can be taken back.
    const count = this.turn.moveCount();
    return count > 0 && count === this.made && game.getLegalMoves().length === 0 ? "done" : null;
  }
}
