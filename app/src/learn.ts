import { Board, indexOf, placeOf, type Place } from "./board";
import { celebrate } from "./confetti";
import { feel } from "./feel";
import { LESSONS } from "./lessons/lessons";
import { loadProgress, saveProgress } from "./lessons/progress";
import { LessonRunner, printed, type Lesson } from "./lessons/runner";
import { isOff, pathsFrom, quickMove, withHits } from "./paths";
import { ask, asStep, find, wait } from "./screen";
import { SITE } from "./settings";
import type { Move } from "../../server/src/protocol";

const BEFORE_BLACK_ACTS = 1000;
const BLACK_THINKS = 1500;

const list = find<HTMLDialogElement>("lessons");
const progress = loadProgress();
let runner: LessonRunner | null = null;
/** The player asked to see the answer to this step. */
let isAnswerShown = false;
/** Goes up with every step, so that what Black still had planned in an earlier one doesn't happen. */
let round = 0;

const board = new Board(find("board"), find("table"), {
  pickUp(place) {
    if (!canMove() || place === "off") return [];
    const { game } = runner!;
    const targets = [...pathsFrom(game, indexOf(place, "white"))].map(([to, steps]) => ({
      place: placeOf(to, "to"), dice: steps.length, hits: !isOff(to) && game.points[to] === -1,
    }));
    if (targets.length > 0) feel.pickUp();
    return targets;
  },
  drop(from, to) {
    const steps = pathsFrom(runner!.game, indexOf(from, "white")).get(indexOf(to, "white"));
    if (steps) play(steps);
  },
  quickMove(from) {
    const move = quickMove(runner!.game, indexOf(from, "white"));
    if (move) play([move]);
  },
  tapDice() { if (runner?.step.kind === "roll" && !runner.isStepDone) goOn(); },
  tapCube() { if (runner?.step.kind === "double" && !runner.isStepDone) goOn(); },
  refuse(from, to) {
    if (!canMove() || from === "off" || (to === "bar" && from !== "bar") || (from === to && !hasOwnChecker(from))) return;
    runner!.explain(indexOf(from, "white"), from === to ? indexOf(from, "white") : indexOf(to, "white"));
    show();
  },
});

const canMove = () => runner?.step.kind === "move" && !runner.isStepDone;
const hasOwnChecker = (place: Place) => (place === "bar" ? runner!.game.whiteBar : runner!.game.points[place as number]) > 0;

// ------------------------------------------------------------------
// What the player does
// ------------------------------------------------------------------

function play(steps: Move[]): void {
  const { to, hits } = withHits(runner!.game, steps).at(-1)!;
  if (!runner!.play(steps)) {
    feel.click();
    return show();
  }
  (hits ? feel.hit : isOff(to) ? feel.off : feel.move)();
  if (runner!.game.turnPhase === "game_over") {
    feel.win();
    celebrate();
  }
  afterAction();
}

/** When the board stays as it is, the next instruction comes without having to ask for it. */
function afterAction(isNewRoll = false): void {
  if (runner!.isStepDone && runner!.flowsOn) {
    runner!.goOn();
    enterStep();
  }
  show(isNewRoll);
}

/** The main button: it does what the step asks for, or else goes on. */
function goOn(): void {
  const { step } = runner!;
  if (!runner!.isStepDone) {
    switch (step.kind) {
      case "roll": runner!.roll(); feel.roll(); return afterAction(true);
      case "endTurn": runner!.endTurn(); feel.turn(); return afterAction();
      case "double": runner!.offerDouble(); feel.click(); return afterAction();
      case "move": case "watch": case "choice": return;
    }
  }
  feel.click();
  skip();
}

function skip(): void {
  runner!.goOn();
  if (runner!.isFinished) return finish();
  enterStep();
  showNewStep();
}

function back(): void {
  feel.click();
  runner!.back();
  enterStep();
  showNewStep();
}

// ------------------------------------------------------------------
// Steps
// ------------------------------------------------------------------

function enterStep(): void {
  round++;
  isAnswerShown = false;
  progress.reach(runner!.lesson, runner!.index);
  saveProgress(progress);
  if (runner!.step.kind === "watch") void watch();
}

function showNewStep(): void {
  // Dice that come with the position still get thrown, so that it's clear they are new.
  const isNewRoll = runner!.step.kind === "move" && runner!.step.white !== undefined;
  if (isNewRoll) feel.roll();
  show(isNewRoll);
}

async function watch(): Promise<void> {
  const thisRound = round;
  await wait(BEFORE_BLACK_ACTS);
  if (thisRound !== round) return;
  if (runner!.step.dice) {
    runner!.rollForBlack();
    feel.roll();
    show(true);
    await wait(BLACK_THINKS);
    if (thisRound !== round) return;
  }
  runner!.finishWatching();
  feel.move();
  show();
}

function startLesson(lesson: Lesson): void {
  list.close();
  find("learning").hidden = false;
  // Loading the page again goes on with this lesson.
  history.replaceState(null, "", `?mode=learn&lesson=${lesson.id}`);
  runner = new LessonRunner(lesson, progress.stepOf(lesson));
  enterStep();
  showNewStep();
}

function finish(): void {
  round++;
  const { lesson } = runner!;
  progress.finish(lesson);
  saveProgress(progress);
  feel.win();
  const next = progress.nextAfter(lesson);
  ask(next ? "Lesson complete" : "You know backgammon!",
    next ? `${lesson.title}: ${progress.doneCount} of ${LESSONS.length} lessons done.` : "That was the last lesson. Try a game: the computer's first level only just learned the rules, too.", [
      next ? { label: `Next: ${next.title}`, act: () => startLesson(next) } : { label: "Play your first game", act: () => location.assign("?mode=computer&level=1&length=1") },
      { label: "Do this one again", act: () => startLesson(lesson) },
      { label: "All lessons", act: showList },
    ]);
}

// ------------------------------------------------------------------
// The screen
// ------------------------------------------------------------------

function makeButton(label: string, look: string, act: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = look;
  button.textContent = label;
  button.addEventListener("click", act);
  find("learning").append(button);
  return button;
}

const backButton = makeButton("Back", "quiet", back);
const skipButton = makeButton("Skip", "quiet", () => { feel.click(); skip(); });
const showMe = makeButton("Show me", "quiet", () => { feel.click(); isAnswerShown = true; show(); });
const answers = [0, 1].map((answer) => makeButton("", "go answer", () => { feel.click(); runner!.choose(answer); show(); }));
const main = makeButton("", "go", goOn);

function show(isNewRoll = false): void {
  const { game, step, lesson, index, isStepDone } = runner!;
  const state = game.serialize();
  board.show(state);
  board.showDice(state.turnPhase === "game_over" ? [] : state.dice, state.remainingDice, state.turn, isNewRoll);
  board.markMovable(canMove() ? state.legalMoves.map((move) => placeOf(move.from, "from")) : []);
  board.markPoints((step.marks ?? []).map(printed));
  const answer = runner!.needsHelp || isAnswerShown ? runner!.solve() : null;
  const route = step.arrow?.slice(1).map((to, i) => ({ from: printed(step.arrow![i]), to: printed(to), hits: false }));
  board.showTrail("white", route ?? (answer ? withHits(game, answer).map(asStep) : []), true);

  const words = find("lesson");
  words.querySelector("b")!.textContent = `${lesson.title}  \u00b7  ${index + 1} of ${lesson.steps.length}`;
  words.querySelector(".task")!.textContent = step.text;
  const note = words.querySelector(".note")!;
  note.textContent = runner!.feedback;
  note.classList.toggle("praise", runner!.isPraise);

  backButton.textContent = runner!.canRetry ? "Retry" : "Back";
  backButton.disabled = !runner!.canGoBack;
  skipButton.hidden = isStepDone || step.kind === undefined;
  showMe.hidden = !canMove();
  const isChoosing = step.kind === "choice" && !isStepDone;
  answers.forEach((button, i) => { button.hidden = !isChoosing; button.textContent = step.answers?.[i] ?? ""; });
  main.hidden = !isStepDone && (step.kind === "move" || step.kind === "choice");
  main.disabled = !isStepDone && step.kind === "watch";
  const labels: Partial<Record<string, string>> = { roll: "Roll", endTurn: "Done", double: "Double", watch: "Watch..." };
  main.textContent = (!isStepDone && labels[step.kind ?? ""]) || (index === lesson.steps.length - 1 ? "Finish" : "Continue");
}

function showList(): void {
  const suggested = progress.nextAfter();
  list.querySelector("ol")!.replaceChildren(...LESSONS.map((lesson, i) => {
    const row = document.createElement("li");
    const button = document.createElement("button");
    const step = progress.stepOf(lesson);
    const status = step > 0 ? `Step ${step + 1} of ${lesson.steps.length}` : progress.isDone(lesson) ? "Done" : lesson === suggested ? "Start here" : "";
    const [title, summary, note] = ["b", "small", "span"].map((tag) => document.createElement(tag));
    title.textContent = `${i + 1}. ${lesson.title}`;
    summary.textContent = lesson.summary;
    note.textContent = status;
    button.classList.toggle("next", lesson === suggested);
    button.append(title, summary, note);
    button.addEventListener("click", () => startLesson(lesson));
    row.append(button);
    return row;
  }));
  list.showModal();
}

/** Opens the lesson in the address, such as "?mode=learn&lesson=hitting", or else the list. */
export function start(request: URLSearchParams): void {
  document.title = "Learn backgammon - DoubleCube";
  for (const id of ["playing", "news", "score", "match", "flipping", "resign"]) find(id).hidden = true;
  for (const id of ["lesson", "learning", "all-lessons"]) find(id).hidden = false;

  const menu = find<HTMLDialogElement>("options");
  find("menu").addEventListener("click", () => menu.showModal());
  find("all-lessons").addEventListener("click", () => { menu.close(); showList(); });
  // Behind the list may be a lesson that was finished, or none at all.
  const close = () => (runner && !runner.isFinished ? list.close() : location.assign(`${SITE}/`));
  list.querySelector(":scope > button")!.addEventListener("click", close);
  list.addEventListener("cancel", (event) => { event.preventDefault(); close(); });

  addEventListener("keydown", (event) => {
    if (event.repeat || document.querySelector("dialog[open]")) return;
    const isOnButton = event.target instanceof HTMLButtonElement;
    if ((event.key === " " || event.key === "Enter") && !isOnButton) { event.preventDefault(); if (!main.hidden) main.click(); }
    else if (event.key === "z") backButton.click();
    else if (event.key === "h" && !showMe.hidden) showMe.click();
    else if (event.key === "Escape") menu.showModal();
  });

  const wanted = LESSONS.find(({ id }) => id === request.get("lesson"));
  if (wanted) return startLesson(wanted);
  board.show(new LessonRunner(LESSONS[0]).game.serialize());
  find("learning").hidden = true;
  showList();
}
