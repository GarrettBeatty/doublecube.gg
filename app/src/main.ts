import "../../site/landing/base.css";
import "./style.css";
import { Match, type SavedMatch } from "../../server/src/match";
import { MATCH_LENGTHS, type MatchLength, type Move, type PlayerColor, type WinType } from "../../server/src/protocol";
import { BackgammonGame, opponentOf, RuleError, type GameOverResult, type SavedGame } from "../../server/src/rules";
import { Board, indexOf, placeOf, type Step } from "./board";
import { celebrate } from "./confetti";
import { feel, volume } from "./feel";
import { isOff, pathsFrom, quickMove, resignChoices, swapDice, undoLast } from "./paths";

const SAVE_KEY = "doublecube.trial.match";
const FLIP_KEY = "doublecube.flip";
const STEP_MS = 190;
const PASS_MS = 1700;
const RESULT_MS = 1100;
const NAMES: Record<PlayerColor, string> = { white: "White", black: "Black" };
const WIN_NAMES: Record<WinType, string> = { normal: "Single game", gammon: "Gammon", backgammon: "Backgammon" };
const FACTORS: Record<WinType, number> = { normal: 1, gammon: 2, backgammon: 3 };

type PlayedMove = Move & { hits: boolean };
interface Turn { player: PlayerColor; moves: PlayedMove[] }
interface Saved { match: SavedMatch; game: SavedGame; moves?: PlayedMove[]; lastTurn?: Turn | null }

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const [main, undo, double] = ["main", "undo", "double"].map((id) => find<HTMLButtonElement>(id));
const question = find<HTMLDialogElement>("question");
const menu = find<HTMLDialogElement>("options");

let match: Match;
let game: BackgammonGame;
/** This turn's moves so far, and the turn before it. */
let moves: PlayedMove[] = [];
let lastTurn: Turn | null = null;
/** While checkers move by themselves, or a turn passes. */
let isBusy = false;
/** Goes up with every new game, so that what an earlier one still had planned doesn't happen. */
let round = 0;

const board = new Board(find("board"), find("table"), {
  pickUp(place) {
    if (isBusy || game.turnPhase !== "move" || place === "off") return [];
    const targets = [...pathsFrom(game, indexOf(place, game.turn))].map(([to, steps]) => ({
      place: placeOf(to, "to"), dice: steps.length, hits: !isOff(to) && hasBlot(to),
    }));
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
  isBusy = false;
  show();
}

async function roll(): Promise<void> {
  const thisRound = round;
  const player = game.turn;
  const { dice, autoEnded } = game.rollDice(player);
  feel.roll();
  if (!autoEnded) {
    show({ isNewRoll: true });
    return;
  }
  lastTurn = { player, moves: [] };
  save();
  isBusy = true;
  board.showDice(dice, dice[0] === dice[1] ? [...dice, ...dice] : dice, player, true);
  refreshControls(`${NAMES[player]} rolled ${dice.join("-")} and can't move.`);
  await wait(PASS_MS);
  if (thisRound !== round) return;
  isBusy = false;
  feel.turn();
  show();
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
  const { newValue } = game.offerDouble(player);
  save();
  askAboutDouble(player, newValue);
}

function askAboutDouble(player: PlayerColor, newValue: number): void {
  const other = opponentOf(player);
  ask(`${NAMES[player]} doubles to ${newValue}`, `${NAMES[other]}, play on for ${newValue}, or give up the game and lose ${points(newValue / 2)}?`, [
    { label: "Take", act: () => { game.respondDouble(other, true); feel.click(); show(); } },
    { label: "Drop", act: () => finish(game.respondDouble(other, false).gameOver!) },
  ]);
}

function askToResign(): void {
  const player = game.turn;
  const toWin = match.pointsToWin(opponentOf(player));
  const choices = resignChoices(game, player, toWin);
  const winner = NAMES[opponentOf(player)];
  const text = choices.length === 1
    ? `${winner} will score ${points(game.doublingCube)}.`
    : `${winner} can refuse if there's more to win by playing on. The biggest offer always ends the game.`;
  ask(`${NAMES[player]}, resign this game?`, text, [
    ...choices.map((type) => ({
      label: choices.length === 1 ? "Resign" : `${WIN_NAMES[type]}: ${points(game.doublingCube * FACTORS[type])}`,
      isDanger: true,
      act: () => resign(player, type, toWin),
    })),
    { label: "Cancel", act: () => {} },
  ]);
}

function resign(player: PlayerColor, type: WinType, toWin: number): void {
  try {
    const result = game.offerResign(player, type, toWin);
    if (result) finish(result);
    else askAboutResign();
  } catch (error) {
    if (!(error instanceof RuleError)) throw error;
    refreshControls(error.message);
  }
}

function askAboutResign(): void {
  const { by, winType } = game.getResignOffer()!;
  const other = opponentOf(by);
  ask(`${NAMES[by]} resigns`, `${WIN_NAMES[winType]}, which gives ${NAMES[other]} ${points(game.doublingCube * FACTORS[winType])}. Accept, or play on to win more?`, [
    { label: "Accept", act: () => finish(game.respondResign(other, true)!) },
    { label: "Play on", act: () => { game.respondResign(other, false); show(); } },
  ]);
}

async function finish(result: GameOverResult): Promise<void> {
  const thisRound = round;
  isBusy = true;
  match.recordResult(result);
  show();
  feel.win();
  celebrate();
  // A moment to see how the game ended.
  await wait(RESULT_MS);
  if (thisRound === round) announce(result);
}

function announce(result: GameOverResult): void {
  const kind = result.winType === "normal" ? "" : ` with a ${result.winType}`;
  const score = `White ${match.whiteScore}, Black ${match.blackScore}`;
  if (match.isOver) ask(`${NAMES[result.winner]} wins the match${kind}`, score, [{ label: "New match", act: () => startMatch(match.length) }]);
  else ask(`${NAMES[result.winner]} wins ${points(result.pointsAwarded)}${kind}`, `${score}, playing to ${match.length}`, [{ label: "Next game", act: () => { match.startNextGame(); startGame(); } }]);
}

function points(count: number): string {
  return `${count} ${count === 1 ? "point" : "points"}`;
}

function startMatch(length: MatchLength): void {
  match = new Match(length);
  startGame();
}

function startGame(): void {
  round++;
  isBusy = false;
  moves = [];
  lastTurn = null;
  game = new BackgammonGame(undefined, false, match.isCubeInPlay);
  feel.roll();
  const crawford = match.isCrawfordGame ? "Crawford game, no doubling. " : "";
  show({ isNewRoll: true, news: `${crawford}Opening roll ${game.dice.join("-")}: ${NAMES[game.turn]} moves first.` });
}

// ------------------------------------------------------------------
// The screen
// ------------------------------------------------------------------

function show({ isNewRoll = false, news }: { isNewRoll?: boolean; news?: string } = {}): void {
  const state = game.serialize();
  if (state.turnPhase !== "game_over") board.flip(state.turn === "black" && localStorage.getItem(FLIP_KEY) !== "off");
  board.show(state);
  // Before a roll, the last one stays there to be tapped.
  board.showDice(state.turnPhase === "game_over" ? [] : state.dice, state.remainingDice, state.turn, isNewRoll);
  board.markMovable(isBusy ? [] : state.legalMoves.map((move) => placeOf(move.from, "from")));
  const trail = moves.length === 0 && state.turnPhase !== "game_over" ? lastTurn : null;
  board.showTrail(trail?.player ?? "white", trail?.moves.map(asStep) ?? []);
  for (const color of ["white", "black"] as const) {
    const row = find(color);
    row.classList.toggle("turn", state.turn === color && state.turnPhase !== "game_over");
    row.querySelector(".pips")!.textContent = `${pipsOf(color)} pips`;
    row.querySelector(".points")!.textContent = `${color === "white" ? match.whiteScore : match.blackScore}/${match.length}`;
  }
  refreshControls(news);
  save();
}

function asStep({ from, to, hits }: PlayedMove): Step {
  return { from: placeOf(from, "from"), to: placeOf(to, "to"), hits };
}

function refreshControls(news?: string): void {
  const { turnPhase, turn } = game;
  const isMoving = turnPhase === "move";
  const isDone = isMoving && game.getLegalMoves().length === 0;
  main.textContent = isMoving ? "Done" : "Roll";
  main.disabled = isBusy || (isMoving ? !isDone : turnPhase !== "roll");
  undo.disabled = isBusy || !isMoving || moves.length === 0;
  const canDouble = game.cubeEnabled && turnPhase === "roll" && (game.cubeOwner === "none" || game.cubeOwner === turn) && game.doublingCube < 64;
  double.hidden = !game.cubeEnabled;
  double.disabled = isBusy || !canDouble;
  const usual = isDone ? (game.remainingDice.length > 0 ? "No more moves. End your turn." : "") : isMoving ? `${NAMES[turn]} to move.` : turnPhase === "roll" ? `${NAMES[turn]}'s turn.` : "";
  find("news").textContent = news ?? usual;
}

function pipsOf(color: PlayerColor): number {
  const isWhite = color === "white";
  return game.points.reduce((sum, count, i) => sum + (isWhite ? Math.max(0, count) * (24 - i) : Math.max(0, -count) * (i + 1)), 25 * (isWhite ? game.whiteBar : game.blackBar));
}

interface Answer { label: string; isDanger?: boolean; act: () => void }

function ask(title: string, text: string, answers: Answer[]): void {
  question.querySelector("h2")!.textContent = title;
  question.querySelector("p")!.textContent = text;
  const row = question.querySelector(".buttons")!;
  row.classList.toggle("column", answers.length > 2);
  row.replaceChildren(...answers.map(({ label, isDanger, act }, i) => {
    const button = document.createElement("button");
    button.className = isDanger ? "danger" : i === 0 ? "go" : "quiet";
    button.textContent = label;
    button.addEventListener("click", () => { question.close(); act(); });
    return button;
  }));
  question.showModal();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ------------------------------------------------------------------
// Keeping the match
// ------------------------------------------------------------------

function save(): void {
  const saved: Saved = { match: match.save(), game: game.save(), moves, lastTurn };
  localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
}

function resume(): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as Saved | null;
    if (!saved) return false;
    match = Match.restore(saved.match);
    game = BackgammonGame.restore(saved.game);
    moves = saved.moves ?? [];
    lastTurn = saved.lastTurn ?? null;
  } catch {
    return false;
  }
  show();
  const result = game.getGameOverResult();
  if (result) announce(result);
  else if (game.pendingDouble) askAboutDouble(game.turn, game.doublingCube * 2);
  else if (game.getResignOffer()) askAboutResign();
  return true;
}

// ------------------------------------------------------------------
// Buttons
// ------------------------------------------------------------------

main.addEventListener("click", () => (game.turnPhase === "move" ? endTurn() : void roll()));
undo.addEventListener("click", () => { undoLast(game, moves); moves.pop(); feel.click(); show(); });
double.addEventListener("click", offerDouble);
question.addEventListener("cancel", (event) => event.preventDefault());
// Browsers let a second Escape through, but these questions need an answer.
question.addEventListener("keydown", (event) => { if (event.key === "Escape") event.preventDefault(); });

find("menu").addEventListener("click", openMenu);
function openMenu(): void {
  find<HTMLButtonElement>("resign").disabled = isBusy || game.turnPhase === "game_over";
  menu.showModal();
}
menu.querySelector("[value=close]")!.addEventListener("click", () => menu.close());
menu.addEventListener("click", (event) => { if (event.target === menu) menu.close(); });
find("resign").addEventListener("click", () => { menu.close(); askToResign(); });
menu.querySelector(".lengths")!.append(...MATCH_LENGTHS.map((length) => {
  const button = document.createElement("button");
  button.className = "quiet";
  button.textContent = String(length);
  button.addEventListener("click", () => {
    menu.close();
    ask("Start a new match?", "Your unfinished match will be lost.", [{ label: "Start new", act: () => startMatch(length) }, { label: "Cancel", act: () => {} }]);
  });
  return button;
}));

const loudness = find<HTMLInputElement>("volume");
loudness.value = String(Math.round(volume.value * 100));
loudness.addEventListener("change", () => { volume.value = Number(loudness.value) / 100; feel.move(); });
const flip = find<HTMLInputElement>("flip");
flip.checked = localStorage.getItem(FLIP_KEY) !== "off";
flip.addEventListener("change", () => { localStorage.setItem(FLIP_KEY, flip.checked ? "on" : "off"); if (!isBusy) show(); });

addEventListener("keydown", (event) => {
  if (event.repeat || document.querySelector("dialog[open]")) return;
  const isOnButton = event.target instanceof HTMLButtonElement;
  if ((event.key === " " || event.key === "Enter") && !isOnButton) { event.preventDefault(); main.click(); }
  else if (event.key === "z") undo.click();
  else if (event.key === "Escape") openMenu();
});

if (!resume()) startMatch(3);
