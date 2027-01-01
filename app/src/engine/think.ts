import type { SavedMatch } from "../../../server/src/match";
import type { PlayerColor } from "../../../server/src/protocol";
import type { GameRecord } from "../../../server/src/record";
import type { BackgammonGame } from "../../../server/src/rules";
import type { Review } from "./review";
import type { Answers, Details } from "./worker";

let worker: Worker | null = null;
let lastId = 0;
interface Waiting { resolve: (answer: never) => void; reject: (error: Error) => void; onProgress?: (done: number) => void }
const waiting = new Map<number, Waiting>();

function startWorker(): Worker {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data: { id, answer, problem, progress } }) => {
    const question = waiting.get(id);
    if (progress !== undefined) return question?.onProgress?.(progress);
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
export function think<Q extends keyof Answers>(question: Q, game: BackgammonGame, match: SavedMatch | null, details: Details = {}): Promise<ReturnType<Answers[Q]>> {
  const { legalMoves: _, ...position } = game.serialize();
  return send({ question, position, match, details });
}

/** Judges a finished game, which takes a few seconds. */
export function review(record: GameRecord, players: PlayerColor[], onProgress: (done: number) => void): Promise<Review> {
  return send({ question: "review", record, players }, onProgress);
}

function send<T>(message: object, onProgress?: (done: number) => void): Promise<T> {
  worker ??= startWorker();
  const id = ++lastId;
  worker.postMessage({ id, ...message });
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject, onProgress }));
}
