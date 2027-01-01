import { Match, SavedMatch } from "./match.js";
import { GameAction, MatchInfo, MatchLength, MatchLoss, MatchSummary, Move, PlayerColor, SeatGrant, ServerMessage } from "./protocol.js";
import { createRecord, type GameRecord } from "./record.js";
import { BackgammonGame, DieRoller, GameOverResult, RuleError, SavedGame } from "./rules.js";

const DAY = 24 * 60 * 60_000;

/** How long an invite stays open. */
export const INVITE_LIMIT_MS = DAY;
/** How long a match may stand still. Players come and go in the meantime, and may have other matches going. */
export const IDLE_LIMIT_MS = 3 * DAY;
/** How long a closed match is remembered, so its players and its link can be told what became of it. */
export const CLOSED_MEMORY_MS = 3 * DAY;

/** The person who made the match, or the one who joined it. Colors can swap between matches; seats never do. */
export type SeatIndex = 0 | 1;

/** Where someone is in a match: in a seat, or among everyone who only watches. */
export type Place = SeatIndex | "watchers";

interface Seat {
  name: string;
  token: string;
  color: PlayerColor;
  connected: boolean;
  /** Whether this player has been shown the start of the current game. */
  sawStart: boolean;
  /** Missing in older matches. */
  playerId?: string;
}

/** Plain data, so a host can store it and carry on after a restart. */
export interface SavedRoom {
  code: string;
  seats: [Seat, Seat | null];
  match: SavedMatch;
  /** Null until a friend has joined. */
  game: SavedGame | null;
  /** Seats ready to continue: to the next game, or to a new match once this one is over. */
  votes: SeatIndex[];
  /** When the match last changed. */
  updatedAt: number;
  expiresAt: number;
  isClosed: boolean;
  /** Who ended the match by leaving. Null when it ran out of time. */
  leftBy: SeatIndex | null;
  /** Whether both players have been in this match, so that leaving it is a loss. Missing in older matches. */
  bothArrived?: boolean;
  /** How many games have been recorded, rematches included. Missing in older matches. */
  recorded?: number;
  /** Never used again, unlike the code. Older matches get one when they need it. */
  id?: string;
}

/** A finished game, and whose it is. */
export interface KeptGame {
  id: string;
  matchId: string;
  record: GameRecord;
  players: { color: PlayerColor; playerId: string }[];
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
  send: (to: Place, message: ServerMessage) => void;
  rollDie?: DieRoller;
  /** Called with each finished game, so the host can keep it. */
  keepGame?: (game: KeptGame) => void;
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
        updatedAt: now,
        expiresAt: now + INVITE_LIMIT_MS,
        isClosed: false,
        leftBy: null,
        id: crypto.randomUUID(),
      },
      options,
    );
  }

  public static restore(saved: SavedRoom, options: RoomOptions): MatchRoom {
    const data = structuredClone(saved);
    const isUnderway = (data.recorded ?? 0) > 0 || data.match.gameNumber > 1;
    data.bothArrived ??= data.game !== null && (isUnderway || data.seats.every((seat) => seat?.sawStart));
    return new MatchRoom(data, options);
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
      guestName: this.data.seats[1]?.name ?? "",
    };
  }

  /** What the player in the first seat needs to come back to it. */
  public hostGrant(): SeatGrant {
    return { roomCode: this.data.code, seatToken: this.data.seats[0].token };
  }

  /** Takes the free seat, which starts the match. Whoever isn't here sees the start when they come. */
  public join(name: string, now: number): SeatGrant {
    if (!this.info().isOpen) throw new RoomError("MATCH_FULL", "This match already has two players.");
    const seat = createSeat(name, "black");
    this.data.seats[1] = seat;
    this.startGame(now);
    return { roomCode: this.data.code, seatToken: seat.token };
  }

  /** Notes whose seat it is, for the history of their games. */
  public assign(token: string, playerId: string): void {
    const seat = this.data.seats.find((seat) => seat?.token === token);
    if (seat) seat.playerId = playerId;
  }

  /** Whose seat a token opens, or null when it opens none. */
  public seatOf(token: string): SeatIndex | null {
    if (this.data.isClosed) return null;
    const index = this.data.seats.findIndex((seat) => seat?.token === token);
    return index === -1 ? null : (index as SeatIndex);
  }

  public connect(index: SeatIndex): void {
    this.seat(index).connected = true;
    if (!this.game) {
      this.options.send(index, { type: "waiting", roomCode: this.data.code, matchLength: this.match.length });
      return;
    }
    this.describeMatch(index);
    this.sendResult(index);
    this.announcePresence(index);
  }

  /** Everything that someone who starts watching needs to see. */
  public describeToWatcher(): ServerMessage[] {
    const result = this.describeResult();
    return [this.describeGame(false), ...(result ? [result] : [])];
  }

  /** The player closed the match or lost the connection. The seat stays theirs. */
  public disconnect(index: SeatIndex): void {
    const seat = this.data.seats[index];
    if (!seat?.connected || this.data.isClosed) return;
    seat.connected = false;
    this.announcePresence(index);
  }

  /** The player gave the match up on purpose, which ends it, and loses it if it has really begun and isn't over. */
  public leave(index: SeatIndex, now: number): void {
    if (this.data.bothArrived && !this.match.isOver) this.forfeit(index, "left", now);
    this.close(index, now);
  }

  /** What to tell a player who comes back to a match that is gone, or null when there is nothing special to say. */
  public describeEnd(token: string): string | null {
    const index = this.data.seats.findIndex((seat) => seat?.token === token) as SeatIndex | -1;
    if (index === -1 || !this.wasLeft || this.data.leftBy === index) return null;
    return `${this.seat(other(index)).name} left the match, so you win it.`;
  }

  /** The owner of the site closes the match. Players are told that it ended, as when it stands still for too long. */
  public end(now: number): void {
    if (!this.data.isClosed) this.close(null, now);
  }

  /** Gives everyone here with that name another one, and shows it to whoever is connected. Returns whether anyone had it. */
  public replaceName(from: string, to: string): boolean {
    const seats = this.data.seats.filter((seat) => seat?.name === from) as Seat[];
    for (const seat of seats) seat.name = to;
    if (seats.length === 0 || !this.game || this.data.isClosed) return seats.length > 0;
    for (const index of [0, 1] as const) {
      if (!this.seat(index).connected) continue;
      this.describeMatch(index);
      this.sendResult(index);
    }
    for (const message of this.describeToWatcher()) this.options.send("watchers", message);
    return true;
  }

  /** The match in a player's own list, or null when it has nothing more to tell them. */
  public summary(token: string): MatchSummary | null {
    const index = this.data.seats.findIndex((seat) => seat?.token === token) as SeatIndex | -1;
    if (index === -1 || this.data.leftBy === index) return null;
    // Nobody needs to hear about an invite that wasn't answered, or a match that had been played to the end.
    if (this.data.isClosed && (!this.game || (this.match.isOver && !this.wasLeft))) return null;

    const { color } = this.seat(index);
    const opponent = this.data.seats[other(index)];
    const { whiteScore, blackScore } = this.match;
    return {
      roomCode: this.data.code,
      seatToken: token,
      matchLength: this.match.length,
      status: this.data.isClosed ? "closed" : !this.game ? "waiting" : this.match.isOver ? "finished" : "playing",
      opponentName: opponent?.name ?? "",
      opponentIsHere: opponent?.connected ?? false,
      opponentLeft: this.data.leftBy === other(index),
      youWon: this.wasLeft,
      isYourTurn: !this.data.isClosed && this.isWaitingFor(index),
      yourScore: color === "white" ? whiteScore : blackScore,
      opponentScore: color === "white" ? blackScore : whiteScore,
      updatedAt: Math.floor(this.data.updatedAt / 1000),
    };
  }

  /** Whether the match was decided by someone leaving it. */
  private get wasLeft(): boolean {
    return this.game?.getGameOverResult()?.endedBy === "left";
  }

  /** Whether the match can't go on without this player. */
  private isWaitingFor(index: SeatIndex): boolean {
    if (!this.game) return false;
    if (this.game.turnPhase === "game_over") return !this.match.isOver && !this.data.votes.includes(index);
    const isOnRoll = this.game.turn === this.seat(index).color;
    return this.game.turnPhase === "double_response" ? !isOnRoll : isOnRoll;
  }

  /** The next time that {@link tick} has something to do. */
  public get nextDeadline(): number {
    return this.data.expiresAt;
  }

  /** Acts on the deadlines that have passed. Returns false once the match can be forgotten altogether. */
  public tick(now: number): boolean {
    if (now < this.nextDeadline) return true;
    if (this.data.isClosed) return false;
    this.close(null, now);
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
    this.touch(now);
  }

  private touch(now: number): void {
    this.data.updatedAt = now;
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
        if (gameOver) this.finishGame(gameOver, now);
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
        if (gameOver) this.finishGame(gameOver, now);
        else this.broadcastState(`${player}_accepted_double`);
        return;
      }

      case "resign":
        this.finishGame(game.resign(player), now);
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
    this.touch(now);
    for (const index of [0, 1] as const) {
      this.seat(index).sawStart = false;
      if (this.seat(index).connected) this.describeMatch(index);
    }
    this.options.send("watchers", this.describeGame(true));
  }

  /** Gives the whole match to the other player. */
  private forfeit(loser: SeatIndex, reason: MatchLoss, now: number): void {
    if (!this.game) throw new Error("The match hasn't started.");
    if (this.game.turnPhase === "game_over") {
      // Between two games, the next one is lost right after its opening roll, so that there is a record of how the match ended.
      this.match.startNextGame();
      this.game = new BackgammonGame(this.options.rollDie, false, this.match.isCubeInPlay);
    }
    const points = this.match.pointsToWin(this.seat(other(loser)).color);
    const result = this.game.forfeit(this.seat(loser).color, points, reason);
    this.recordGame(result, now);
    this.match.recordResult(result);
    this.data.votes = [];
  }

  private finishGame(result: GameOverResult, now: number): void {
    this.recordGame(result, now);
    this.match.recordResult(result);
    this.data.votes = [];
    this.sendResult(0);
    this.sendResult(1);
    this.sendResult("watchers");
  }

  /** Has to come before the result changes the score. */
  private recordGame(result: GameOverResult, now: number): void {
    const events = this.game?.getEvents();
    if (!this.game || !events) return;
    const names = { whiteName: this.nameOf("white"), blackName: this.nameOf("black") };
    const matchId = (this.data.id ??= crypto.randomUUID());
    this.data.recorded = (this.data.recorded ?? 0) + 1;
    this.options.keepGame?.({
      id: `${matchId}:${this.data.recorded}`,
      matchId,
      record: createRecord(events, result, this.match.save(), names, this.game.cubeEnabled, now),
      players: this.data.seats.flatMap((seat) => (seat?.playerId ? [{ color: seat.color, playerId: seat.playerId }] : [])),
    });
  }

  /** Ends the match and tells everyone except the player who left. */
  private close(leaver: SeatIndex | null, now: number): void {
    this.data.isClosed = true;
    this.data.leftBy = leaver;
    this.data.updatedAt = now;
    this.data.expiresAt = now + CLOSED_MEMORY_MS;
    const winner = this.wasLeft ? this.game?.getGameOverResult()?.winner : undefined;
    const message: ServerMessage = { type: "match_closed", opponentLeft: leaver !== null, ...(winner ? { winner } : {}) };
    this.data.seats.forEach((seat, index) => {
      if (!seat) return;
      if (index !== leaver && seat.connected) this.options.send(index as SeatIndex, message);
      seat.connected = false;
    });
    this.options.send("watchers", message);
  }

  // ------------------------------------------------------------------
  // Telling the players
  // ------------------------------------------------------------------

  private seat(index: SeatIndex): Seat {
    const seat = this.data.seats[index];
    if (!seat) throw new Error(`Seat ${index} is empty.`);
    return seat;
  }

  private nameOf(color: PlayerColor): string {
    return this.data.seats.find((seat) => seat?.color === color)?.name ?? "";
  }

  /** Tells a player everything about the match: as a new game the first time, and as one to return to after that. */
  private describeMatch(index: SeatIndex): void {
    if (!this.game) throw new Error("The match hasn't started.");
    const seat = this.seat(index);
    const opponent = this.seat(other(index));
    const isNew = !seat.sawStart;
    seat.sawStart = true;
    if (opponent.sawStart) this.data.bothArrived = true;
    this.options.send(index, {
      type: isNew ? "match_started" : "match_resumed",
      roomCode: this.data.code,
      playerColor: seat.color,
      opponentName: opponent.name,
      opponentIsHere: opponent.connected,
      bothArrived: this.data.bothArrived ?? false,
      state: this.game.serialize(),
      match: this.match.serialize(),
    });
  }

  /** Repeats how the current game ended, if it has. */
  private sendResult(to: Place): void {
    const result = this.describeResult();
    if (result) this.options.send(to, result);
  }

  private describeResult(): ServerMessage | null {
    const result = this.game?.getGameOverResult();
    if (!this.game || !result) return null;
    return { type: "game_over", ...result, state: this.game.serialize(), match: this.match.serialize() };
  }

  /** The current game from no one's side. */
  private describeGame(isNewGame: boolean): ServerMessage {
    if (!this.game) throw new Error("The match hasn't started.");
    return {
      type: "watching",
      roomCode: this.data.code,
      whiteName: this.nameOf("white"),
      blackName: this.nameOf("black"),
      isNewGame,
      state: this.game.serialize(),
      match: this.match.serialize(),
    };
  }

  /** Lets the opponent know that a player came or went. */
  private announcePresence(index: SeatIndex): void {
    if (!this.game) return;
    this.options.send(other(index), { type: "opponent_presence", isHere: this.seat(index).connected });
  }

  private broadcastState(lastEvent: string, move?: Move): void {
    if (!this.game) return;
    this.broadcast({ type: "state_update", state: this.game.serialize(), lastEvent, ...(move ? { move } : {}) });
  }

  private broadcast(message: ServerMessage): void {
    this.options.send(0, message);
    this.options.send(1, message);
    this.options.send("watchers", message);
  }
}

function other(index: SeatIndex): SeatIndex {
  return index === 0 ? 1 : 0;
}

function createSeat(name: string, color: PlayerColor): Seat {
  return { name, token: crypto.randomUUID(), color, connected: false, sawStart: false };
}
