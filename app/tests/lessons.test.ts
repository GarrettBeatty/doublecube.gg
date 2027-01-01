import { describe, expect, test } from "vitest";
import { Match } from "../../server/src/match";
import type { Move } from "../../server/src/protocol";
import { BackgammonGame } from "../../server/src/rules";
import { adviseCube } from "../../server/src/engine/cube";
import { copyFrom } from "../src/import";
import { whyNot } from "../src/lessons/explain";
import { LESSONS } from "../src/lessons/lessons";
import { LESSONS_KEY, Progress } from "../src/lessons/progress";
import { gameAtStart, LessonRunner, type Lesson } from "../src/lessons/runner";
import { newAnalyst } from "./engine-cases";

const steps = LESSONS.flatMap((lesson) => lesson.steps.map((step, index) => ({ name: `${lesson.id} ${index + 1}`, lesson, index, step })));
const lessonCalled = (id: string) => LESSONS.find((lesson) => lesson.id === id)!;
const move = (from: number, to: number): Move => ({ from: 24 - from, to: 24 - to });
const look = (game: BackgammonGame) => { const { legalMoves: _, dice: __, ...rest } = game.serialize(); return { ...rest, remainingDice: [...rest.remainingDice].sort() }; };
const playAll = (game: BackgammonGame, moves: Move[]) => { for (const { from, to } of moves) game.makeMove(game.turn, from, to); };

function doStep(runner: LessonRunner): void {
  switch (runner.step.kind) {
    case "roll": runner.roll(); break;
    case "move": runner.play(runner.solve()!); break;
    case "endTurn": runner.endTurn(); break;
    case "double": runner.offerDouble(); break;
    case "choice": runner.choose(runner.step.rightAnswer!); break;
    case "watch": runner.rollForBlack(); runner.finishWatching();
  }
}

/** Every way to play what a step asks for. */
function waysToDo(lesson: Lesson, index: number, made: Move[] = []): Move[][] {
  const runner = new LessonRunner(lesson, index);
  if (made.length > 0 && !runner.play(made)) return [];
  if (runner.isStepDone) return [made];
  return runner.game.getLegalMoves().flatMap((next) => waysToDo(lesson, index, [...made, next]));
}

test("every lesson has an ID that can be saved, and sets up the board first", () => {
  expect(LESSONS.map(({ id }) => id)).toEqual(["moving", "blocking", "hitting", "bearing-off", "gammons", "cube"]);
  for (const lesson of LESSONS) expect(lesson.steps[0].white).toBeDefined();
});

describe.each(steps)("step $name", ({ lesson, index, step }) => {
  test("has all checkers", () => {
    const { points, whiteBar, whiteOff, blackBar, blackOff } = gameAtStart(lesson, index);
    expect(points.reduce((sum, count) => sum + Math.max(0, count), whiteBar + whiteOff)).toBe(15);
    expect(points.reduce((sum, count) => sum + Math.max(0, -count), blackBar + blackOff)).toBe(15);
  });

  test("can be done under the real rules", () => {
    const runner = new LessonRunner(lesson, index);
    const { game } = runner;
    if (step.kind === "roll") expect([game.turnPhase, game.turn, step.dice?.length]).toEqual(["roll", "white", 2]);
    if (step.kind === "move") {
      expect(game.turn).toBe("white");
      expect(step.white === undefined).toBe(step.dice === undefined);
      expect(runner.solve()!.length).toBeGreaterThan(0);
    }
    if (step.kind === "choice") expect(step.nudge && step.answers?.[step.rightAnswer!]).toBeTruthy();
    if (step.kind === "watch" && step.dice) {
      runner.rollForBlack();
      expect(runner.game.turn).toBe("black");
      expect(runner.game.getLegalMoves().length === 0).toBe(!step.play);
    }
    doStep(runner);
    expect(runner.isStepDone).toBe(step.kind !== undefined);
  });

  // What follows is worked out from the asked-for play, so it must be the only thing that can happen.
  test("leaves one way to go on", () => {
    const next = lesson.steps[index + 1];
    const carriesOn = next !== undefined && next.white === undefined;
    if (step.kind === "watch" && step.dice) expect(carriesOn).toBe(false);
    if (step.kind !== "move") return;
    if (!step.play) return expect(carriesOn).toBe(false);
    const dice = waysToDo(lesson, index).map((way) => {
      const game = gameAtStart(lesson, index);
      playAll(game, way);
      return [...game.remainingDice].sort().join();
    });
    expect(new Set(dice).size).toBe(1);
  });

  test("explains itself when another play is possible", () => {
    if (step.kind !== "move" || step.nudge) return;
    for (const other of gameAtStart(lesson, index).getLegalMoves()) expect(new LessonRunner(lesson, index).play([other])).toBe(true);
  });

  test("is short", () => {
    for (const text of [step.text, step.praise ?? "", step.nudge ?? ""]) expect(text.length).toBeLessThanOrEqual(140);
    for (const point of [...(step.marks ?? []), ...(step.arrow ?? [])]) expect(point >= 1 && point <= 24).toBe(true);
  });
});

test("wins are worth what the lesson says", () => {
  const winAfter = (index: number) => {
    const runner = new LessonRunner(lessonCalled("gammons"), index);
    runner.play(runner.solve()!);
    return runner.game.getGameOverResult()!.winType;
  };
  expect([winAfter(0), winAfter(1)]).toEqual(["normal", "gammon"]);
});

test("the answers about the cube agree with the engine", () => {
  const analyst = newAnalyst();
  const match = new Match(7).save();
  for (const { lesson, index, step } of steps) {
    if (!step.cube || (step.kind !== "double" && step.kind !== "choice")) continue;
    const game = gameAtStart(lesson, index);
    const advice = adviseCube(game, match, analyst.judge(game, match, 2));
    expect(advice.shouldTake, step.text).toBe(step.rightAnswer !== 1);
    if (step.kind === "double") expect(advice.shouldDouble).toBe(true);
  }
});

test("every lesson can be played or skipped to the end", () => {
  for (const lesson of LESSONS) {
    const [runner, skipper] = [new LessonRunner(lesson), new LessonRunner(lesson)];
    while (!runner.isFinished) {
      doStep(runner);
      const played = runner.game;
      runner.goOn();
      skipper.goOn();
      if (!runner.isFinished && runner.step.white === undefined) expect(look(runner.game)).toEqual(look(played));
      if (!runner.isFinished) expect(look(skipper.game)).toEqual(look(runner.game));
    }
    expect(skipper.isFinished).toBe(true);
  }
});

test("a wrong move leaves the board alone, and two bring help", () => {
  const runner = new LessonRunner(lessonCalled("moving"), 4);
  const before = look(runner.game);
  expect(runner.play([move(13, 9)])).toBe(false);
  expect(look(runner.game)).toEqual(before);
  expect([runner.feedback, runner.isPraise, runner.needsHelp]).toEqual([runner.step.nudge, false, false]);
  runner.play([move(13, 9)]);
  expect(runner.needsHelp).toBe(true);
  expect(runner.play([move(8, 4)])).toBe(true);
  expect([runner.isStepDone, runner.isPraise, runner.needsHelp]).toEqual([true, true, false]);
  runner.goOn();
  expect(runner.feedback).toBe("That's the 4 used.");
});

test("moves count in any order, and going back starts the step over first", () => {
  const runner = new LessonRunner(lessonCalled("hitting"), 1);
  const start = look(runner.game);
  expect(runner.play([move(6, 4)])).toBe(true);
  expect(runner.isStepDone).toBe(false);
  expect(runner.play([move(24, 20)])).toBe(false);
  runner.back();
  expect([runner.index, runner.canRetry, look(runner.game)]).toEqual([1, false, start]);
  expect(runner.play([move(6, 4)]) && runner.play([move(8, 4)]) && runner.isStepDone).toBe(true);
  expect(runner.game.blackBar).toBe(1);
  runner.back();
  runner.back();
  expect([runner.index, runner.canGoBack]).toEqual([0, false]);
  expect(new LessonRunner(lessonCalled("moving"), 99).index).toBe(0);
});

test("rolling instead of doubling is refused, and a wrong answer can be tried again", () => {
  const double = new LessonRunner(lessonCalled("cube"), 1);
  expect([double.roll(), double.feedback, double.game.turnPhase]).toEqual([false, double.step.nudge, "roll"]);
  const answer = new LessonRunner(lessonCalled("cube"), 3);
  expect([answer.choose(1), answer.game.pendingDouble, answer.choose(0)]).toEqual([false, true, true]);
  expect([answer.game.doublingCube, answer.game.cubeOwner]).toEqual([2, "white"]);
});

test("says why a move isn't legal", () => {
  const game = gameAtStart(lessonCalled("blocking"), 1); // 5-3 from the start
  const why = (from: number, to: number) => whyNot(game, 24 - from, 24 - to);
  expect(why(24, 19)).toContain("blocked");
  expect(why(6, 8)).toContain("backwards");
  expect(why(13, 11)).toContain("a 5 and a 3");
  expect(why(6, 0)).toContain("home");
  expect(whyNot(gameAtStart(lessonCalled("hitting"), 3), 11, 17)).toContain("bar");
  game.loadState({ dice: [5, 5], remainingDice: [5, 5, 5, 5] });
  expect(why(13, 9)).toContain("4 moves of 5");
  expect(why(24, 14)).toContain("on the way");
});

test("keeps progress, suggests the next lesson, and reads what Unity saved", () => {
  const [first, second, third] = LESSONS;
  const progress = new Progress();
  expect(progress.nextAfter()).toBe(first);
  progress.reach(first, 3);
  progress.finish(second);
  const loaded = Progress.fromText(progress.toText());
  expect([loaded.stepOf(first), loaded.isDone(first), loaded.isDone(second), loaded.stepOf(second), loaded.doneCount]).toEqual([3, false, true, 0, 1]);
  expect([loaded.nextAfter(first), loaded.nextAfter(LESSONS[5])]).toEqual([third, first]);
  for (const lesson of LESSONS) loaded.finish(lesson);
  expect(loaded.nextAfter(first)).toBeUndefined();
  expect(Progress.fromText("nonsense;moving:x:1;cube:0:99").stepOf(LESSONS[5])).toBe(0);

  const storage = new Map<string, string>();
  const access = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) };
  copyFrom(new Map([["obg_tutorial", "moving:1:0;blocking:0:2"]]), access, 1);
  expect([...storage]).toEqual([[LESSONS_KEY, "moving:1:0;blocking:0:2"]]);
});
