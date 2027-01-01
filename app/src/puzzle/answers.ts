import { verdictOf } from "../engine/review";
import { scoreOfSkill } from "../engine/skill";

export const PUZZLES_KEY = "doublecube.board.puzzles";
/** Losses are stored as whole numbers of this size. */
const STORED_UNIT = 0.0001;
const SQUARES = 5;

/** The player's first answer to one day's puzzle, which is the one that counts. */
export interface PuzzleAnswer {
  number: number;
  /** What it cost compared with the best play, where 1 is the value of a plain win compared with an even game. */
  loss: number;
  /** The moves, as `writePlay` writes them. */
  play: string;
}

/**
 * Which puzzles the player has answered. Everything is worked out from the answers, and none is ever dropped. So a wrong
 * clock can't lose a streak: answers from the future wait until their day comes.
 */
export class PuzzleAnswers {
  private readonly answers = new Map<number, PuzzleAnswer>();

  /** Reads number:loss:play, one answer after another, which is also how the Unity game stores them. Skips the rest. */
  static fromText(text: string | null): PuzzleAnswers {
    const answers = new PuzzleAnswers();
    for (const part of (text ?? "").split(";")) {
      const match = /^(\d+):(\d+):([^:]*)$/.exec(part);
      if (match) answers.add({ number: Number(match[1]), loss: Number(match[2]) * STORED_UNIT, play: match[3] });
    }
    return answers;
  }

  toText(): string {
    return [...this.answers.values()].sort((a, b) => a.number - b.number)
      .map(({ number, loss, play }) => `${number}:${Math.round(loss / STORED_UNIT)}:${play}`).join(";");
  }

  answerTo(number: number): PuzzleAnswer | undefined {
    return this.answers.get(number);
  }

  /** Does nothing when there is an answer already. */
  add(answer: PuzzleAnswer): void {
    if (!this.answers.has(answer.number)) this.answers.set(answer.number, answer);
  }

  include(other: PuzzleAnswers): void {
    for (const answer of other.answers.values()) this.add(answer);
  }

  /**
   * How many days in a row the player has answered. Today doesn't break it while there's still time. Tomorrow counts
   * too: someone who flies west can get a date they already had.
   */
  streakOn(today: number): number {
    const last = [today + 1, today, today - 1].find((number) => this.answers.has(number));
    if (last === undefined) return 0;
    let first = last;
    while (this.answers.has(first)) first--;
    return last - first;
  }
}

/** From 0 to 100, on the same scale as game review. */
export function scoreOfLoss(loss: number): number {
  return scoreOfSkill({ decisions: 1, loss });
}

/** What to tell others about an answer without giving the puzzle away. */
export function describeForOthers(number: number, loss: number, streak: number): string {
  const isBest = verdictOf({ loss }) === "best";
  const full = isBest ? SQUARES : Math.min(SQUARES - 1, Math.floor((scoreOfLoss(loss) * SQUARES) / 100));
  const squares = "\u{1F7E9}".repeat(full) + "\u2B1C".repeat(SQUARES - full);
  const days = streak > 1 ? `\n${streak} days in a row` : "";
  return `DoubleCube daily puzzle #${number}\n${squares} ${isBest ? "Found the best play!" : `${scoreOfLoss(loss)}/100`}${days}\n`;
}
