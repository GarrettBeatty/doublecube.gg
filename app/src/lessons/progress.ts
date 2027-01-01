import { LESSONS } from "./lessons";
import type { Lesson } from "./runner";

export const LESSONS_KEY = "doublecube.board.lessons";

/** Which lessons are done, and where the player stopped in the others. Written the way the Unity game did. */
export class Progress {
  private readonly entries = new Map<string, { isDone: boolean; step: number }>();

  /** Anything it doesn't understand is left out, so that old progress always loads. */
  static fromText(text: string | null): Progress {
    const progress = new Progress();
    for (const part of (text ?? "").split(";")) {
      const match = /^([^:]+):(\d+):(-?\d+)$/.exec(part);
      if (match) progress.entries.set(match[1], { isDone: match[2] === "1", step: Math.max(0, Number(match[3])) });
    }
    return progress;
  }

  toText(): string {
    return [...this.entries].map(([id, { isDone, step }]) => `${id}:${isDone ? 1 : 0}:${step}`).join(";");
  }

  isDone(lesson: Lesson): boolean {
    return this.entries.get(lesson.id)?.isDone ?? false;
  }

  /** The step to go on from: 0 when it's new or was finished, or has become shorter in the meantime. */
  stepOf(lesson: Lesson): number {
    const step = this.entries.get(lesson.id)?.step ?? 0;
    return step < lesson.steps.length ? step : 0;
  }

  get doneCount(): number {
    return LESSONS.filter((lesson) => this.isDone(lesson)).length;
  }

  reach(lesson: Lesson, step: number): void {
    this.entries.set(lesson.id, { isDone: this.isDone(lesson), step });
  }

  finish(lesson: Lesson): void {
    this.entries.set(lesson.id, { isDone: true, step: 0 });
  }

  /** Adds what was done elsewhere. */
  include(other: Progress): void {
    for (const [id, { isDone, step }] of other.entries) {
      const own = this.entries.get(id);
      this.entries.set(id, { isDone: isDone || (own?.isDone ?? false), step: own?.step ?? step });
    }
  }

  /** The next lesson worth doing: later ones first, then any left out. Without a lesson it looks from the first one. */
  nextAfter(lesson?: Lesson): Lesson | undefined {
    const after = lesson ? LESSONS.indexOf(lesson) + 1 : 0;
    return [...LESSONS.slice(after), ...LESSONS.slice(0, after)].find((next) => !this.isDone(next));
  }
}

export const loadProgress = () => Progress.fromText(localStorage.getItem(LESSONS_KEY));
export const saveProgress = (progress: Progress) => localStorage.setItem(LESSONS_KEY, progress.toText());
