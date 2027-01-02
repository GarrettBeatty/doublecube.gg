import puzzleFile from "../data/daily.txt?raw";
import type { Move } from "../../server/src/protocol";
import { Board, indexOf, placeOf } from "./board";
import { celebrate } from "./confetti";
import { describePlay } from "./engine/notation";
import { verdictOf } from "./engine/review";
import { think } from "./engine/think";
import { feel } from "./feel";
import { isOff, pathsFrom, quickMove, swapDice, targetsFrom, undoLast, withHits, type PlayedMove } from "./paths";
import { describeForOthers, PuzzleAnswers, PUZZLES_KEY, scoreOfLoss } from "./puzzle/answers";
import { numberOn, puzzleNumber, readPlay, readPuzzles, setUpPuzzle, writePlay } from "./puzzle/puzzle";
import { asStep, find, makeButton, say, share as shareText, showPlayers } from "./screen";
import { SITE } from "./settings";

const MIDNIGHT = "The next puzzle comes at midnight.";

/** Today's puzzle: the player plays a roll, and then sees it next to the best play. */
export function start(): void {
  document.title = "Daily puzzle - DoubleCube";
  for (const id of ["playing", "news", "match", "resign"]) find(id).hidden = true;
  for (const id of ["lesson", "learning", "days"]) find(id).hidden = false;
  document.body.classList.add("studying");

  // It stays this one when midnight passes.
  const number = numberOn(new Date());
  const puzzle = puzzleNumber(readPuzzles(puzzleFile), number);
  const answers = PuzzleAnswers.fromText(localStorage.getItem(PUZZLES_KEY));
  const earlier = answers.answerTo(number);

  let game = setUpPuzzle(puzzle);
  let moves: Move[] = [];
  let isChecking = false;
  let problem = "";
  let result: { loss: number; best: PlayedMove[]; played: PlayedMove[] | null } | null = null;
  const isOpen = () => !isChecking && !result;
  const canCheck = () => isOpen() && game.getLegalMoves().length === 0;

  const board = new Board(find("board"), find("table"), {
    pickUp(place) {
      const targets = isOpen() ? targetsFrom(game, place) : [];
      if (targets.length > 0) feel.pickUp();
      return targets;
    },
    drop(from, to) {
      const steps = pathsFrom(game, indexOf(from, "white")).get(indexOf(to, "white"));
      if (steps) play(steps);
    },
    quickMove(from) {
      const move = quickMove(game, indexOf(from, "white"));
      if (move) play([move]);
    },
    tapDice() { if (isOpen() && swapDice(game)) { feel.click(); show(); } },
    tapCube() {},
  });

  const undo = makeButton("Undo", "quiet", () => { undoLast(game, moves); moves.pop(); feel.click(); show(); });
  const reset = makeButton("Reset", "quiet", () => { game = setUpPuzzle(puzzle); moves = []; feel.click(); show(); });
  const shareButton = makeButton("Share", "quiet", () => void share());
  const main = makeButton("Check", "go", () => { if (result) location.assign(`${SITE}/`); else if (canCheck()) void check(moves); });

  function play(steps: Move[]): void {
    const { to, hits } = withHits(game, steps).at(-1)!;
    for (const step of steps) {
      game.makeMove("white", step.from, step.to);
      moves.push(step);
    }
    (hits ? feel.hit : isOff(to) ? feel.off : feel.move)();
    show();
  }

  /** @param played Null when an earlier answer can't be read any more. Then only the best play is shown. */
  async function check(played: Move[] | null): Promise<void> {
    isChecking = true;
    problem = "";
    show();
    const position = setUpPuzzle(puzzle);
    try {
      const { loss, best } = await think("puzzle", position, null, { played: played ?? undefined });
      // What counted on the day still does, even if the engine has changed its mind since.
      const counted = earlier?.loss ?? loss;
      const isBest = played !== null && verdictOf({ loss: counted }) === "best";
      result = { loss: counted, best: withHits(position, isBest ? played : best), played: played && withHits(position, played) };
      if (!earlier) {
        answers.add({ number, loss, play: writePlay(puzzle, played!) });
        localStorage.setItem(PUZZLES_KEY, answers.toText());
        if (isBest) { feel.win(); celebrate(); } else feel.turn();
      }
      // The two plays are drawn on the position they start from.
      game = position;
      moves = [];
    } catch (error) {
      console.error(error);
      problem = "Checking didn't work. Please try again.";
    }
    isChecking = false;
    show();
  }

  async function share(): Promise<void> {
    feel.click();
    const text = describeForOthers(number, result!.loss, answers.streakOn(number));
    shareButton.textContent = (await shareText(text, "https://doublecube.gg/")) || "Share";
    setTimeout(() => { shareButton.textContent = "Share"; }, 2500);
  }

  function show(isNew = false): void {
    const state = game.serialize();
    board.show(state);
    board.showDice(state.dice, state.remainingDice, "white", isNew);
    board.markMovable(isOpen() ? state.legalMoves.map((move) => placeOf(move.from, "from")) : []);
    showPlayers(state, null, { white: "You", black: "Opponent" }, isOpen());

    undo.hidden = reset.hidden = result !== null || (isChecking && earlier !== undefined);
    undo.disabled = reset.disabled = !isOpen() || moves.length === 0;
    shareButton.hidden = !result;
    main.textContent = result ? "Done" : isChecking ? "Checking..." : "Check";
    main.disabled = !result && !canCheck();
    describe();
    showDays();
  }

  function describe(): void {
    const title = `Daily puzzle #${number}`;
    if (!result) return say(title, `You rolled ${game.dice.join("-")}. What's your best play?`, problem || "Winning a gammon counts double. Only your first answer counts.", problem ? "problem" : "plain");
    const { loss, best, played } = result;
    const verdict = verdictOf({ loss });
    const grade = find("lesson").querySelector<HTMLElement>(".grade")!;
    grade.hidden = false;
    grade.className = `grade ${verdict}`;
    grade.textContent = `${scoreOfLoss(loss)}/100`;
    const bestText = describePlay(best, "white");
    if (played) board.compare("white", best.map(asStep), verdict === "best" ? null : played.map(asStep));
    else board.compare("white", best.map(asStep), null);
    if (verdict === "best") return say(title, `You found the best play: ${bestText}.`, MIDNIGHT, "praise");
    const words = verdict === "fine" ? "Very close" : verdict === "mistake" ? "Not quite" : "Not this time";
    const yours = played ? `You played ${describePlay(played, "white")}. ` : "";
    say(title, `${words}. The best play was ${bestText}.`, `${yours}${MIDNIGHT}`, "plain");
  }

  /** The last seven days, with today at the end. */
  function showDays(): void {
    const streak = answers.streakOn(number);
    const now = new Date();
    find("days").querySelector("p")!.textContent = streak === 0 ? "A new puzzle every day" : streak === 1 ? "1 day so far" : `${streak} days in a row`;
    find("days").querySelector("ol")!.replaceChildren(...Array.from({ length: 7 }, (_, i) => {
      const ago = 6 - i;
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);
      const isAnswered = answers.answerTo(number - ago) !== undefined;
      const day = document.createElement("li");
      day.className = `${isAnswered ? "found" : ""} ${ago === 0 ? "now" : ""}`.trim();
      day.textContent = date.toLocaleDateString("en", { weekday: "narrow" });
      day.ariaLabel = `${date.toLocaleDateString("en", { weekday: "long" })}: ${isAnswered ? "answered" : "not answered"}`;
      return day;
    }));
  }

  const menu = find<HTMLDialogElement>("options");
  find("menu").addEventListener("click", () => menu.showModal());
  addEventListener("keydown", (event) => {
    if (event.repeat || document.querySelector("dialog[open]")) return;
    const isOnButton = event.target instanceof HTMLButtonElement;
    if ((event.key === " " || event.key === "Enter") && !isOnButton) { event.preventDefault(); main.click(); }
    else if (event.key === "z") undo.click();
    else if (event.key === "Escape") menu.showModal();
  });
  // A page that was left open shows the new puzzle, unless the old one is still being solved.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && result && numberOn(new Date()) !== number) location.reload(); });

  if (earlier) void check(readPlay(puzzle, earlier.play));
  else {
    feel.roll();
    show(true);
  }
}
