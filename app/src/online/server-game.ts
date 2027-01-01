import type { GameAction, Move, PlayerColor, ResignOffer, SerializedBoardState } from "../../../server/src/protocol";
import { BackgammonGame } from "../../../server/src/rules";
import { isOff, undoLast, type PlayedMove } from "../paths";

export interface Turn { player: PlayerColor; moves: PlayedMove[] }

/**
 * A game that runs on the server. The player's own moves show here at once, without waiting for the answer. The server
 * decides all the same: when it has caught up and sees something else, or refuses, its position counts.
 */
export class ServerGame {
  game = new BackgammonGame();
  resignOffer: ResignOffer | null = null;
  /** This turn's moves so far, as far as they are known, and the turn before it. */
  moves: PlayedMove[] = [];
  lastTurn: Turn | null = null;
  private confirmed!: SerializedBoardState;
  /** How many of this player's actions the server hasn't answered yet. */
  private unanswered = 0;
  /** Whether the turn had begun before this device saw it, so that single moves can't be taken back. */
  private isPartial = false;

  /** @param me Null for someone who only watches. */
  constructor(readonly me: PlayerColor | null, private readonly send: (action: GameAction) => boolean) {}

  /** Starts over from what the server says: at the start of a game, and after every reconnect. */
  load(state: SerializedBoardState, isNewGame = false): void {
    this.unanswered = 0;
    if (isNewGame || !this.confirmed || state.turn !== this.confirmed.turn) this.lastTurn = null;
    this.moves = [];
    this.isPartial = state.turnPhase === "move" && state.remainingDice.length < (state.dice[0] === state.dice[1] ? 4 : 2);
    this.take(state);
  }

  /** @param event What happened, such as "white_moved". Returns false while there's nothing new to show. */
  update(state: SerializedBoardState, event = "", move?: Move): boolean {
    const [, color, action] = /^(white|black)_(\w+)$/.exec(event) ?? [];
    const actor = (color ?? state.turn) as PlayerColor;
    if (actor === this.me && this.unanswered > 0) {
      this.unanswered--;
      this.confirmed = state;
      if (this.unanswered > 0 || isSame(this.game.serialize(), state)) return false;
      this.moves = [];
      this.isPartial = true;
    } else if (action === "moved" && move) {
      this.moves.push({ ...move, hits: !isOff(move.to) && this.game.points[move.to] === (actor === "white" ? -1 : 1) });
    } else if (action === "undid_turn") {
      this.moves = [];
      this.isPartial = false;
    } else if (action === "ended_turn" || action === "rolled_no_moves") {
      this.lastTurn = { player: actor, moves: this.moves };
      this.moves = [];
    } else if (action === "rolled") {
      this.moves = [];
      this.isPartial = false;
    }
    this.take(state);
    return true;
  }

  /** The game is over, which the server says in a message of its own. The last moves stay on show. */
  finish(state: SerializedBoardState): void {
    this.unanswered = 0;
    this.take(state);
  }

  /** The server refused something, so what it said last counts. */
  correct(): void {
    this.load(this.confirmed);
  }

  get isMyTurn(): boolean {
    return this.game.turn === this.me;
  }

  get canUndo(): boolean {
    return this.isMyTurn && this.game.turnPhase === "move" && (this.moves.length > 0 || this.isPartial);
  }

  play(steps: Move[]): void {
    for (const { from, to } of steps) {
      const hits = !isOff(to) && this.game.points[to] === (this.me === "white" ? -1 : 1);
      if (!this.request({ type: "make_move", from, to })) return;
      this.game.makeMove(this.me!, from, to);
      this.moves.push({ from, to, hits });
    }
  }

  /** Takes back the last move. The server only knows whole turns, so the ones before it are played again. */
  undo(): void {
    if (!this.canUndo) return;
    if (this.isPartial) {
      this.unanswered = 0;
      this.send({ type: "undo_turn" });
      return;
    }
    if (!this.request({ type: "undo_turn" })) return;
    undoLast(this.game, this.moves);
    this.moves.pop();
    for (const { from, to } of this.moves) this.request({ type: "make_move", from, to });
  }

  endTurn(): void {
    if (!this.request({ type: "end_turn" })) return;
    this.lastTurn = { player: this.me!, moves: this.moves };
    this.moves = [];
    this.game.endTurn(this.me!);
  }

  private request(action: GameAction): boolean {
    if (!this.send(action)) return false;
    this.unanswered++;
    return true;
  }

  private take(state: SerializedBoardState): void {
    this.confirmed = state;
    this.resignOffer = state.resignOffer ?? null;
    this.game = new BackgammonGame(undefined, true, state.cubeEnabled);
    this.game.loadState(state);
  }
}

/** Whether two positions are the same, apart from the order of the dice, which is only for this screen. */
function isSame(a: SerializedBoardState, b: SerializedBoardState): boolean {
  const essence = ({ points, whiteBar, blackBar, whiteOff, blackOff, turn, turnPhase, remainingDice }: SerializedBoardState) =>
    JSON.stringify([points, whiteBar, blackBar, whiteOff, blackOff, turn, turnPhase, [...remainingDice].sort()]);
  return essence(a) === essence(b);
}
