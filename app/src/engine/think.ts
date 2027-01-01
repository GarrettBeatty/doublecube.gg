import type { SavedMatch } from "../../../server/src/match";
import type { BackgammonGame } from "../../../server/src/rules";
import type { Answers, Details } from "./worker";

let worker: Worker | null = null;
let lastId = 0;
const waiting = new Map<number, { resolve: (answer: never) => void; reject: (error: Error) => void }>();

function startWorker(): Worker {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data: { id, answer, problem } }) => {
    const question = waiting.get(id);
    waiting.delete(id);
    if (problem) fail(new Error(problem), question);
    else question?.resolve(answer as never);
  });
  worker.addEventListener("error", () => fail(new Error("The engine didn't start")));
  return worker;
}

/** The next question starts over, in case it was only the connection. */
function fail(error: Error, question?: { reject: (error: Error) => void }): void {
  question?.reject(error);
  for (const { reject } of waiting.values()) reject(error);
  waiting.clear();
  worker?.terminate();
  worker = null;
}

/** Asks the engine, which works in the background. */
export function think<Q extends keyof Answers>(question: Q, game: BackgammonGame, match: SavedMatch, details: Details = {}): Promise<ReturnType<Answers[Q]>> {
  worker ??= startWorker();
  const id = ++lastId;
  const { legalMoves: _, ...position } = game.serialize();
  worker.postMessage({ id, question, position, match, details });
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
}
