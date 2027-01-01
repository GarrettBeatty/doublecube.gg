import {
  BLACK_BAR,
  BLACK_OFF,
  CubeOwner,
  MatchLoss,
  Move,
  PlayerColor,
  ResignOffer,
  SerializedBoardState,
  TurnPhase,
  WHITE_BAR,
  WHITE_OFF,
  WinType,
} from "./protocol.js";
import { EventType, gameEvent, type GameEvent } from "./record.js";

export type DieRoller = () => number;

export class RuleError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "RuleError";
    this.code = code;
  }
}

export interface GameOverResult {
  winner: PlayerColor;
  winType: WinType;
  pointsAwarded: number;
  /** Set when a player lost the whole match without playing it out. Missing otherwise, and in older games. */
  endedBy?: MatchLoss;
}

interface BoardPosition {
  points: number[];
  whiteBar: number;
  blackBar: number;
  whiteOff: number;
  blackOff: number;
}

interface TurnSnapshot extends BoardPosition {
  remainingDice: number[];
}

/** Everything needed to carry on with a game later. */
export interface SavedGame {
  state: Omit<SerializedBoardState, "legalMoves">;
  turnStart: TurnSnapshot | null;
  result: GameOverResult | null;
  /** Missing in games that began before the server kept them. */
  events?: GameEvent[] | null;
  /** The most that was offered and refused this turn, as in {@link WIN_FACTORS}. Missing when nothing was. */
  refusedResign?: number;
}

interface MoveOption {
  from: number;
  to: number;
  die: number;
}

const MAX_DOUBLING_CUBE = 64;

/** How many times the cube's value a game costs. */
const WIN_FACTORS: Record<WinType, number> = { normal: 1, gammon: 2, backgammon: 3 };

/** A fair die from the system's secure random numbers, which nobody can predict from earlier rolls. */
function defaultRollDie(): number {
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte);
  while (byte[0] >= 252); // The largest multiple of 6, so that every face is equally likely.
  return (byte[0] % 6) + 1;
}

export function opponentOf(color: PlayerColor): PlayerColor {
  return color === "white" ? "black" : "white";
}

export function createInitialPoints(): number[] {
  const points = new Array<number>(24).fill(0);
  // White moves 0 -> 23 (positive counts)
  points[0] = 2;
  points[11] = 5;
  points[16] = 3;
  points[18] = 5;

  // Black moves 23 -> 0 (negative counts)
  points[23] = -2;
  points[12] = -5;
  points[7] = -3;
  points[5] = -5;

  return points;
}

function clonePosition(pos: BoardPosition): BoardPosition {
  return {
    points: [...pos.points],
    whiteBar: pos.whiteBar,
    blackBar: pos.blackBar,
    whiteOff: pos.whiteOff,
    blackOff: pos.blackOff,
  };
}

function positionKey(pos: BoardPosition, remainingDice: number[]): string {
  return `${pos.points.join(",")}|${pos.whiteBar}|${pos.blackBar}|${pos.whiteOff}|${pos.blackOff}|${remainingDice.join(",")}`;
}

function removeOneDie(dice: number[], die: number): number[] {
  const idx = dice.indexOf(die);
  if (idx === -1) return [...dice];
  return [...dice.slice(0, idx), ...dice.slice(idx + 1)];
}

function isPointOpenFor(points: number[], index: number, player: PlayerColor): boolean {
  if (index < 0 || index > 23) return false;
  return player === "white" ? points[index] >= -1 : points[index] <= 1;
}

function canBearOff(pos: BoardPosition, player: PlayerColor): boolean {
  if (player === "white") {
    if (pos.whiteBar > 0) return false;
    for (let i = 0; i < 18; i++) {
      if (pos.points[i] > 0) return false;
    }
    return true;
  } else {
    if (pos.blackBar > 0) return false;
    for (let i = 6; i < 24; i++) {
      if (pos.points[i] < 0) return false;
    }
    return true;
  }
}

function isFurthestCheckerInHome(pos: BoardPosition, player: PlayerColor, pointIndex: number): boolean {
  if (player === "white") {
    // White home is 18..23; furthest from bearing off (24) is lowest index
    for (let i = 18; i < pointIndex; i++) {
      if (pos.points[i] > 0) return false;
    }
    return true;
  } else {
    // Black home is 0..5; furthest from bearing off (-1) is highest index
    for (let i = pointIndex + 1; i <= 5; i++) {
      if (pos.points[i] < 0) return false;
    }
    return true;
  }
}

function getSingleDieMoves(pos: BoardPosition, player: PlayerColor, die: number): Move[] {
  const moves: Move[] = [];

  if (player === "white") {
    if (pos.whiteBar > 0) {
      const target = die - 1;
      if (isPointOpenFor(pos.points, target, "white")) {
        moves.push({ from: WHITE_BAR, to: target });
      }
      return moves;
    }

    const bearOffAllowed = canBearOff(pos, "white");
    for (let p = 0; p < 24; p++) {
      if (pos.points[p] <= 0) continue;
      const target = p + die;
      if (target < 24) {
        if (isPointOpenFor(pos.points, target, "white")) {
          moves.push({ from: p, to: target });
        }
      } else if (bearOffAllowed) {
        if (target === 24 || isFurthestCheckerInHome(pos, "white", p)) {
          moves.push({ from: p, to: WHITE_OFF });
        }
      }
    }
  } else {
    if (pos.blackBar > 0) {
      const target = 24 - die;
      if (isPointOpenFor(pos.points, target, "black")) {
        moves.push({ from: BLACK_BAR, to: target });
      }
      return moves;
    }

    const bearOffAllowed = canBearOff(pos, "black");
    for (let p = 23; p >= 0; p--) {
      if (pos.points[p] >= 0) continue;
      const target = p - die;
      if (target >= 0) {
        if (isPointOpenFor(pos.points, target, "black")) {
          moves.push({ from: p, to: target });
        }
      } else if (bearOffAllowed) {
        if (target === -1 || isFurthestCheckerInHome(pos, "black", p)) {
          moves.push({ from: p, to: BLACK_OFF });
        }
      }
    }
  }

  return moves;
}

function applySingleStep(pos: BoardPosition, player: PlayerColor, move: Move): BoardPosition {
  const next = clonePosition(pos);

  if (player === "white") {
    if (move.from === WHITE_BAR) {
      next.whiteBar -= 1;
    } else {
      next.points[move.from] -= 1;
    }

    if (move.to === WHITE_OFF) {
      next.whiteOff += 1;
    } else {
      if (next.points[move.to] === -1) {
        next.points[move.to] = 1;
        next.blackBar += 1;
      } else {
        next.points[move.to] += 1;
      }
    }
  } else {
    if (move.from === BLACK_BAR) {
      next.blackBar -= 1;
    } else {
      next.points[move.from] += 1;
    }

    if (move.to === BLACK_OFF) {
      next.blackOff += 1;
    } else {
      if (next.points[move.to] === 1) {
        next.points[move.to] = -1;
        next.whiteBar += 1;
      } else {
        next.points[move.to] -= 1;
      }
    }
  }

  return next;
}

/** How many dice a turn can use if it starts with the step that led here. Taking off the last checker wins, so it's always enough. */
function diceUsedFrom(next: BoardPosition, player: PlayerColor, remainingDice: number[], die: number, memo: Map<string, number>): number {
  if ((player === "white" ? next.whiteOff : next.blackOff) === 15) return remainingDice.length;
  return 1 + findMaxDicePlayable(next, player, removeOneDie(remainingDice, die), memo);
}

function findMaxDicePlayable(
  pos: BoardPosition,
  player: PlayerColor,
  remainingDice: number[],
  memo: Map<string, number>,
): number {
  if (remainingDice.length === 0) return 0;

  const key = positionKey(pos, remainingDice);
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  let best = 0;
  const uniqueDice = Array.from(new Set(remainingDice));

  for (const die of uniqueDice) {
    for (const move of getSingleDieMoves(pos, player, die)) {
      const count = diceUsedFrom(applySingleStep(pos, player, move), player, remainingDice, die, memo);
      if (count > best) {
        best = count;
        if (best === remainingDice.length) {
          memo.set(key, best);
          return best;
        }
      }
    }
  }

  memo.set(key, best);
  return best;
}

function computeLegalMoveOptions(
  pos: BoardPosition,
  player: PlayerColor,
  remainingDice: number[],
): MoveOption[] {
  if (remainingDice.length === 0) return [];

  const memo = new Map<string, number>();
  const maxDice = findMaxDicePlayable(pos, player, remainingDice, memo);
  if (maxDice === 0) return [];

  const options: MoveOption[] = [];
  const uniqueDice = Array.from(new Set(remainingDice));

  for (const die of uniqueDice) {
    for (const move of getSingleDieMoves(pos, player, die)) {
      if (diceUsedFrom(applySingleStep(pos, player, move), player, remainingDice, die, memo) === maxDice) {
        options.push({ from: move.from, to: move.to, die });
      }
    }
  }

  // Higher-die-only rule: when two different dice are available and only 1 die
  // can be played in total, the player must play the higher die if possible.
  if (maxDice === 1 && remainingDice.length === 2 && remainingDice[0] !== remainingDice[1]) {
    const higherDie = Math.max(remainingDice[0], remainingDice[1]);
    const higherOptions = options.filter((opt) => opt.die === higherDie);
    if (higherOptions.length > 0) {
      return higherOptions;
    }
  }

  return options;
}

/** Whether the player whose turn it is may double before rolling. */
export function canDouble(game: BackgammonGame): boolean {
  return game.cubeEnabled && game.turnPhase === "roll" && (game.cubeOwner === "none" || game.cubeOwner === game.turn) && game.doublingCube < 64;
}

export class BackgammonGame {
  public points: number[];
  public whiteBar: number;
  public blackBar: number;
  public whiteOff: number;
  public blackOff: number;
  public turn: PlayerColor;
  public dice: number[];
  public remainingDice: number[];
  public doublingCube: number;
  public cubeOwner: CubeOwner;
  public cubeEnabled: boolean;
  public pendingDouble: boolean;
  public turnPhase: TurnPhase;

  private readonly rollDie: DieRoller;
  private turnStartSnapshot: TurnSnapshot | null = null;
  private gameOverResult: GameOverResult | null = null;
  /** Everything that happened since the start, leaving out moves that were taken back. Null when the start is unknown. */
  private events: GameEvent[] | null = [];
  private resignOffer: ResignOffer | null = null;
  private refusedResign = 0;

  constructor(rollDie: DieRoller = defaultRollDie, skipOpeningRoll = false, cubeEnabled = true) {
    this.rollDie = rollDie;
    this.points = createInitialPoints();
    this.whiteBar = 0;
    this.blackBar = 0;
    this.whiteOff = 0;
    this.blackOff = 0;
    this.turn = "white";
    this.dice = [];
    this.remainingDice = [];
    this.doublingCube = 1;
    this.cubeOwner = "none";
    this.cubeEnabled = cubeEnabled;
    this.pendingDouble = false;
    this.turnPhase = "roll";

    if (!skipOpeningRoll) {
      this.performOpeningRoll();
    }
  }

  private getPosition(): BoardPosition {
    return {
      points: this.points,
      whiteBar: this.whiteBar,
      blackBar: this.blackBar,
      whiteOff: this.whiteOff,
      blackOff: this.blackOff,
    };
  }

  private saveTurnSnapshot(): void {
    this.turnStartSnapshot = {
      points: [...this.points],
      whiteBar: this.whiteBar,
      blackBar: this.blackBar,
      whiteOff: this.whiteOff,
      blackOff: this.blackOff,
      remainingDice: [...this.remainingDice],
    };
  }

  /**
   * Performs the opening roll: 1 die for White and 1 for Black, automatically
   * rerolling ties. The higher roller moves first using those two dice.
   */
  public performOpeningRoll(): void {
    let whiteDie = this.rollDie();
    let blackDie = this.rollDie();
    while (whiteDie === blackDie) {
      whiteDie = this.rollDie();
      blackDie = this.rollDie();
    }

    this.turn = whiteDie > blackDie ? "white" : "black";
    this.dice = [whiteDie, blackDie];
    this.remainingDice = [whiteDie, blackDie];
    this.turnPhase = "move";
    this.logRoll();
    this.saveTurnSnapshot();
  }

  /**
   * Loads an arbitrary state (useful for unit tests and deterministic scenarios).
   */
  public loadState(partial: Partial<SerializedBoardState>): void {
    if (partial.points) {
      if (partial.points.length !== 24) {
        throw new Error("points must have length 24");
      }
      this.points = [...partial.points];
    }
    if (partial.whiteBar !== undefined) this.whiteBar = partial.whiteBar;
    if (partial.blackBar !== undefined) this.blackBar = partial.blackBar;
    if (partial.whiteOff !== undefined) this.whiteOff = partial.whiteOff;
    if (partial.blackOff !== undefined) this.blackOff = partial.blackOff;
    if (partial.turn !== undefined) this.turn = partial.turn;
    if (partial.dice !== undefined) this.dice = [...partial.dice];
    if (partial.remainingDice !== undefined) this.remainingDice = [...partial.remainingDice];
    if (partial.doublingCube !== undefined) this.doublingCube = partial.doublingCube;
    if (partial.cubeOwner !== undefined) this.cubeOwner = partial.cubeOwner;
    if (partial.cubeEnabled !== undefined) this.cubeEnabled = partial.cubeEnabled;
    if (partial.pendingDouble !== undefined) this.pendingDouble = partial.pendingDouble;
    if (partial.turnPhase !== undefined) this.turnPhase = partial.turnPhase;
    this.gameOverResult = null;
    this.events = null;
    if (this.turnPhase === "move") {
      this.saveTurnSnapshot();
    } else {
      this.turnStartSnapshot = null;
    }
  }

  public save(): SavedGame {
    const { legalMoves: _, ...state } = this.serialize();
    return structuredClone({
      state,
      turnStart: this.turnStartSnapshot,
      result: this.gameOverResult,
      events: this.events,
      ...(this.refusedResign ? { refusedResign: this.refusedResign } : {}),
    });
  }

  public static restore(saved: SavedGame, rollDie?: DieRoller): BackgammonGame {
    const game = new BackgammonGame(rollDie, true);
    game.loadState(saved.state);
    game.turnStartSnapshot = structuredClone(saved.turnStart);
    game.gameOverResult = structuredClone(saved.result);
    game.events = structuredClone(saved.events ?? null);
    game.resignOffer = structuredClone(saved.state.resignOffer ?? null);
    game.refusedResign = saved.refusedResign ?? 0;
    return game;
  }

  public getLegalMoves(): Move[] {
    if (this.turnPhase !== "move") return [];
    const options = computeLegalMoveOptions(this.getPosition(), this.turn, this.remainingDice);
    const seen = new Set<string>();
    const uniqueMoves: Move[] = [];

    for (const opt of options) {
      const key = `${opt.from}:${opt.to}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueMoves.push({ from: opt.from, to: opt.to });
      }
    }

    return uniqueMoves;
  }

  public rollDice(player: PlayerColor): { dice: number[]; autoEnded: boolean } {
    this.assertActivePlayer(player);
    if (this.turnPhase !== "roll") {
      throw new RuleError("INVALID_PHASE", `Cannot roll dice during phase "${this.turnPhase}".`);
    }

    const d1 = this.rollDie();
    const d2 = this.rollDie();
    this.dice = [d1, d2];
    this.remainingDice = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
    this.turnPhase = "move";
    this.logRoll();
    this.saveTurnSnapshot();

    // If no legal moves exist immediately after rolling, automatically pass the turn.
    if (this.getLegalMoves().length === 0) {
      this.events?.push(gameEvent("endTurn", player));
      this.refusedResign = 0;
      this.turn = opponentOf(this.turn);
      this.remainingDice = [];
      this.turnPhase = "roll";
      this.turnStartSnapshot = null;
      return { dice: [...this.dice], autoEnded: true };
    }

    return { dice: [...this.dice], autoEnded: false };
  }

  public makeMove(player: PlayerColor, from: number, to: number): { gameOver: GameOverResult | null } {
    this.assertActivePlayer(player);
    if (this.turnPhase !== "move") {
      throw new RuleError("INVALID_PHASE", `Cannot move during phase "${this.turnPhase}".`);
    }

    const options = computeLegalMoveOptions(this.getPosition(), this.turn, this.remainingDice);
    const matching = options.filter((opt) => opt.from === from && opt.to === to);

    if (matching.length === 0) {
      throw new RuleError("ILLEGAL_MOVE", `Move from ${from} to ${to} is not legal.`);
    }

    // Select which die to consume if multiple dice produce the same (from, to) bear-off.
    const exactDistance = player === "white" ? to - from : from - to;
    let chosen = matching.find((opt) => opt.die === exactDistance);
    if (!chosen) {
      // Overshoot bear-off: pick the smallest die among legal options so larger dice remain usable.
      chosen = matching.reduce((min, opt) => (opt.die < min.die ? opt : min), matching[0]);
    }

    const nextPos = applySingleStep(this.getPosition(), player, { from, to });
    this.points = nextPos.points;
    this.whiteBar = nextPos.whiteBar;
    this.blackBar = nextPos.blackBar;
    this.whiteOff = nextPos.whiteOff;
    this.blackOff = nextPos.blackOff;
    this.remainingDice = removeOneDie(this.remainingDice, chosen.die);
    this.events?.push(gameEvent("move", player, from, to, chosen.die));

    // Check win condition immediately when all 15 checkers are borne off.
    if (this.whiteOff === 15 || this.blackOff === 15) {
      const winner: PlayerColor = this.whiteOff === 15 ? "white" : "black";
      const winType = this.determineWinType(winner);
      const multiplier = winType === "backgammon" ? 3 : winType === "gammon" ? 2 : 1;
      this.remainingDice = [];
      this.turnPhase = "game_over";
      this.turnStartSnapshot = null;
      this.gameOverResult = {
        winner,
        winType,
        pointsAwarded: this.doublingCube * multiplier,
      };
      return { gameOver: this.gameOverResult };
    }

    return { gameOver: null };
  }

  public undoTurn(player: PlayerColor): void {
    this.assertActivePlayer(player);
    if (this.turnPhase !== "move" || !this.turnStartSnapshot) {
      throw new RuleError("CANNOT_UNDO", "Undo is only available during your move phase.");
    }

    this.points = [...this.turnStartSnapshot.points];
    this.whiteBar = this.turnStartSnapshot.whiteBar;
    this.blackBar = this.turnStartSnapshot.blackBar;
    this.whiteOff = this.turnStartSnapshot.whiteOff;
    this.blackOff = this.turnStartSnapshot.blackOff;
    this.remainingDice = [...this.turnStartSnapshot.remainingDice];
    while (this.events?.at(-1)?.type === EventType.move) this.events.pop();
  }

  public endTurn(player: PlayerColor): void {
    this.assertActivePlayer(player);
    if (this.turnPhase !== "move") {
      throw new RuleError("INVALID_PHASE", `Cannot end turn during phase "${this.turnPhase}".`);
    }

    if (this.getLegalMoves().length > 0) {
      throw new RuleError("MOVES_REMAINING", "You must use all playable dice before ending your turn.");
    }

    this.events?.push(gameEvent("endTurn", player));
    this.refusedResign = 0;
    this.turn = opponentOf(this.turn);
    this.remainingDice = [];
    this.turnPhase = "roll";
    this.turnStartSnapshot = null;
  }

  public offerDouble(player: PlayerColor): { newValue: number } {
    this.assertActivePlayer(player);
    if (this.turnPhase !== "roll") {
      throw new RuleError("INVALID_PHASE", "You can only offer a double before rolling the dice.");
    }
    if (!this.cubeEnabled) {
      throw new RuleError("CUBE_DISABLED", "The doubling cube is not in play this game.");
    }
    if (this.pendingDouble) {
      throw new RuleError("DOUBLE_PENDING", "A double offer is already pending.");
    }
    if (this.cubeOwner !== "none" && this.cubeOwner !== player) {
      throw new RuleError("NOT_CUBE_OWNER", "You do not own the doubling cube.");
    }
    if (this.doublingCube >= MAX_DOUBLING_CUBE) {
      throw new RuleError("MAX_CUBE_REACHED", `Doubling cube is already at maximum (${MAX_DOUBLING_CUBE}).`);
    }

    this.events?.push(gameEvent("double", player));
    this.pendingDouble = true;
    this.turnPhase = "double_response";
    return { newValue: this.doublingCube * 2 };
  }

  public respondDouble(player: PlayerColor, accept: boolean): { gameOver: GameOverResult | null } {
    if (this.turnPhase !== "double_response" || !this.pendingDouble) {
      throw new RuleError("NO_PENDING_DOUBLE", "There is no pending double offer to respond to.");
    }
    if (player === this.turn) {
      throw new RuleError("NOT_RESPONDER", "You cannot respond to your own double offer.");
    }

    this.pendingDouble = false;
    this.events?.push(gameEvent(accept ? "take" : "drop", player));

    if (accept) {
      this.doublingCube *= 2;
      this.cubeOwner = player;
      this.turnPhase = "roll";
      return { gameOver: null };
    }

    // Declining a double awards the pre-double cube value to the offering player.
    this.turnPhase = "game_over";
    this.remainingDice = [];
    this.gameOverResult = {
      winner: this.turn,
      winType: "normal",
      pointsAwarded: this.doublingCube,
    };
    return { gameOver: this.gameOverResult };
  }

  /** The offer that waits for an answer. */
  public getResignOffer(): ResignOffer | null {
    return this.resignOffer;
  }

  /**
   * Offers to lose the game. Returns the result when that ends it at once, because the opponent couldn't win more.
   * @param pointsToWin What the opponent still needs to win the match.
   */
  public offerResign(player: PlayerColor, winType: WinType, pointsToWin: number): GameOverResult | null {
    if (this.turnPhase === "game_over") throw new RuleError("GAME_ALREADY_OVER", "Game is already over.");
    this.assertNoResignOffer();
    if (this.pendingDouble) throw new RuleError("DOUBLE_PENDING", "The double has to be answered first.");
    const factor = WIN_FACTORS[winType];
    // Whoever has borne off a checker can't lose a gammon any more.
    const isSafe = (player === "white" ? this.whiteOff : this.blackOff) > 0;
    if (isSafe || winType === "backgammon" || factor * this.doublingCube >= pointsToWin) {
      return this.resign(player, isSafe ? "normal" : winType);
    }
    if (factor <= this.refusedResign) {
      throw new RuleError("RESIGN_REFUSED", "That was already refused. Offer more, or play on.");
    }
    this.resignOffer = { by: player, winType };
    return null;
  }

  /** Accepting ends the game. The player who offered can only take the offer back, by not accepting. */
  public respondResign(player: PlayerColor, accept: boolean): GameOverResult | null {
    const offer = this.resignOffer;
    if (!offer) throw new RuleError("NO_RESIGN_OFFER", "Nobody is offering to resign.");
    if (accept) {
      if (player === offer.by) throw new RuleError("NOT_RESPONDER", "Your opponent has to accept that.");
      return this.resign(offer.by, offer.winType);
    }
    this.resignOffer = null;
    // Also when it was taken back: otherwise offers could go back and forth without end.
    this.refusedResign = WIN_FACTORS[offer.winType];
    return null;
  }

  /** Loses the game without asking anyone. */
  public resign(player: PlayerColor, winType: WinType = "normal"): GameOverResult {
    if (this.turnPhase === "game_over") {
      throw new RuleError("GAME_ALREADY_OVER", "Game is already over.");
    }

    this.events?.push(gameEvent("resign", player, WIN_FACTORS[winType]));
    this.resignOffer = null;
    this.pendingDouble = false;
    this.remainingDice = [];
    this.turnPhase = "game_over";
    this.turnStartSnapshot = null;
    this.gameOverResult = {
      winner: opponentOf(player),
      winType,
      pointsAwarded: this.doublingCube * WIN_FACTORS[winType],
    };
    return this.gameOverResult;
  }

  /** The player loses the match, not only this game, so the other one gets all the points that are left to win. */
  public forfeit(player: PlayerColor, points: number, endedBy: MatchLoss): GameOverResult {
    this.gameOverResult = { ...this.resign(player), pointsAwarded: points, endedBy };
    return this.gameOverResult;
  }

  /** What a replay needs, or null when the game's beginning wasn't kept. */
  public getEvents(): readonly GameEvent[] | null {
    return this.events;
  }

  private logRoll(): void {
    this.events?.push(gameEvent("roll", this.turn, Math.max(...this.dice), Math.min(...this.dice)));
  }

  public getGameOverResult(): GameOverResult | null {
    return this.gameOverResult;
  }

  public serialize(): SerializedBoardState {
    return {
      points: [...this.points],
      whiteBar: this.whiteBar,
      blackBar: this.blackBar,
      whiteOff: this.whiteOff,
      blackOff: this.blackOff,
      turn: this.turn,
      dice: [...this.dice],
      remainingDice: [...this.remainingDice],
      doublingCube: this.doublingCube,
      cubeOwner: this.cubeOwner,
      cubeEnabled: this.cubeEnabled,
      pendingDouble: this.pendingDouble,
      turnPhase: this.turnPhase,
      legalMoves: this.getLegalMoves(),
      ...(this.resignOffer ? { resignOffer: { ...this.resignOffer } } : {}),
    };
  }

  private assertNoResignOffer(): void {
    if (this.resignOffer) throw new RuleError("RESIGN_PENDING", "Someone is offering to resign. That needs an answer first.");
  }

  private assertActivePlayer(player: PlayerColor): void {
    if (this.turnPhase === "game_over") {
      throw new RuleError("GAME_OVER", "The game has already ended.");
    }
    this.assertNoResignOffer();
    if (player !== this.turn) {
      throw new RuleError("NOT_YOUR_TURN", `It is currently ${this.turn}'s turn.`);
    }
  }

  private determineWinType(winner: PlayerColor): WinType {
    if (winner === "white") {
      if (this.blackOff > 0) return "normal";
      const blackInWhiteHome = this.points.slice(18, 24).some((count) => count < 0);
      if (this.blackBar > 0 || blackInWhiteHome) return "backgammon";
      return "gammon";
    } else {
      if (this.whiteOff > 0) return "normal";
      const whiteInBlackHome = this.points.slice(0, 6).some((count) => count > 0);
      if (this.whiteBar > 0 || whiteInBlackHome) return "backgammon";
      return "gammon";
    }
  }
}
