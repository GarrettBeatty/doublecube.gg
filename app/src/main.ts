import "../../site/landing/base.css";
import "./style.css";
import { Match, type SavedMatch } from "../../server/src/match";
import { MATCH_LENGTHS, type MatchLength, type PlayerColor } from "../../server/src/protocol";
import { BackgammonGame, opponentOf, type GameOverResult, type SavedGame } from "../../server/src/rules";
import { Board, indexOf, placeOf } from "./board";
import { feel, sound } from "./feel";
import { pathsFrom } from "./paths";

const SAVE_KEY = "doublecube.trial.match";
const STEP_MS = 190;
const PASS_MS = 1700;
const NAMES: Record<PlayerColor, string> = { white: "White", black: "Black" };

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const [main, undo, double] = ["main", "undo", "double"].map((id) => find<HTMLButtonElement>(id));
const question = find<HTMLDialogElement>("question");
const options = find<HTMLDialogElement>("options");

let match: Match;
let game: BackgammonGame;
/** While checkers move by themselves, or a turn passes. */
let isBusy = false;
let moved = false;
/** Goes up with every new game, so that what an earlier one still had planned doesn't happen. */
let round = 0;

const board = new Board(find("board"), find("table"), {
  pickUp(place) {
    if (isBusy || game.turnPhase !== "move" || place === "off") return [];
    const targets = [...pathsFrom(game, indexOf(place, game.turn)).keys()].map((to) => placeOf(to, "to"));
    if (targets.length > 0) feel.pickUp();
    return targets;
  },
  drop(from, to) {
    const steps = pathsFrom(game, indexOf(from, game.turn)).get(indexOf(to, game.turn));
    if (!steps) return false;
    void play(steps);
    return true;
  },
});

// ------------------------------------------------------------------
// Playing
// ------------------------------------------------------------------

async function play(steps: { from: number; to: number }[]): Promise<void> {
  const thisRound = round;
  isBusy = true;
  const player = game.turn;
  for (const [i, { from, to }] of steps.entries()) {
    if (i > 0) await wait(STEP_MS);
    if (thisRound !== round) return;
    const before = barOf(opponentOf(player));
    const { gameOver } = game.makeMove(player, from, to);
    moved = true;
    (barOf(opponentOf(player)) > before ? feel.hit : feel.land)();
    if (gameOver) {
      isBusy = false;
      finish(gameOver);
      return;
    }
    show();
  }
  isBusy = false;
  show();
}

function barOf(color: PlayerColor): number {
  return color === "white" ? game.whiteBar : game.blackBar;
}

async function roll(): Promise<void> {
  const thisRound = round;
  const player = game.turn;
  const { dice, autoEnded } = game.rollDice(player);
  moved = false;
  feel.roll();
  if (!autoEnded) {
    show(true);
    return;
  }
  save();
  isBusy = true;
  board.showDice(dice, dice[0] === dice[1] ? [...dice, ...dice] : dice, player, true);
  refreshControls(`${NAMES[player]} can't move.`);
  await wait(PASS_MS);
  if (thisRound !== round) return;
  isBusy = false;
  show();
}

function endTurn(): void {
  game.endTurn(game.turn);
  moved = false;
  feel.pickUp();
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
  ask(`${NAMES[player]} doubles to ${newValue}`, `${NAMES[other]}, play on for ${newValue} points, or give up the game and lose ${newValue / 2}?`, [
    ["Take", () => { game.respondDouble(other, true); show(); }],
    ["Pass", () => finish(game.respondDouble(other, false).gameOver!)],
  ]);
}

function finish(result: GameOverResult): void {
  match.recordResult(result);
  show();
  announce(result);
}

function announce(result: GameOverResult): void {
  const kind = result.winType === "normal" ? "" : ` with a ${result.winType}`;
  const score = `White ${match.whiteScore}, Black ${match.blackScore}`;
  const points = `${result.pointsAwarded} ${result.pointsAwarded === 1 ? "point" : "points"}`;
  if (match.isOver) ask(`${NAMES[result.winner]} wins the match${kind}`, score, [["New match", () => startMatch(match.length)]]);
  else ask(`${NAMES[result.winner]} wins ${points}${kind}`, `${score}, playing to ${match.length}`, [["Next game", () => { match.startNextGame(); startGame(); }]]);
}

function startMatch(length: MatchLength): void {
  match = new Match(length);
  startGame();
}

function startGame(): void {
  round++;
  isBusy = false;
  moved = false;
  game = new BackgammonGame(undefined, false, match.isCubeInPlay);
  feel.roll();
  show(true);
}

// ------------------------------------------------------------------
// The screen
// ------------------------------------------------------------------

function show(isNewRoll = false): void {
  const state = game.serialize();
  board.show(state);
  const hasDice = state.turnPhase === "move";
  board.showDice(hasDice ? state.dice : [], state.remainingDice, state.turn, isNewRoll);
  board.markMovable(isBusy ? [] : state.legalMoves.map((move) => placeOf(move.from, "from")));
  for (const color of ["white", "black"] as const) {
    const row = find(color);
    row.classList.toggle("turn", state.turn === color && state.turnPhase !== "game_over");
    row.querySelector(".pips")!.textContent = `${pipsOf(color)} pips`;
    row.querySelector(".points")!.textContent = `${color === "white" ? match.whiteScore : match.blackScore}/${match.length}`;
  }
  refreshControls();
  save();
}

function refreshControls(news?: string): void {
  const { turnPhase, turn } = game;
  const isMoving = turnPhase === "move";
  const isDone = isMoving && game.getLegalMoves().length === 0;
  main.textContent = isMoving ? "Done" : "Roll";
  main.disabled = isBusy || (isMoving ? !isDone : turnPhase !== "roll");
  undo.disabled = isBusy || !isMoving || !moved;
  const canDouble = game.cubeEnabled && turnPhase === "roll" && (game.cubeOwner === "none" || game.cubeOwner === turn) && game.doublingCube < 64;
  double.hidden = !game.cubeEnabled;
  double.disabled = isBusy || !canDouble;
  find("news").textContent = news ?? (isDone ? (game.remainingDice.length > 0 ? "No more moves." : "") : isMoving ? `${NAMES[turn]} to move.` : turnPhase === "roll" ? `${NAMES[turn]}'s turn.` : "");
}

function pipsOf(color: PlayerColor): number {
  return game.points.reduce((sum, count, i) => sum + (color === "white" ? Math.max(0, count) * (24 - i) : Math.max(0, -count) * (i + 1)), 25 * barOf(color));
}

function ask(title: string, text: string, answers: [string, () => void][]): void {
  question.querySelector("h2")!.textContent = title;
  question.querySelector("p")!.textContent = text;
  question.querySelector(".buttons")!.replaceChildren(...answers.map(([label, answer], i) => {
    const button = document.createElement("button");
    button.className = i === 0 ? "go" : "quiet";
    button.textContent = label;
    button.addEventListener("click", () => { question.close(); answer(); });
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
  localStorage.setItem(SAVE_KEY, JSON.stringify({ match: match.save(), game: game.save(), moved }));
}

function resume(): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as { match: SavedMatch; game: SavedGame; moved: boolean } | null;
    if (!saved) return false;
    match = Match.restore(saved.match);
    game = BackgammonGame.restore(saved.game);
    moved = saved.moved;
  } catch {
    return false;
  }
  show();
  const result = game.getGameOverResult();
  if (result) announce(result);
  else if (game.pendingDouble) askAboutDouble(game.turn, game.doublingCube * 2);
  return true;
}

// ------------------------------------------------------------------
// Buttons
// ------------------------------------------------------------------

main.addEventListener("click", () => (game.turnPhase === "move" ? endTurn() : void roll()));
undo.addEventListener("click", () => { game.undoTurn(game.turn); moved = false; feel.land(); show(); });
double.addEventListener("click", offerDouble);
question.addEventListener("cancel", (event) => event.preventDefault());

const soundSwitch = find<HTMLInputElement>("sound");
soundSwitch.checked = sound.isOn;
soundSwitch.addEventListener("change", () => (sound.isOn = soundSwitch.checked));
find("menu").addEventListener("click", () => options.showModal());
options.querySelector("[value=close]")!.addEventListener("click", () => options.close());
options.addEventListener("click", (event) => { if (event.target === options) options.close(); });
options.querySelector(".lengths")!.append(...MATCH_LENGTHS.map((length) => {
  const button = document.createElement("button");
  button.className = "quiet";
  button.textContent = String(length);
  button.addEventListener("click", () => { options.close(); startMatch(length); });
  return button;
}));

addEventListener("keydown", (event) => {
  if (event.repeat || document.querySelector("dialog[open]") || event.target instanceof HTMLButtonElement) return;
  if (event.key === " " || event.key === "Enter") { event.preventDefault(); main.click(); }
  if (event.key === "u" || event.key === "z") undo.click();
});

if (!resume()) startMatch(3);
