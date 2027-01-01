import puzzleFile from "../../unity-client/Assets/Resources/Puzzles/daily.txt?raw";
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
import { asStep, find, makeButton, say, showPlayers } from "./screen";
import { SITE } from "./settings";

const MIDNIGHT = "The next puzzle comes at midnight.";

/** Today's puzzle: the player plays a roll, and then sees it next to the best play. */
export function start(): void {
  document.title = "Daily puzzle - DoubleCube";
  for (const id of ["playing", "news", "match", "flipping", "resign"]) find(id).hidden = true;
  for (const id of ["lesson", "learning"]) find(id).hidden = false;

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
    const url = "https://doublecube.gg/";
    // Computers have share sheets too, but copying is what people expect there.
    if ("share" in navigator && matchMedia("(pointer: coarse)").matches) {
      // Closing the sheet without choosing anything counts as an error.
      return navigator.share({ text, url }).catch(() => {});
    }
    const hasCopied = await navigator.clipboard.writeText(text + url).then(() => true, () => false);
    shareButton.textContent = hasCopied ? "Copied" : "Can't copy";
    setTimeout(() => { shareButton.textContent = "Share"; }, 2500);
  }

  function show(isNew = false): void {
    const state = game.serialize();
    board.show(state);
    board.showDice(state.dice, state.remainingDice, "white", isNew);
    board.markMovable(isOpen() ? state.legalMoves.map((move) => placeOf(move.from, "from")) : []);
    showPlayers(state, { length: 1, whiteScore: 0, blackScore: 0 }, { white: "You", black: "Opponent" }, isOpen());
    // There is no match in a puzzle.
    for (const score of document.querySelectorAll(".points")) score.textContent = "";

    undo.hidden = reset.hidden = result !== null || (isChecking && earlier !== undefined);
    undo.disabled = reset.disabled = !isOpen() || moves.length === 0;
    shareButton.hidden = !result;
    main.textContent = result ? "Done" : isChecking ? "Checking..." : "Check";
    main.disabled = !result && !canCheck();
    describe();
  }

  function describe(): void {
    const title = `Daily puzzle #${number}`;
    if (!result) return say(title, `Find the best play for ${game.dice.join("-")}.`, problem || "Winning a gammon counts double. Your first answer is the one that counts.", problem ? "problem" : "plain");
    const { loss, best, played } = result;
    const verdict = verdictOf({ loss });
    const streak = answers.streakOn(number);
    const days = streak > 1 ? `${streak} days in a row. ` : "";
    const bestText = describePlay(best, "white");
    if (played) board.compare("white", best.map(asStep), verdict === "best" ? null : played.map(asStep));
    else board.compare("white", best.map(asStep), null);
    if (verdict === "best") return say(title, `You found the best play: ${bestText}.`, `${days}${MIDNIGHT}`, "praise");
    const words = verdict === "fine" ? "Very close" : verdict === "mistake" ? "Not quite" : "Not this time";
    const yours = played ? `You played ${describePlay(played, "white")}, which scores` : "You scored";
    say(title, `${words}. Best: ${bestText}.`, `${yours} ${scoreOfLoss(loss)} out of 100. ${days}${MIDNIGHT}`, "plain");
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
