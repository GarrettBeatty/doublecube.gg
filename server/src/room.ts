import { Match, SavedMatch } from "./match.js";
import { GameAction, MatchInfo, MatchLength, Move, PlayerColor, SeatGrant, ServerMessage } from "./protocol.js";
import { BackgammonGame, DieRoller, GameOverResult, RuleError, SavedGame } from "./rules.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How long an invite stays open, and how long a match may stand still. */
export const IDLE_LIMIT_MS = 24 * HOUR;
/** How long a seat is held for a player who lost the connection. */
export const SEAT_HOLD_MS = 3 * MINUTE;
/** How long a closed match is remembered, so its link can say that it's over instead of unknown. */
const CLOSED_MEMORY_MS = 24 * HOUR;

/** The person who made the match, or the one who joined it. Colors can swap between matches; seats never do. */
export type SeatIndex = 0 | 1;

interface Seat {
  name: string;
  token: string;
  color: PlayerColor;
  connected: boolean;
  /** While the player is away during a match: when their seat is given up. */
  heldUntil: number | null;
}

/** Plain data, so a host can store it and carry on after a restart. */
export interface SavedRoom {
  code: string;
  seats: [Seat, Seat | null];
  match: SavedMatch;
  /** Null until both players have been here. */
  game: SavedGame | null;
  /** Seats ready to continue: to the next game, or to a new match once this one is over. */
  votes: SeatIndex[];
  expiresAt: number;
  isClosed: boolean;
}

/** Something the caller asked for that isn't possible, with words to show the player. */
export class RoomError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface RoomOptions {
  send: (seat: SeatIndex, message: ServerMessage) => void;
  rollDie?: DieRoller;
}

/**
 * One match between two people, from the invite to the last rematch. It knows nothing about sockets, storage or
 * clocks: its host passes messages and the time in, and stores {@link save} after every call.
 */
export class MatchRoom {
  private match: Match;
  private game: BackgammonGame | null;

  private constructor(
    private readonly data: SavedRoom,
    private readonly options: RoomOptions,
  ) {
    this.match = Match.restore(data.match);
    this.game = data.game && BackgammonGame.restore(data.game, options.rollDie);
  }

  public static create(code: string, hostName: string, length: MatchLength, now: number, options: RoomOptions): MatchRoom {
    return new MatchRoom(
      {
        code,
        seats: [createSeat(hostName, "white"), null],
        match: new Match(length).save(),
        game: null,
        votes: [],
        expiresAt: now + IDLE_LIMIT_MS,
        isClosed: false,
      },
      options,
    );
  }

  public static restore(saved: SavedRoom, options: RoomOptions): MatchRoom {
    return new MatchRoom(structuredClone(saved), options);
  }

  public save(): SavedRoom {
    return structuredClone({ ...this.data, match: this.match.save(), game: this.game?.save() ?? null });
  }

  public get isClosed(): boolean {
    return this.data.isClosed;
  }

  public get hasStarted(): boolean {
    return this.game !== null;
  }

  public info(): MatchInfo {
    if (this.data.isClosed) throw new RoomError("MATCH_CLOSED", "This invite is no longer open.");
    return {
      roomCode: this.data.code,
      hostName: this.data.seats[0].name,
      matchLength: this.match.length,
      isOpen: this.data.seats[1] === null,
    };
  }

  /** What the player in the first seat needs to come back to it. */
  public hostGrant(): SeatGrant {
    return { roomCode: this.data.code, seatToken: this.data.seats[0].token };
  }

  /** Takes the free seat. The match starts once both players are connected. */
  public join(name: string): SeatGrant {
    if (!this.info().isOpen) throw new RoomError("MATCH_FULL", "This match already has two players.");
    const seat = createSeat(name, "black");
    this.data.seats[1] = seat;
    return { roomCode: this.data.code, seatToken: seat.token };
  }

  /** Whose seat a token opens, or null when it opens none. */
  public seatOf(token: string): SeatIndex | null {
    if (this.data.isClosed) return null;
    const index = this.data.seats.findIndex((seat) => seat?.token === token);
    return index === -1 ? null : (index as SeatIndex);
  }

  public connect(index: SeatIndex, now: number): void {
    const seat = this.seat(index);
    const wasHeld = seat.heldUntil !== null;
    seat.connected = true;
    seat.heldUntil = null;

    const opponent = this.data.seats[other(index)];
    if (!this.game) {
      if (opponent?.connected) this.startGame(now);
      else this.sendWaiting(index);
      return;
    }

    this.options.send(index, this.describeMatch("match_resumed", index));
    this.sendResult(index);
    this.announceHeldSeat(other(index), now);
    if (wasHeld) this.options.send(other(index), { type: "opponent_reconnected" });
  }

  /** The connection dropped. During a match, the seat is held for a while so the player can come back. */
  public disconnect(index: SeatIndex, now: number): void {
    const seat = this.data.seats[index];
    if (!seat?.connected || this.data.isClosed) return;
    seat.connected = false;
    if (!this.game) return;
    seat.heldUntil = now + SEAT_HOLD_MS;
    this.announceHeldSeat(index, now);
  }

  /** The player left on purpose. */
  public leave(index: SeatIndex): void {
    if (index === 1 && !this.game) {
      // Someone who changes their mind before the start leaves the invite open for somebody else.
      this.data.seats[1] = null;
      if (this.data.seats[0].connected) this.sendWaiting(0);
      return;
    }
    this.close(index);
  }

  /** The next time that {@link tick} has something to do. */
  public get nextDeadline(): number {
    const holds = this.data.seats.map((seat) => seat?.heldUntil ?? Infinity);
    return Math.min(this.data.expiresAt, ...holds);
  }

  /** Acts on the deadlines that have passed. Returns false once the match can be forgotten altogether. */
  public tick(now: number): boolean {
    if (now < this.nextDeadline) return true;
    if (this.data.isClosed) return false;
    this.close(null);
    this.data.expiresAt = now + CLOSED_MEMORY_MS;
    return true;
  }

  // ------------------------------------------------------------------
  // Playing
  // ------------------------------------------------------------------

  public act(index: SeatIndex, action: GameAction, now: number): void {
    if (!this.game) throw new RoomError("MATCH_NOT_STARTED", "Waiting for an opponent to join.");
    try {
      this.apply(this.game, index, action, now);
    } catch (error) {
      if (error instanceof RuleError) throw new RoomError(error.code, error.message);
      throw error;
    }
    this.data.expiresAt = now + IDLE_LIMIT_MS;
  }

  private apply(game: BackgammonGame, index: SeatIndex, action: GameAction, now: number): void {
    const player = this.seat(index).color;
    switch (action.type) {
      case "roll_dice":
        this.broadcastState(game.rollDice(player).autoEnded ? `${player}_rolled_no_moves` : `${player}_rolled`);
        return;

      case "make_move": {
        const { from, to } = action;
        const { gameOver } = game.makeMove(player, from, to);
        if (gameOver) this.finishGame(gameOver);
        else this.broadcastState(`${player}_moved`, { from, to });
        return;
      }

      case "undo_turn":
        game.undoTurn(player);
        this.broadcastState(`${player}_undid_turn`);
        return;

      case "end_turn":
        game.endTurn(player);
        this.broadcastState(`${player}_ended_turn`);
        return;

      case "offer_double": {
        const { newValue } = game.offerDouble(player);
        this.broadcast({ type: "double_offered", by: player, newValue });
        this.broadcastState(`${player}_offered_double`);
        return;
      }

      case "respond_double": {
        const { gameOver } = game.respondDouble(player, action.accept);
        if (gameOver) this.finishGame(gameOver);
        else this.broadcastState(`${player}_accepted_double`);
        return;
      }

      case "resign":
        this.finishGame(game.resign(player));
        return;

      case "next_game":
        if (game.turnPhase !== "game_over") {
          throw new RuleError("GAME_IN_PROGRESS", "Cannot start the next game before this one ends.");
        }
        if (this.match.isOver) throw new RuleError("MATCH_OVER", "The match is over. Request a rematch instead.");
        if (!this.vote(index)) {
          this.broadcastState(`${player}_ready_for_next_game`);
          return;
        }
        this.match.startNextGame();
        this.startGame(now);
        return;

      case "rematch":
        if (!this.match.isOver) {
          throw new RuleError("MATCH_IN_PROGRESS", "Cannot request a rematch before the match ends.");
        }
        if (!this.vote(index)) {
          this.broadcastState(`${player}_requested_rematch`);
          return;
        }
        // Swap colors for the rematch and start a fresh match
        [this.seat(0).color, this.seat(1).color] = [this.seat(1).color, this.seat(0).color];
        this.match = new Match(this.match.length);
        this.startGame(now);
        return;
    }
  }

  /** Returns true once both players have voted. */
  private vote(index: SeatIndex): boolean {
    if (!this.data.votes.includes(index)) this.data.votes.push(index);
    return this.data.votes.length === 2;
  }

  private startGame(now: number): void {
    this.game = new BackgammonGame(this.options.rollDie, false, this.match.isCubeInPlay);
    this.data.votes = [];
    this.data.expiresAt = now + IDLE_LIMIT_MS;
    for (const index of [0, 1] as const) {
      this.options.send(index, this.describeMatch("match_started", index));
      this.announceHeldSeat(other(index), now);
    }
  }

  private finishGame(result: GameOverResult): void {
    this.match.recordResult(result);
    this.data.votes = [];
    this.sendResult(0);
    this.sendResult(1);
  }

  /** Ends the match and tells everyone except the player who left. */
  private close(leaver: SeatIndex | null): void {
    this.data.isClosed = true;
    this.data.seats.forEach((seat, index) => {
      if (!seat) return;
      seat.heldUntil = null;
      if (index !== leaver && seat.connected) this.options.send(index as SeatIndex, { type: "opponent_disconnected" });
      seat.connected = false;
    });
  }

  // ------------------------------------------------------------------
  // Telling the players
  // ------------------------------------------------------------------

  private seat(index: SeatIndex): Seat {
    const seat = this.data.seats[index];
    if (!seat) throw new Error(`Seat ${index} is empty.`);
    return seat;
  }

  private sendWaiting(index: SeatIndex): void {
    this.options.send(index, {
      type: "waiting",
      roomCode: this.data.code,
      matchLength: this.match.length,
      opponentName: this.data.seats[other(index)]?.name ?? "",
    });
  }

  private describeMatch(type: "match_started" | "match_resumed", index: SeatIndex): ServerMessage {
    if (!this.game) throw new Error("The match hasn't started.");
    return {
      type,
      roomCode: this.data.code,
      playerColor: this.seat(index).color,
      opponentName: this.seat(other(index)).name,
      state: this.game.serialize(),
      match: this.match.serialize(),
    };
  }

  /** Repeats how the current game ended, if it has. */
  private sendResult(index: SeatIndex): void {
    const result = this.game?.getGameOverResult();
    if (!this.game || !result) return;
    this.options.send(index, {
      type: "game_over",
      ...result,
      state: this.game.serialize(),
      match: this.match.serialize(),
    });
  }

  /** Lets the opponent of a player who is away know how long their seat will be held. */
  private announceHeldSeat(away: SeatIndex, now: number): void {
    const heldUntil = this.data.seats[away]?.heldUntil;
    if (!heldUntil) return;
    const secondsLeft = Math.max(1, Math.ceil((heldUntil - now) / 1000));
    this.options.send(other(away), { type: "opponent_connection_lost", secondsLeft });
  }

  private broadcastState(lastEvent: string, move?: Move): void {
    if (!this.game) return;
    this.broadcast({ type: "state_update", state: this.game.serialize(), lastEvent, ...(move ? { move } : {}) });
  }

  private broadcast(message: ServerMessage): void {
    this.options.send(0, message);
    this.options.send(1, message);
  }
}

function other(index: SeatIndex): SeatIndex {
  return index === 0 ? 1 : 0;
}

function createSeat(name: string, color: PlayerColor): Seat {
  return { name, token: crypto.randomUUID(), color, connected: false, heldUntil: null };
}
