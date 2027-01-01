import type { SavedMatch } from "../../server/src/match";
import type { Move, PlayerColor } from "../../server/src/protocol";
import type { BackgammonGame } from "../../server/src/rules";
import { indexOf, placeOf, type Board, type BoardEvents } from "./board";
import { celebrate } from "./confetti";
import type { Position } from "../../server/src/engine/cells";
import { describePlay } from "./engine/notation";
import { verdictOf, type Decision, type Verdict } from "./engine/review";
import { think } from "./engine/think";
import { describeTry, hintFor, setUp } from "./exercises";
import { feel } from "./feel";
import { isOff, pathsFrom, quickMove, swapDice, targetsFrom, undoLast, withHits } from "./paths";
import { differenceOf, type NameOf } from "./review-words";
import { asStep, find, makeButton } from "./screen";

interface Table {
  board: Board;
  match: SavedMatch;
  nameOf: NameOf;
  positionAt(stop: number): Position;
  /** Shows the words beside the board. */
  say(title: string, verdict: Verdict | null, count: string, words: string, results: (boolean | null)[]): void;
  showPlayers(position: Position): void;
  onEnd(): void;
}

export interface Practice { events: BoardEvents; onKey(event: KeyboardEvent): void }

/** Goes back to each bad play of a game, and lets the player look for a better one. */
export function practise(exercises: Decision[], { board, match, nameOf, positionAt, say, showPlayers, onEnd }: Table): Practice {
  let number = 0;
  let game = fresh();
  let moves: Move[] = [];
  let state: "open" | "checking" | "wrong" | "found" | "shown" | "over" = "open";
  let words = "";
  /** The exercise whose hint was seen. Its button then shows the answer. */
  let hinted = -1;
  /** For each exercise whether it was solved without being shown, or null while nobody knows. */
  let results: (boolean | null)[] = exercises.map(() => null);

  const exercise = () => exercises[number];
  const player = (): PlayerColor => exercise().player;
  function fresh(): BackgammonGame { return setUp(exercises[number], positionAt(exercises[number].stop)); }
  const canCheck = () => state === "open" && game.getLegalMoves().length === 0;

  find("learning").replaceChildren();
  find("learning").hidden = false;
  document.body.classList.add("practicing");
  const stop = makeButton("Stop", "quiet", end);
  const undo = makeButton("Undo", "quiet", () => { undoLast(game, moves); moves.pop(); state = "open"; words = ""; feel.click(); show(); });
  const hint = makeButton("Hint", "quiet", () => { if (state === "wrong") begin(number); else feel.click(); hinted = number; words = hintFor(exercise(), positionAt(exercise().stop)); show(); });
  const reveal = makeButton("Show me", "quiet", () => { results[number] = false; finish("shown"); });
  const main = makeButton("Check", "go", () => {
    if (state === "over") { results = exercises.map(() => null); hinted = -1; begin(0); }
    else if (state === "found" || state === "shown") number + 1 < exercises.length ? begin(number + 1) : sumUp();
    else if (state === "wrong") begin(number);
    else if (canCheck()) void check();
  });

  function end(): void {
    state = "over";
    find("learning").replaceChildren();
    find("learning").hidden = true;
    document.body.classList.remove("practicing");
    onEnd();
  }

  function begin(next: number): void {
    number = next;
    game = fresh();
    moves = [];
    state = "open";
    words = "";
    feel.roll();
    show(true);
  }

  function play(steps: Move[]): void {
    const { to, hits } = withHits(game, steps).at(-1)!;
    for (const step of steps) {
      game.makeMove(player(), step.from, step.to);
      moves.push(step);
    }
    (hits ? feel.hit : isOff(to) ? feel.off : feel.move)();
    show();
  }

  async function check(): Promise<void> {
    const asked = number;
    state = "checking";
    words = "";
    show();
    try {
      const { loss } = await think("play", fresh(), match, { played: moves });
      if (state !== "checking" || asked !== number) return; // Stopped meanwhile.
      const verdict = verdictOf({ loss });
      if (verdict === "best" || verdict === "fine") {
        results[number] ??= true;
        const [mine, best] = [withHits(fresh(), moves), exercise().best].map((play) => describePlay(play, player()));
        const { stop } = exercise();
        // What sets the best move apart may not be true of another one that is as good.
        words = mine === best ? `${mine} is the best move. ${differenceOf(exercise(), positionAt(stop)).replace("The better move", "It")}`.trim()
          : `${mine} is ${verdict === "best" ? "as good as" : "nearly as good as"} the best move, ${best}.`;
        feel.win();
        celebrate();
        finish("found");
      } else {
        words = describeTry(loss, exercise().loss);
        state = "wrong";
        feel.turn();
        show();
      }
    } catch (error) {
      console.error(error);
      if (state !== "checking") return;
      state = "open";
      words = "Checking didn't work. Please try again.";
      show();
    }
  }

  /** The plays are drawn on the position they start from. */
  function finish(how: "found" | "shown"): void {
    state = how;
    game = fresh();
    moves = [];
    show();
  }

  function sumUp(): void {
    state = "over";
    show();
  }

  function show(isNew = false): void {
    const { player, dice, best, played, stop: at } = exercise();
    const now = game.serialize();
    const isOpen = state === "open";
    board.show(now);
    board.showDice(now.dice, now.remainingDice, player, isNew);
    board.markMovable(isOpen ? now.legalMoves.map((move) => placeOf(move.from, "from")) : []);
    if (state === "found" || state === "shown") board.compare(player, best.map(asStep), played.map(asStep));
    else board.showTrail(player, []);
    showPlayers(now);

    const isDone = state === "found" || state === "shown";
    undo.hidden = hint.hidden = reveal.hidden = isDone || state === "over";
    if (hinted === number) hint.hidden = true;
    else reveal.hidden = true;
    hint.disabled = state === "checking";
    undo.disabled = state === "checking" || moves.length === 0;
    reveal.disabled = state === "checking";
    main.textContent = state === "over" ? "Again" : isDone ? (number + 1 < exercises.length ? "Next" : "Finish") : state === "wrong" ? "Try again" : state === "checking" ? "Checking..." : "Check";
    main.disabled = state === "checking" || (isOpen && !canCheck());
    stop.textContent = state === "over" ? "Summary" : "Stop";

    const count = `${number + 1} of ${exercises.length}`;
    const name = nameOf(player);
    const difference = differenceOf(exercise(), positionAt(at)).replace("The better move", "It");
    if (state === "over") {
      const found = results.filter(Boolean).length;
      say(found === exercises.length ? "You found them all!" : "That was the last one", null, "", `You found ${found} of ${exercises.length} better moves yourself.`, results);
    } else if (state === "found") say("That's it!", "best", count, words, results);
    else if (state === "shown") say("The better move", null, count, `${describePlay(best, player)}. ${difference}`.trim(), results);
    else if (state === "wrong") say("Not quite", "mistake", count, words, results);
    else say("Find the better move", null, count, words || `${name} rolled ${dice.join("-")} and played ${describePlay(played, player)}. There was something better. Move the checkers to try it.`, results);
  }

  show(true);
  return {
    events: {
      pickUp(place) {
        const targets = state === "open" ? targetsFrom(game, place) : [];
        if (targets.length > 0) feel.pickUp();
        return targets;
      },
      drop(from, to) {
        const steps = pathsFrom(game, indexOf(from, player())).get(indexOf(to, player()));
        if (steps) play(steps);
      },
      quickMove(from) {
        const move = quickMove(game, indexOf(from, player()));
        if (move) play([move]);
      },
      tapDice() { if (state === "open" && swapDice(game)) { feel.click(); show(); } },
      tapCube() {},
    },
    onKey(event) {
      const isOnButton = event.target instanceof HTMLButtonElement;
      if ((event.key === " " || event.key === "Enter") && !isOnButton) { event.preventDefault(); main.click(); }
      else if (event.key === "z" && !undo.hidden) undo.click();
      else if (event.key === "Escape") end();
    },
  };
}
