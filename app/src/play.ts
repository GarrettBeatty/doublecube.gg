import { Match, type SavedMatch } from "../../server/src/match";
import { MATCH_LENGTHS, type MatchLength, type Move, type PlayerColor, type WinType } from "../../server/src/protocol";
import { createRecord, EventType } from "../../server/src/record";
import { BackgammonGame, opponentOf, RuleError, type GameOverResult, type SavedGame } from "../../server/src/rules";
import { Automatic, canDouble } from "./automatic";
import { Board, indexOf, placeOf, type Place } from "./board";
import { celebrate } from "./confetti";
import { think } from "./engine/think";
import { describePlay } from "./engine/notation";
import { feel } from "./feel";
import { describeMatch, rememberMatch, SAVE_KEY, saveGame, swapWithEarlier } from "./history";
import { levelOfOldName } from "./unity-games";
import { isOff, pathsFrom, quickMove, resignChoices, swapDice, targetsFrom, undoLast, withHits, type PlayedMove } from "./paths";
import { ask, asStep, find, LEVEL_COUNT, percent, points, showPlayers, wait, type Answer } from "./screen";
import { askAboutStatistics, HAS_WEBSITE, settings } from "./settings";
import { statistics } from "./statistics";

const FORCED = "Forced move.";
const STEP_MS = 190;
const PASS_MS = 1700;
const RESULT_MS = 1100;
const WIN_NAMES: Record<WinType, string> = { normal: "Single game", gammon: "Gammon", backgammon: "Backgammon" };
const FACTORS: Record<WinType, number> = { normal: 1, gammon: 2, backgammon: 3 };
const COMPUTER: PlayerColor = "black";

interface Turn { player: PlayerColor; moves: PlayedMove[] }
export interface Saved {
  match: SavedMatch;
  game: SavedGame;
  moves?: PlayedMove[];
  lastTurn?: Turn | null;
  /** The computer's, from 1 to 5. Missing in pass and play. */
  level?: number | null;
  /** When the last game ended, which is how its replay is found. */
  finishedAt?: number;
  /** Checkers moved in the finished games of this match, for the statistics. */
  moveCount?: number;
}

const [main, undo, double, hint] = ["main", "undo", "double", "hint"].map((id) => find<HTMLButtonElement>(id));
const menu = find<HTMLDialogElement>("options");

let level: number | null = null;
let finishedAt = 0;
let moveCount = 0;
let match: Match;
let game: BackgammonGame;
/** This turn's moves so far, and the turn before it. */
let moves: PlayedMove[] = [];
let lastTurn: Turn | null = null;
/** While checkers move by themselves, or a turn passes. */
let isBusy = false;
/** Goes up with every new game, so that what an earlier one still had planned doesn't happen. */
let round = 0;

let isHinting = false;

const board = new Board(find("board"), find("table"), {
  pickUp(place) {
    const targets = isBusy ? [] : targetsFrom(game, place);
    if (targets.length > 0) feel.pickUp();
    return targets;
  },
  drop(from, to) {
    const steps = pathsFrom(game, indexOf(from, game.turn)).get(indexOf(to, game.turn));
    if (steps) void play(steps);
  },
  quickMove(from) {
    const move = quickMove(game, indexOf(from, game.turn));
    if (move) void play([move]);
  },
  tapDice() {
    if (isBusy) return;
    if (game.turnPhase === "roll") void roll();
    else if (swapDice(game)) { feel.click(); show(); }
  },
  tapCube() {
    if (!double.disabled && !double.hidden) offerDouble();
  },
});

const automatic = new Automatic({
  game: () => (isBusy || isComputer(game.turn) || game.getResignOffer() ? null : game),
  moveCount: () => moves.length,
  isInterrupted: () => document.hidden || board.isHeld || document.querySelector("dialog[open]") !== null,
  act: (step) => (step === "roll" ? void roll() : step === "done" ? endTurn() : void play([step])),
});

const nameOf = (color: PlayerColor) => (level === null ? (color === "white" ? "White" : "Black") : color === COMPUTER ? "Computer" : "You");
const isComputer = (color: PlayerColor) => level !== null && color === COMPUTER;
/** "You win", but "Computer wins" and "White wins". */
const does = (color: PlayerColor, verb: string) => `${nameOf(color)} ${nameOf(color) === "You" ? verb : `${verb}s`}`;

function hasBlot(point: number): boolean {
  return game.points[point] === (game.turn === "white" ? -1 : 1);
}

// ------------------------------------------------------------------
// Playing
// ------------------------------------------------------------------

async function play(steps: Move[]): Promise<void> {
  const thisRound = round;
  isBusy = true;
  const player = game.turn;
  for (const [i, { from, to }] of steps.entries()) {
    if (i > 0) await wait(STEP_MS);
    if (thisRound !== round) return;
    const hits = !isOff(to) && hasBlot(to);
    const { gameOver } = game.makeMove(player, from, to);
    moves.push({ from, to, hits });
    (hits ? feel.hit : isOff(to) ? feel.off : feel.move)();
    if (gameOver) return finish(gameOver);
    show();
  }
  // The computer goes on by itself.
  isBusy = isComputer(player);
  show();
}

/** Returns true when nothing can be moved, so that the turn passes. */
async function roll(): Promise<boolean> {
  const thisRound = round;
  const player = game.turn;
  const { dice, autoEnded } = game.rollDice(player);
  automatic.begin();
  feel.roll();
  if (!autoEnded) {
    show({ isNewRoll: true });
    return false;
  }
  lastTurn = { player, moves: [] };
  save();
  isBusy = true;
  board.showDice(dice, dice[0] === dice[1] ? [...dice, ...dice] : dice, player, true);
  refreshControls(`${nameOf(player)} rolled ${dice.join("-")} and can't move.`);
  await wait(PASS_MS);
  if (thisRound !== round) return true;
  isBusy = false;
  feel.turn();
  show();
  return true;
}

function endTurn(): void {
  lastTurn = { player: game.turn, moves };
  moves = [];
  game.endTurn(game.turn);
  feel.turn();
  show();
}

function offerDouble(): void {
  const player = game.turn;
  game.offerDouble(player);
  answerDouble(player);
}

/** Also when a saved game stopped there. */
function answerDouble(player: PlayerColor): void {
  save();
  if (!isComputer(opponentOf(player))) askAboutDouble(player, game.doublingCube * 2);
  else void considerDouble();
}

function askAboutDouble(player: PlayerColor, newValue: number): void {
  const other = opponentOf(player);
  const you = isComputer(player) ? "Play" : `${nameOf(other)}, play`;
  ask(`${does(player, "double")} to ${newValue}`, `${you} on for ${newValue}, or give up the game and lose ${points(newValue / 2)}?`, [
    { label: "Take", act: () => { game.respondDouble(other, true); feel.click(); show(); } },
    { label: "Drop", act: () => void finish(game.respondDouble(other, false).gameOver!) },
    { label: "Hint", help: async () => {
      const { chances, advice } = await think("position", game, match.save());
      return `${advice.shouldTake ? "Take" : "Drop"}: you'd win ${percent(1 - chances.win)} of games from here.`;
    } },
  ]);
}

function askToResign(): void {
  const player = game.turn;
  const toWin = match.pointsToWin(opponentOf(player));
  const choices = resignChoices(game, player, toWin);
  const winner = nameOf(opponentOf(player));
  const text = choices.length === 1
    ? `${winner} will score ${points(game.doublingCube)}.`
    : `${winner} can refuse if there's more to win by playing on. The biggest offer always ends the game.`;
  ask(level === null ? `${nameOf(player)}, resign this game?` : "Resign this game?", text, [
    ...choices.map((type) => ({
      label: choices.length === 1 ? "Resign" : `${WIN_NAMES[type]}: ${points(game.doublingCube * FACTORS[type])}`,
      isDanger: true,
      act: () => resign(player, type, toWin),
    })),
    { label: "Cancel", act: () => show() },
  ]);
}

function resign(player: PlayerColor, type: WinType, toWin: number): void {
  try {
    const result = game.offerResign(player, type, toWin);
    if (result) finish(result);
    else answerResign();
  } catch (error) {
    if (!(error instanceof RuleError)) throw error;
    refreshControls(error.message);
  }
}

function answerResign(): void {
  save();
  if (isComputer(opponentOf(game.getResignOffer()!.by))) void considerResign();
  else askAboutResign();
}

function askAboutResign(): void {
  const { by, winType } = game.getResignOffer()!;
  const other = opponentOf(by);
  ask(`${nameOf(by)} resigns`, `${WIN_NAMES[winType]}, which gives ${nameOf(other)} ${points(game.doublingCube * FACTORS[winType])}. Accept, or play on to win more?`, [
    { label: "Accept", act: () => finish(game.respondResign(other, true)!) },
    { label: "Play on", act: () => { game.respondResign(other, false); show(); } },
  ]);
}

async function finish(result: GameOverResult): Promise<void> {
  const thisRound = round;
  isBusy = true;
  finishedAt = Date.now();
  const names = { whiteName: nameOf("white"), blackName: nameOf("black"), ...(level === null ? {} : { opponentDetail: `level ${level}` }) };
  const events = game.getEvents();
  if (events) finishedAt = saveGame({ ...createRecord(events, result, match.save(), names, game.cubeEnabled, finishedAt), ...names });
  moveCount += events?.filter(({ type }) => type === EventType.move).length ?? 0;
  match.recordResult(result);
  if (match.isOver) statistics.matchEnded(level, result.winner, result.winType, moveCount);
  show();
  if (!isComputer(result.winner)) {
    feel.win();
    celebrate();
  }
  // A moment to see how the game ended.
  await wait(RESULT_MS);
  if (thisRound === round) announce(result);
}

function announce(result: GameOverResult): void {
  const kind = result.winType === "normal" ? "" : ` with a ${result.winType}`;
  const goOn = match.isOver ? askAboutStatistics : (next: () => void) => next();
  const score = `${nameOf("white")} ${match.whiteScore}, ${nameOf("black")} ${match.blackScore}`;
  const replay: Answer[] = finishedAt ? [{ label: "Review", act: () => goOn(() => location.assign(`?mode=replay&game=${finishedAt}&from=game&review=1`)) }] : [];
  if (match.isOver) ask(`${does(result.winner, "win")} the match${kind}`, score, [{ label: "New match", act: () => goOn(() => startMatch(match.length, level)) }, ...replay]);
  else ask(`${does(result.winner, "win")} ${points(result.pointsAwarded)}${kind}`, `${score}, playing to ${match.length}`, [{ label: "Next game", act: () => { match.startNextGame(); startGame(); } }, ...replay]);
}

// ------------------------------------------------------------------
// The computer
// ------------------------------------------------------------------

/** What the computer does, unless the match was left in the meantime. It thinks in the background, so the board never stutters. */
async function asComputer(act: (isCurrent: () => boolean) => Promise<void>): Promise<void> {
  const thisRound = round;
  isBusy = true;
  try {
    await act(() => thisRound === round);
  } catch (error) {
    if (thisRound !== round) return;
    console.error(error);
    ask("The computer got stuck", "Your match is saved. Loading the page again usually helps.", [{ label: "Load again", act: () => location.reload() }]);
  }
}

function takeComputerTurn(): Promise<void> {
  return asComputer(async (isCurrent) => {
    refreshControls();
    await wait(550);
    if (!isCurrent()) return;
    if (game.turnPhase === "roll") {
      if (canDouble(game) && (await think("offersDouble", game, match.save(), { level: level! }))) {
        if (!isCurrent()) return;
        isBusy = false;
        return offerDouble();
      }
      if (!isCurrent()) return;
      if (await roll()) return; // The turn has passed.
      isBusy = true;
      refreshControls(`Computer rolled ${game.dice.join("-")}.`);
    }
    // Thinks while the dice are still rolling.
    const [plan] = await Promise.all([think("moves", game, match.save(), { level: level! }), wait(680)]);
    for (const move of plan) {
      if (!isCurrent()) return;
      await play([move]);
      if (game.turnPhase === "game_over") return;
      isBusy = true;
      await wait(450);
    }
    await wait(300);
    if (!isCurrent()) return;
    isBusy = false;
    endTurn();
  });
}

function considerDouble(): Promise<void> {
  return asComputer(async (isCurrent) => {
    refreshControls("Computer is considering your double...");
    const [takes] = await Promise.all([think("takesDouble", game, match.save(), { level: level! }), wait(750)]);
    if (!isCurrent()) return;
    isBusy = false;
    const { gameOver } = game.respondDouble(COMPUTER, takes);
    if (gameOver) return finish(gameOver);
    show({ news: `Computer takes. The cube is now at ${game.doublingCube}.` });
  });
}

function considerResign(): Promise<void> {
  return asComputer(async (isCurrent) => {
    refreshControls("Computer is considering your offer...");
    const { winType } = game.getResignOffer()!;
    const [accepts] = await Promise.all([think("acceptsResign", game, match.save(), { level: level!, winType, me: COMPUTER }), wait(750)]);
    if (!isCurrent()) return;
    isBusy = false;
    const result = game.respondResign(COMPUTER, accepts);
    if (result) return finish(result);
    show({ news: "Computer refuses, and plays on to win more." });
  });
}

// ------------------------------------------------------------------
// Hints
// ------------------------------------------------------------------

/** What the engine would do here at full strength, and how the player stands. */
async function giveHint(): Promise<void> {
  if (hint.disabled || isHinting) return;
  const thisRound = round;
  const before = JSON.stringify(game.save());
  isHinting = true;
  feel.click();
  refreshControls("Thinking...");
  try {
    if (game.turnPhase === "move") {
      const best = await think("bestPlay", game, match.save());
      if (thisRound !== round || before !== JSON.stringify(game.save())) return;
      const steps = withHits(game, best.moves);
      board.showTrail(game.turn, steps.map(asStep), true);
      refreshControls(`Best: ${describePlay(steps, game.turn)}. ${percent(best.chances.win)} to win.`);
    } else {
      const { chances, advice } = await think("position", game, match.save());
      if (thisRound !== round || before !== JSON.stringify(game.save())) return;
      const text = !canDouble(game) ? "Roll the dice"
        : advice.isTooGood ? "Don't double, play on for a gammon"
        : !advice.shouldDouble ? "Don't double yet"
        : advice.shouldTake ? "Double, and expect them to take"
        : "Double, they should drop";
      refreshControls(`${text}. ${percent(chances.win)} to win.`);
    }
  } catch (error) {
    console.error(error);
    refreshControls("The hint didn't load. Please try again.");
  } finally {
    isHinting = false;
  }
}

function startMatch(length: MatchLength, computerLevel: number | null): void {
  match = new Match(length);
  level = computerLevel;
  moveCount = 0;
  statistics.matchStarted(level);
  startGame();
}

function startGame(): void {
  round++;
  isBusy = false;
  moves = [];
  lastTurn = null;
  finishedAt = 0;
  game = new BackgammonGame(undefined, false, match.isCubeInPlay);
  automatic.begin();
  feel.roll();
  const crawford = match.isCrawfordGame ? "Crawford game, no doubling. " : "";
  show({ isNewRoll: true, news: `${crawford}Opening roll ${game.dice.join("-")}: ${does(game.turn, "move")} first.` });
}

// ------------------------------------------------------------------
// The screen
// ------------------------------------------------------------------

function show({ isNewRoll = false, news }: { isNewRoll?: boolean; news?: string } = {}): void {
  const state = game.serialize();
  if (state.turnPhase !== "game_over") board.flip(level === null && state.turn === "black" && settings.flips);
  board.show(state);
  // Before a roll, the last one stays there to be tapped.
  board.showDice(state.turnPhase === "game_over" ? [] : state.dice, state.remainingDice, state.turn, isNewRoll);
  board.markMovable(isBusy || isComputer(state.turn) ? [] : state.legalMoves.map((move) => placeOf(move.from, "from")));
  const trail = moves.length === 0 && state.turnPhase !== "game_over" ? lastTurn : null;
  board.showTrail(trail?.player ?? "white", trail?.moves.map(asStep) ?? []);
  showPlayers(state, match, { white: nameOf("white"), black: nameOf("black") }, state.turnPhase !== "game_over");
  const isForced = automatic.plan();
  refreshControls(news ?? (isForced ? FORCED : undefined));
  save();
  if (!isBusy && isComputer(state.turn) && (state.turnPhase === "roll" || state.turnPhase === "move") && !game.getResignOffer()) void takeComputerTurn();
}

function refreshControls(news?: string): void {
  const { turnPhase, turn } = game;
  const isMoving = turnPhase === "move";
  const isDone = isMoving && game.getLegalMoves().length === 0;
  main.textContent = isMoving ? "Done" : "Roll";
  main.disabled = isBusy || (isMoving ? !isDone : turnPhase !== "roll");
  undo.disabled = isBusy || !isMoving || moves.length === 0;
  double.hidden = !game.cubeEnabled;
  double.disabled = isBusy || !canDouble(game);
  hint.disabled = isBusy || isDone || (turnPhase !== "roll" && !isMoving);
  const turnText = level === null ? `${nameOf(turn)}'s turn.` : isComputer(turn) ? "Computer's turn." : "Your turn.";
  const problem = isDone && game.remainingDice.length > 0 ? "No more moves. End your turn." : "";
  const line = find("news");
  line.textContent = news || problem || (turnPhase === "game_over" ? "" : turnText);
  // The boxes at the top show whose turn it is, so that is only said to those who can't see them.
  line.classList.toggle("unseen", !news && !problem);
}

// ------------------------------------------------------------------
// Keeping the match
// ------------------------------------------------------------------

function save(): void {
  const saved: Saved = { match: match.save(), game: game.save(), moves, lastTurn, level, finishedAt, moveCount };
  localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
  rememberMatch(match.isOver ? null : describeMatch(level, match));
}

function load(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as Saved | null;
  } catch {
    return null;
  }
}

/** Goes on with the saved match. False when there is none. */
function resume(): boolean {
  try {
    const saved = load();
    if (!saved) return false;
    match = Match.restore(saved.match);
    game = BackgammonGame.restore(saved.game);
    moves = saved.moves ?? [];
    lastTurn = saved.lastTurn ?? null;
    level = saved.level ?? null;
    finishedAt = saved.finishedAt ?? 0;
    moveCount = saved.moveCount ?? 0;
  } catch {
    return false;
  }
  round++;
  isBusy = false;
  show();
  const result = game.getGameOverResult();
  if (result) announce(result);
  else if (game.pendingDouble) answerDouble(game.turn);
  else if (game.getResignOffer()) answerResign();
  return true;
}

// ------------------------------------------------------------------
// Buttons
// ------------------------------------------------------------------

main.addEventListener("click", () => (game.turnPhase === "move" ? endTurn() : void roll()));
undo.addEventListener("click", () => { automatic.stop(); undoLast(game, moves); moves.pop(); feel.click(); show(); });
double.addEventListener("click", offerDouble);
hint.addEventListener("click", () => void giveHint());
find("menu").addEventListener("click", openMenu);
function openMenu(): void {
  menu.querySelector("#match p")!.textContent = level === null ? "New match, in points" : `New match against level ${level}, in points`;
  find<HTMLButtonElement>("resign").disabled = isBusy || game.turnPhase === "game_over";
  menu.showModal();
}
find("resign").addEventListener("click", () => { menu.close(); askToResign(); });
menu.querySelector(".lengths")!.append(...MATCH_LENGTHS.map((length) => {
  const button = document.createElement("button");
  button.className = "quiet";
  button.textContent = String(length);
  button.addEventListener("click", () => {
    menu.close();
    ask("Start a new match?", "Your unfinished match will be lost.", [{ label: "Start new", act: () => startMatch(length, level) }, { label: "Cancel", act: () => {} }]);
  });
  return button;
}));

settings.onFlip = settings.onAutomatic = () => { if (!isBusy) show(); };

addEventListener("keydown", (event) => {
  if (event.repeat || document.querySelector("dialog[open]")) return;
  const isOnButton = event.target instanceof HTMLButtonElement;
  if ((event.key === " " || event.key === "Enter") && !isOnButton) { event.preventDefault(); main.click(); }
  else if (event.key === "z") undo.click();
  else if (event.key === "h") hint.click();
  else if (event.key === "Escape") openMenu();
});

/** Opens what the address asks for, such as "?mode=computer&level=3&length=5", or else goes on with the saved match. */
export function start(request: URLSearchParams): void {
  const mode = request.get("mode");
  const length = MATCH_LENGTHS.find((length) => String(length) === request.get("length")) ?? 3;
  const wantedLevel = mode === "computer" ? Math.min(LEVEL_COUNT, Math.max(1, Math.round(Number(request.get("level"))) || levelOfOldName(request.get("opponent")) || 2)) : null;
  // So that loading the page again goes on with the match.
  history.replaceState(null, "", location.pathname);
  if (mode !== "computer" && mode !== "local") {
    if (mode === "earlier") swapWithEarlier();
    if (resume()) return;
    // With nothing to go on with, the website asks what to play.
    if (HAS_WEBSITE) return location.replace("/new");
    return startMatch(length, null);
  }
  const saved = load();
  if (!saved || Match.restore(saved.match).isOver || !resume()) return startMatch(length, wantedLevel);
  // Shown over the unfinished match, which waits for the answer.
  round++;
  isBusy = true;
  ask("Start a new match?", "Your unfinished match on this device will be lost.", [
    { label: "Start new", act: () => startMatch(length, wantedLevel) },
    { label: "Keep playing", act: () => void resume() },
  ]);
}
