import { type DiceProof, type DiceSeed, hashOf, isProven, prepareDice, type PreparedDice, rollerOf, type SavedDice } from "./dice.js";
import { type SavedClock, TurnClock } from "./clock.js";
import { COMPUTER_NAME, type ComputerPlayer } from "./computer.js";
import { Match, SavedMatch } from "./match.js";
import { DELETED_NAME } from "./players.js";
import { type ColorChoice, GameAction, ClockState, MatchInfo, MatchLength, MatchLoss, MatchSummary, Move, PlayerColor, SeatGrant, ServerMessage } from "./protocol.js";
import { EventType, type GameEvent, createRecord, type GameRecord } from "./record.js";
import { BackgammonGame, canDouble, DieRoller, GameOverResult, opponentOf, RuleError, SavedGame } from "./rules.js";

const DAY = 24 * 60 * 60_000;

/** How long an invite stays open. */
export const INVITE_LIMIT_MS = DAY;
/** How long a match may stand still. Players come and go in the meantime, and may have other matches going. */
export const IDLE_LIMIT_MS = 3 * DAY;
/** The same against the computer, which has nobody waiting. */
export const COMPUTER_IDLE_LIMIT_MS = 30 * DAY;
/** With a clock, the next game begins by itself after this, so that nobody has to wait for an opponent who is away. */
export const NEXT_GAME_MS = 30_000;
/**
 * How long a stranger gets to come to the match, and then to begin their first turn. After that they are taken to be
 * away, and the match is called off without a loss for either.
 */
export const START_MS = 30_000;
/** How long the first game between strangers waits for what their devices add to its dice, once both are here. */
export const DICE_WAIT_MS = 3_000;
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

/** A match between strangers that hasn't really begun: one of them still has to come, or to play their first turn. */
interface Start {
  /** When the match is called off. */
  by: number;
  /** When the first game begins without the numbers for its dice that are missing. Only there while both are here. */
  diceBy?: number;
  /** Who has done something in the first game. */
  acted: SeatIndex[];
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
  /** Missing in matches without a clock, and in older ones. */
  clock?: SavedClock;
  /** When the next game begins by itself, in a match with a clock. */
  nextGameAt?: number | null;
  /** How many games have been recorded, rematches included. Missing in older matches. */
  recorded?: number;
  /** Never used again, unlike the code. Older matches get one when they need it. */
  id?: string;
  /** When each seat last said something, for limiting how often. What was said isn't kept. */
  chatTimes?: [number[], number[]];
  /** The dice of the current game. Missing when it began in an older version, whose rolls can't be checked. */
  dice?: SavedDice;
  /** The dice of the next game. */
  nextDice?: PreparedDice;
  /** Only in a match between strangers, until both have played. */
  start?: Start;
  /** Who was away, or left, when a match between strangers was called off before it had begun. */
  calledOff?: SeatIndex;
  /** Set when the second seat is the computer's. */
  computerLevel?: number;
  /** Against the computer: whether the player picked their color, so that a rematch doesn't swap it. */
  keepsColors?: boolean;
}

/** A finished game, and whose it is. */
export interface KeptGame {
  id: string;
  matchId: string;
  record: GameRecord;
  players: { color: PlayerColor; playerId: string }[];
}

/** Something a player said. */
export interface ChatLine {
  seat: SeatIndex;
  text: string;
}

/** How often a player can say something: this many times in this many milliseconds. */
const CHAT_LIMIT = 5;
const CHAT_LIMIT_MS = 10_000;

/** Codes of this length are never used again, so their links lead to the same match for good. Older ones have six characters. */
export const PERMANENT_CODE_LENGTH = 8;

export function isPermanent(code: string): boolean {
  return code.length === PERMANENT_CODE_LENGTH;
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
  /** Gives the computer at a level, for matches against it. */
  computer?: (level: number) => ComputerPlayer;
}

/**
 * One match between two people, from the invite to the last rematch. It knows nothing about sockets, storage or
 * clocks: its host passes messages and the time in, and stores {@link save} after every call.
 */
export class MatchRoom {
  private match: Match;
  private game: BackgammonGame | null;
  private clock: TurnClock | null;

  private constructor(
    private readonly data: SavedRoom,
    private readonly options: RoomOptions,
  ) {
    this.match = Match.restore(data.match);
    this.game = data.game && BackgammonGame.restore(data.game, options.rollDie ?? (data.dice && rollerOf(data.dice)));
    data.nextDice ??= prepareDice();
    this.clock = data.clock ? TurnClock.restore(data.clock) : null;
  }

  public static create(
    code: string,
    hostName: string,
    length: MatchLength,
    now: number,
    options: RoomOptions,
    hasClock = false,
    isForStrangers = false,
    computerLevel: number | null = null,
    color: ColorChoice = "white",
  ): MatchRoom {
    const hostColor = color !== "random" ? color : crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? "white" : "black";
    return new MatchRoom(
      {
        code,
        seats: [createSeat(hostName, hostColor), computerLevel ? { ...createSeat(COMPUTER_NAME, opponentOf(hostColor)), connected: true } : null],
        match: new Match(length).save(),
        game: null,
        votes: [],
        updatedAt: now,
        expiresAt: now + (computerLevel ? COMPUTER_IDLE_LIMIT_MS : INVITE_LIMIT_MS),
        isClosed: false,
        leftBy: null,
        // A code that is never used again is also what the link to the finished games needs.
        id: isPermanent(code) ? code : crypto.randomUUID(),
        ...(hasClock ? { clock: TurnClock.forMatch(length).save() } : {}),
        // Nobody loses by leaving the computer, so both are never said to have been there.
        ...(computerLevel ? { computerLevel, bothArrived: false, keepsColors: color !== "random" } : {}),
        ...(isForStrangers ? { start: { by: now + START_MS, acted: [] } } : {}),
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
    const clock = this.clock ? { clock: this.clock.save() } : {};
    return structuredClone({ ...this.data, match: this.match.save(), game: this.game?.save() ?? null, ...clock });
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
      hasClock: this.clock !== null,
      isOver: this.match.isOver,
      ...this.computerLevel(),
      ...(this.data.seats[1] === null ? this.nextDiceHash() : {}),
    };
  }

  /** What the player in the first seat needs to come back to it. */
  public hostGrant(): SeatGrant {
    return { roomCode: this.data.code, seatToken: this.data.seats[0].token };
  }

  /** Takes the free seat, which starts the match. Whoever isn't here sees the start when they come. Strangers' matches start once both are here. */
  public join(name: string, now: number, diceSeed: DiceSeed | null = null): SeatGrant {
    if (!this.info().isOpen) throw new RoomError("MATCH_FULL", "This match already has two players.");
    const seat = createSeat(name, opponentOf(this.seat(0).color));
    this.data.seats[1] = seat;
    if (diceSeed) this.addDiceSeed(1, diceSeed, now);
    if (this.data.start) {
      this.data.start.by = now + START_MS;
      this.touch(now);
    } else {
      this.startGame(now);
    }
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

  public connect(index: SeatIndex, now: number): void {
    this.seat(index).connected = true;
    if (!this.game) {
      const { start, seats } = this.data;
      const stranger = start && seats[other(index)];
      this.options.send(index, {
        type: "waiting",
        roomCode: this.data.code,
        matchLength: this.match.length,
        ...this.nextDiceHash(),
        ...this.computerLevel(),
        ...(stranger ? { opponentName: stranger.name, startMs: Math.max(1, start.by - now) } : {}),
      });
      if (start && seats.every((seat) => seat?.connected)) start.diceBy ??= now + DICE_WAIT_MS;
      this.startIfReady(now);
      // Otherwise it starts with this player's number for the dice.
      if (this.data.computerLevel && this.options.rollDie) this.startAgainstComputer(now);
      return;
    }
    const hadArrived = this.data.bothArrived;
    this.describeMatch(index, now);
    this.sendResult(index, now);
    this.announcePresence(index);
    this.playComputer(now);
    const { clock } = this.timeLeft(now);
    if (clock && !hadArrived && this.data.bothArrived) this.broadcast({ type: "clock", clock });
  }

  /** Everything that someone who starts watching needs to see. */
  public describeToWatcher(now: number): ServerMessage[] {
    const result = this.describeResult(now);
    return [this.describeGame(false, now), ...(result ? [result] : [])];
  }

  /** The player closed the match or lost the connection. The seat stays theirs. */
  public disconnect(index: SeatIndex): void {
    const seat = this.data.seats[index];
    if (!seat?.connected || this.data.isClosed || this.isComputer(index)) return;
    seat.connected = false;
    if (!this.game) delete this.data.start?.diceBy;
    this.announcePresence(index);
  }

  /** The player gave the match up on purpose, which ends it, and loses it if it has really begun and isn't over. */
  public leave(index: SeatIndex, now: number): void {
    if (this.data.bothArrived && !this.match.isOver) this.forfeit(index, "left", now);
    if (this.data.start) this.data.calledOff = index;
    this.close(index, now);
  }

  /** The player deleted their profile: their name goes, and the match is given up if it's still on. */
  public forgetPlayer(token: string, now: number): void {
    const index = this.data.seats.findIndex((seat) => seat?.token === token) as SeatIndex | -1;
    if (index === -1) return;
    const seat = this.seat(index);
    // First of all, because giving up can add one more game to the records.
    seat.name = DELETED_NAME;
    delete seat.playerId;
    if (!this.data.isClosed) this.leave(index, now);
  }

  /** What to tell a player who comes back to a match that is gone, or null when there is nothing special to say. */
  public describeEnd(token: string): string | null {
    const index = this.data.seats.findIndex((seat) => seat?.token === token) as SeatIndex | -1;
    if (index === -1 || this.data.leftBy === index) return null;
    if (this.data.calledOff === index) return "You weren't there in time, so the match was called off. Nobody loses.";
    if (this.data.calledOff !== undefined) return `${this.seat(other(index)).name} wasn't there, so the match was called off. Nobody loses.`;
    if (!this.wasLeft) return null;
    return `${this.seat(other(index)).name} left the match, so you win it.`;
  }

  /** The owner of the site closes the match. Players are told that it ended, as when it stands still for too long. */
  public end(now: number): void {
    if (!this.data.isClosed) this.close(null, now);
  }

  /** Gives everyone here with that name another one, and shows it to whoever is connected. Returns whether anyone had it. */
  public replaceName(from: string, to: string, now: number): boolean {
    const seats = this.data.seats.filter((seat) => seat?.name === from) as Seat[];
    for (const seat of seats) seat.name = to;
    if (seats.length === 0 || !this.game || this.data.isClosed) return seats.length > 0;
    for (const index of [0, 1] as const) {
      if (!this.seat(index).connected) continue;
      this.describeMatch(index, now);
      this.sendResult(index, now);
    }
    for (const message of this.describeToWatcher(now)) this.options.send("watchers", message);
    return true;
  }

  /** The match in a player's own list, or null when it has nothing more to tell them. */
  public summary(token: string): MatchSummary | null {
    const index = this.data.seats.findIndex((seat) => seat?.token === token) as SeatIndex | -1;
    if (index === -1 || this.data.leftBy === index || this.data.calledOff !== undefined) return null;
    // Nobody needs to hear about an invite that wasn't answered, or a match that had been played to the end.
    if (this.data.isClosed && (!this.game || (this.match.isOver && !this.wasLeft))) return null;

    const { color } = this.seat(index);
    const opponent = this.data.seats[other(index)];
    const { whiteScore, blackScore } = this.match;
    const endedBy = this.game?.getGameOverResult()?.endedBy;
    const board = this.game && !this.match.isOver ? this.game.serialize() : null;
    return {
      roomCode: this.data.code,
      seatToken: token,
      matchLength: this.match.length,
      status: this.data.isClosed ? "closed" : !this.game && !this.data.start && !this.data.computerLevel ? "waiting" : this.match.isOver ? "finished" : "playing",
      opponentName: opponent?.name ?? "",
      opponentIsHere: opponent?.connected ?? false,
      opponentLeft: this.data.leftBy === other(index),
      ...(endedBy ? { endedBy } : {}),
      youWon: this.match.pointsToWin(color) === 0,
      hasClock: this.clock !== null,
      ...this.computerLevel(),
      isYourTurn: !this.data.isClosed && this.isWaitingFor(index),
      ...(board ? { board: { points: board.points, whiteBar: board.whiteBar, blackBar: board.blackBar, yourColor: color } } : {}),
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
    if (!this.game) return this.data.computerLevel !== undefined || this.data.start !== undefined && !this.seat(index).connected;
    if (this.game.turnPhase === "game_over") return !this.match.isOver && !this.data.votes.includes(index);
    return this.playerToAct() === this.seat(index).color;
  }

  /** Who has to roll, move or answer an offer, or null when the game is over. */
  private playerToAct(): PlayerColor | null {
    if (!this.game || this.game.turnPhase === "game_over") return null;
    const { turn } = this.game;
    const resigner = this.game.getResignOffer()?.by;
    if (resigner) return opponentOf(resigner);
    if (this.game.turnPhase !== "double_response") return turn;
    return turn === "white" ? "black" : "white";
  }

  /** The next time that {@link tick} has something to do. */
  public get nextDeadline(): number {
    const { expiresAt, nextGameAt, start } = this.data;
    return Math.min(expiresAt, this.clock?.deadline ?? Infinity, nextGameAt ?? Infinity, start?.by ?? Infinity, start?.diceBy ?? Infinity);
  }

  /** Acts on the deadlines that have passed. Returns false once the match can be forgotten altogether. */
  public tick(now: number): boolean {
    if (now < this.nextDeadline) return true;
    if (this.data.isClosed) return false;
    if (!this.keepTime(now)) this.close(null, now);
    return true;
  }

  /**
   * Ends the match of a player whose time is up, calls off one that a stranger didn't come to, or begins the next game
   * when that is due. Returns whether it did any of these.
   */
  public keepTime(now: number): boolean {
    if (this.startIfReady(now)) return true;
    if (now >= (this.data.start?.by ?? Infinity)) {
      this.callOff(now);
      return true;
    }
    const loser = this.clock?.loserAt(now);
    if (loser) {
      this.forfeit(this.data.seats.findIndex((seat) => seat?.color === loser) as SeatIndex, "time", now);
      this.announceResult(now);
    } else if (now >= (this.data.nextGameAt ?? Infinity)) {
      this.match.startNextGame();
      this.startGame(now);
    } else {
      return false;
    }
    this.touch(now);
    return true;
  }

  /** The time both players have left, to be sent along with a message. Notes whose turn it has become. */
  private timeLeft(now: number): { clock?: ClockState } {
    if (!this.clock) return {};
    this.clock.runFor(this.data.bothArrived && !this.data.isClosed ? this.playerToAct() : null, now);
    const { nextGameAt, start } = this.data;
    return {
      clock: {
        ...this.clock.describe(now),
        ...(nextGameAt ? { nextGameMs: Math.max(0, nextGameAt - now) } : {}),
        ...(start ? { startMs: Math.max(1, start.by - now) } : {}),
      },
    };
  }

  // ------------------------------------------------------------------
  // Strangers, who may not be there
  // ------------------------------------------------------------------

  /** Begins the first game once both are here, with a number for the dice from each or after waiting long enough for it. */
  private startIfReady(now: number): boolean {
    const { start, seats, nextDice } = this.data;
    if (!start || this.game || start.diceBy === undefined) return false;
    const isComplete = this.options.rollDie || nextDice?.seeds.every((seed) => seed !== "");
    if (!isComplete && now < start.diceBy) return false;
    if (!seats.every((seat) => seat?.connected)) return false;
    this.data.start = { by: now + START_MS, acted: [] };
    this.startGame(now);
    return true;
  }

  /** The match counts once both have done something. Until then, each of these gives the next one the full time again. */
  private noteActed(index: SeatIndex, now: number): void {
    if (!this.data.start) return;
    const acted = [...new Set([...this.data.start.acted, index])];
    if (acted.length === 2) this.beginForReal();
    else this.data.start = { by: now + START_MS, acted };
  }

  private beginForReal(): void {
    if (!this.data.start) return;
    delete this.data.start;
    this.data.bothArrived = true;
  }

  private callOff(now: number): void {
    const color = this.playerToAct();
    const away = this.data.seats.findIndex((seat) => (color ? seat?.color === color : !seat?.connected));
    this.data.calledOff = away === 1 ? 1 : 0;
    this.close(null, now);
  }

  // ------------------------------------------------------------------
  // Playing
  // ------------------------------------------------------------------

  public act(index: SeatIndex, action: GameAction, now: number): void {
    if (!this.game) throw new RoomError("MATCH_NOT_STARTED", "Waiting for an opponent to join.");
    const { start, bothArrived } = this.data;
    try {
      // First, because what is sent to the players says so.
      this.noteActed(index, now);
      this.apply(this.game, index, action, now);
      this.playComputer(now);
    } catch (error) {
      // It wasn't allowed, so it doesn't count.
      if (start) Object.assign(this.data, { start, bothArrived });
      if (error instanceof RuleError) throw new RoomError(error.code, error.message);
      throw error;
    }
    this.touch(now);
  }

  /** Passes what a player typed on to both players, never to those who watch. The room keeps none of it, only their connections do (table.ts). It doesn't count as playing, so it doesn't keep the match open. */
  public chat(index: SeatIndex, text: string, now: number): void {
    if (!this.game) throw new RoomError("MATCH_NOT_STARTED", "Waiting for an opponent to join.");
    const times = (this.data.chatTimes ??= [[], []]);
    const recent = times[index].filter((time) => now - time < CHAT_LIMIT_MS);
    if (recent.length >= CHAT_LIMIT) throw new RoomError("CHAT_TOO_FAST", "One moment before you say more.");
    times[index] = [...recent, now];
    for (const place of [0, 1] as const) this.options.send(place, { type: "chat", by: this.seat(index).color, text });
  }

  /** Players can change colors between matches, so what was said is kept by seat. */
  public describeChat(lines: readonly ChatLine[]): ServerMessage {
    return { type: "chat_history", lines: lines.map(({ seat, text }) => ({ by: this.seat(seat).color, text })) };
  }

  private touch(now: number): void {
    this.data.updatedAt = now;
    this.data.expiresAt = now + (this.data.computerLevel ? COMPUTER_IDLE_LIMIT_MS : IDLE_LIMIT_MS);
  }

  private apply(game: BackgammonGame, index: SeatIndex, action: GameAction, now: number): void {
    const player = this.seat(index).color;
    switch (action.type) {
      case "roll_dice":
        this.broadcastState(game.rollDice(player).autoEnded ? `${player}_rolled_no_moves` : `${player}_rolled`, now);
        return;

      case "make_move": {
        const { from, to } = action;
        const { gameOver } = game.makeMove(player, from, to);
        if (gameOver) this.finishGame(gameOver, now);
        else this.broadcastState(`${player}_moved`, now, { from, to });
        return;
      }

      case "undo_turn":
        game.undoTurn(player);
        this.broadcastState(`${player}_undid_turn`, now);
        return;

      case "end_turn":
        game.endTurn(player);
        this.broadcastState(`${player}_ended_turn`, now);
        return;

      case "offer_double": {
        const { newValue } = game.offerDouble(player);
        this.broadcast({ type: "double_offered", by: player, newValue });
        this.broadcastState(`${player}_offered_double`, now);
        return;
      }

      case "respond_double": {
        const { gameOver } = game.respondDouble(player, action.accept);
        if (gameOver) this.finishGame(gameOver, now);
        else this.broadcastState(`${player}_accepted_double`, now);
        return;
      }

      case "resign":
        this.settleResign(game.offerResign(player, action.winType, this.match.pointsToWin(opponentOf(player))), `${player}_offered_resignation`, now);
        return;

      case "respond_resign": {
        const isOwn = game.getResignOffer()?.by === player;
        this.settleResign(game.respondResign(player, action.accept), `${player}_${isOwn ? "withdrew" : "refused"}_resignation`, now);
        return;
      }

      case "next_game":
        if (game.turnPhase !== "game_over") {
          throw new RuleError("GAME_IN_PROGRESS", "Cannot start the next game before this one ends.");
        }
        if (this.match.isOver) throw new RuleError("MATCH_OVER", "The match is over. Request a rematch instead.");
        if (!this.vote(index)) {
          this.broadcastState(`${player}_ready_for_next_game`, now);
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
          this.broadcastState(`${player}_requested_rematch`, now);
          return;
        }
        // Swap colors for the rematch and start a fresh match. Who picked a color against the computer keeps it.
        if (!this.data.keepsColors) [this.seat(0).color, this.seat(1).color] = [this.seat(1).color, this.seat(0).color];
        this.match = new Match(this.match.length);
        if (this.clock) this.clock = TurnClock.forMatch(this.match.length);
        this.startGame(now);
        return;
    }
  }

  private settleResign(result: GameOverResult | null, otherwise: string, now: number): void {
    if (result) this.finishGame(result, now);
    else this.broadcastState(otherwise, now);
  }

  // ------------------------------------------------------------------
  // The computer
  // ------------------------------------------------------------------

  private isComputer(index: SeatIndex): boolean {
    return index === 1 && this.data.computerLevel !== undefined;
  }

  private computerLevel(): { computerLevel?: number } {
    return this.data.computerLevel ? { computerLevel: this.data.computerLevel } : {};
  }

  private startAgainstComputer(now: number): void {
    this.startGame(now);
    this.playComputer(now);
  }

  /** Does everything that the computer has to do now, such as its whole turn. The host stores the match once, afterwards. */
  private playComputer(now: number): void {
    const { computerLevel, isClosed } = this.data;
    if (!computerLevel || isClosed) return;
    const { color } = this.seat(1);
    if (this.playerToAct() !== color) return;
    const computer = this.options.computer?.(computerLevel);
    if (!computer) throw new Error("This server can't play the computer's side.");
    while (this.game && this.playerToAct() === color) {
      const { game } = this;
      const [position, match] = [game.serialize(), this.match.save()];
      const act = (action: GameAction) => this.apply(game, 1, action, now);
      const offer = game.getResignOffer();
      if (offer) act({ type: "respond_resign", accept: computer.acceptsResign(position, match, offer.winType, color) });
      else if (game.turnPhase === "double_response") act({ type: "respond_double", accept: computer.takesDouble(position, match) });
      else if (game.turnPhase === "roll") act({ type: canDouble(game) && computer.offersDouble(position, match) ? "offer_double" : "roll_dice" });
      else {
        for (const { from, to } of computer.chooseMoves(position, match)) act({ type: "make_move", from, to });
        if (game.turnPhase === "move") act({ type: "end_turn" });
      }
    }
  }

  /** Returns true once both players have voted. The computer is always ready. */
  private vote(index: SeatIndex): boolean {
    if (!this.data.votes.includes(index)) this.data.votes.push(index);
    return this.data.votes.length === 2 || this.data.computerLevel !== undefined;
  }

  private startGame(now: number): void {
    this.game = this.createGame();
    this.data.votes = [];
    this.data.nextGameAt = null;
    this.touch(now);
    for (const index of [0, 1] as const) {
      this.seat(index).sawStart = false;
      if (this.seat(index).connected) this.describeMatch(index, now);
    }
    this.options.send("watchers", this.describeGame(true, now));
  }

  /** A new game, with the dice that were prepared for it. */
  private createGame(): BackgammonGame {
    const { secret, seeds } = this.data.nextDice ?? prepareDice();
    const seedOf = (color: PlayerColor) => seeds[this.data.seats.findIndex((seat) => seat?.color === color)] ?? "";
    this.data.dice = { secret, whiteSeed: seedOf("white"), blackSeed: seedOf("black"), used: 0 };
    this.data.nextDice = prepareDice();
    return new BackgammonGame(this.options.rollDie ?? rollerOf(this.data.dice), false, this.match.isCubeInPlay);
  }

  /** A player's device adds its number to the next game's dice. One for another game, or a second one, doesn't count. */
  public addDiceSeed(index: SeatIndex, { hash, seed }: DiceSeed, now: number): void {
    const next = this.data.nextDice;
    if (next && !next.seeds[index] && hashOf(next.secret) === hash) next.seeds[index] = seed;
    if (this.data.computerLevel && !this.game) this.startAgainstComputer(now);
    else this.startIfReady(now);
  }

  private nextDiceHash(): { nextDiceHash?: string } {
    return this.data.nextDice && !this.options.rollDie ? { nextDiceHash: hashOf(this.data.nextDice.secret) } : {};
  }

  /**
   * What the dice of the game that just ended followed from, or undefined when its rolls can't be checked. That's so
   * in a game that an older version of the server began, or went on with after a rollback.
   */
  private revealDice(events: readonly GameEvent[]): DiceProof | undefined {
    if (!this.data.dice || this.options.rollDie) return undefined;
    const { used: _, ...dice } = this.data.dice;
    const proof = { hash: hashOf(dice.secret), ...dice };
    return isProven(events, proof) ? proof : undefined;
  }

  /** Gives the whole match to the other player. */
  private forfeit(loser: SeatIndex, reason: MatchLoss, now: number): void {
    if (!this.game) throw new Error("The match hasn't started.");
    if (this.game.turnPhase === "game_over") {
      // Between two games, the next one is lost right after its opening roll, so that there is a record of how the match ended.
      this.match.startNextGame();
      this.game = this.createGame();
    }
    const points = this.match.pointsToWin(this.seat(other(loser)).color);
    const result = this.game.forfeit(this.seat(loser).color, points, reason);
    this.recordGame(result, now);
    this.match.recordResult(result);
    this.data.votes = [];
  }

  private finishGame(result: GameOverResult, now: number): void {
    this.beginForReal();
    this.recordGame(result, now);
    this.match.recordResult(result);
    this.data.votes = [];
    if (this.clock && !this.match.isOver) this.data.nextGameAt = now + NEXT_GAME_MS;
    this.announceResult(now);
  }

  private announceResult(now: number): void {
    for (const place of [0, 1, "watchers"] as const) this.sendResult(place, now);
  }

  /** Has to come before the result changes the score. */
  private recordGame(result: GameOverResult, now: number): void {
    const events = this.game?.getEvents();
    if (!this.game || !events) return;
    const names = { whiteName: this.nameOf("white"), blackName: this.nameOf("black"), ...(this.data.computerLevel ? { opponentDetail: `level ${this.data.computerLevel}` } : {}) };
    const matchId = (this.data.id ??= crypto.randomUUID());
    this.data.recorded = (this.data.recorded ?? 0) + 1;
    this.options.keepGame?.({
      id: `${matchId}:${this.data.recorded}`,
      matchId,
      record: createRecord(events, result, this.match.save(), names, this.game.cubeEnabled, now, this.revealDice(events)),
      players: this.data.seats.flatMap((seat) => (seat?.playerId ? [{ color: seat.color, playerId: seat.playerId }] : [])),
    });
  }

  /** Ends the match and tells everyone. */
  private close(leaver: SeatIndex | null, now: number): void {
    this.data.isClosed = true;
    this.data.leftBy = leaver;
    this.data.updatedAt = now;
    this.data.expiresAt = now + CLOSED_MEMORY_MS;
    this.data.nextGameAt = null;
    delete this.data.start;
    this.clock?.runFor(null, now);
    const { calledOff } = this.data;
    const winner = this.wasLeft ? this.game?.getGameOverResult()?.winner : undefined;
    const number = this.lastPlayedGame();
    const message = { type: "match_closed" as const, opponentLeft: leaver !== null, ...(winner ? { winner } : {}), ...(number ? { number } : {}) };
    this.data.seats.forEach((seat, index) => {
      if (!seat) return;
      const news = calledOff === undefined ? message : { ...message, calledOff: calledOff === index ? ("you" as const) : ("opponent" as const) };
      if (seat.connected) this.options.send(index as SeatIndex, index === leaver ? { ...news, opponentLeft: false } : news);
      seat.connected = false;
    });
    this.options.send("watchers", message);
  }

  /** The number of the last finished game that is worth looking at, or 0. Giving up before any move leaves a record without one. */
  private lastPlayedGame(): number {
    if (!isPermanent(this.data.code) || !this.data.recorded) return 0;
    const isEmpty = this.wasLeft && !this.game?.getEvents()?.some(({ type }) => type === EventType.move);
    return this.data.recorded - (isEmpty ? 1 : 0);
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
  private describeMatch(index: SeatIndex, now: number): void {
    if (!this.game) throw new Error("The match hasn't started.");
    const seat = this.seat(index);
    const opponent = this.seat(other(index));
    const isNew = !seat.sawStart;
    seat.sawStart = true;
    if (opponent.sawStart && !this.data.start && !this.data.computerLevel) this.data.bothArrived = true;
    this.options.send(index, {
      type: isNew ? "match_started" : "match_resumed",
      roomCode: this.data.code,
      playerColor: seat.color,
      opponentName: opponent.name,
      opponentIsHere: opponent.connected,
      ...this.computerLevel(),
      bothArrived: this.data.bothArrived ?? false,
      state: this.game.serialize(),
      match: this.match.serialize(),
      ...this.nextDiceHash(),
      ...this.timeLeft(now),
    });
  }

  /** Repeats how the current game ended, if it has. */
  private sendResult(to: Place, now: number): void {
    const result = this.describeResult(now);
    if (result) this.options.send(to, result);
  }

  private describeResult(now: number): ServerMessage | null {
    const result = this.game?.getGameOverResult();
    if (!this.game || !result) return null;
    return {
      type: "game_over",
      ...result,
      state: this.game.serialize(),
      match: this.match.serialize(),
      ...(isPermanent(this.data.code) && this.data.recorded ? { number: this.data.recorded } : {}),
      ...this.timeLeft(now),
    };
  }

  /** The current game from no one's side. */
  private describeGame(isNewGame: boolean, now: number): ServerMessage {
    if (!this.game) throw new Error("The match hasn't started.");
    return {
      type: "watching",
      roomCode: this.data.code,
      whiteName: this.nameOf("white"),
      blackName: this.nameOf("black"),
      ...this.computerLevel(),
      isNewGame,
      state: this.game.serialize(),
      match: this.match.serialize(),
      ...this.timeLeft(now),
    };
  }

  /** Lets the opponent know that a player came or went. */
  private announcePresence(index: SeatIndex): void {
    if (!this.game) return;
    this.options.send(other(index), { type: "opponent_presence", isHere: this.seat(index).connected });
  }

  private broadcastState(lastEvent: string, now: number, move?: Move): void {
    if (!this.game) return;
    this.broadcast({ type: "state_update", state: this.game.serialize(), lastEvent, ...(move ? { move } : {}), ...this.timeLeft(now) });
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
