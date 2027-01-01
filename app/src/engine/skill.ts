import type { PlayerColor } from "../../../server/src/protocol";
import type { Review } from "./review";

/** How well somebody decided, in one game or in several together. Luck plays no part in it. */
export interface Skill { decisions: number; loss: number }

// Sets how fast the score falls. A strong player gives up about 0.01 a decision, a beginner 0.06 or more.
const STEEPNESS = 15;
const MOST_GAMES = 100;
/** A game with fewer decisions than this says too little to count. */
export const FEWEST_DECISIONS = 5;
// How many games to compare with as many before them. One game alone is mostly chance.
const COMPARED = 5;
const FEWEST_TO_COMPARE = 4;
/** Losses are stored as whole numbers of this size. */
const STORED_UNIT = 0.0001;

/** From 0 to 100, where 100 is the engine's own play. */
export function scoreOfSkill({ decisions, loss }: Skill): number {
  return decisions === 0 ? 100 : Math.round(100 * Math.exp((-STEEPNESS * loss) / decisions));
}

export function skillOf({ decisions }: Review, player: PlayerColor): Skill {
  const own = decisions.filter((decision) => decision.player === player);
  return { decisions: own.length, loss: own.reduce((sum, { loss }) => sum + loss, 0) };
}

/** The player's results from reviewed games, to show whether they are improving. */
export class SkillHistory {
  /** By when the game ended, which also identifies it. Oldest first. */
  private games = new Map<number, Skill>();

  /** Reads what `toText` wrote, which is also how the Unity game stores it: time:decisions:loss, one game after another. */
  static fromText(text: string | null): SkillHistory {
    const history = new SkillHistory();
    for (const game of (text ?? "").split(";")) {
      if (!/^\d+:\d+:\d+$/.test(game)) continue;
      const [finishedAt, decisions, loss] = game.split(":").map(Number);
      history.add(finishedAt, { decisions, loss: loss * STORED_UNIT });
    }
    return history;
  }

  toText(): string {
    return [...this.games].map(([finishedAt, { decisions, loss }]) => `${finishedAt}:${decisions}:${Math.round(loss / STORED_UNIT)}`).join(";");
  }

  get count(): number {
    return this.games.size;
  }

  /** Reviewing a game again replaces its result. Games that are too short don't count. */
  add(finishedAt: number, skill: Skill): void {
    if (skill.decisions < FEWEST_DECISIONS) return;
    this.games.set(finishedAt, skill);
    this.games = new Map([...this.games].sort(([a], [b]) => a - b).slice(-MOST_GAMES));
  }

  /** Adds the games of another history. */
  include(other: SkillHistory): void {
    for (const [finishedAt, skill] of other.games) this.add(finishedAt, skill);
  }

  /** The scores of the most recent games, oldest first. */
  latestScores(count: number): number[] {
    return [...this.games.values()].slice(-count).map(scoreOfSkill);
  }

  /** The score over the latest games together, and over the ones before them if there are enough to compare. */
  trend(): { games: number; recent: number; earlier: number | null } {
    const games = this.count < FEWEST_TO_COMPARE ? this.count : Math.min(COMPARED, Math.floor(this.count / 2));
    const together = (start: number) => scoreOfSkill([...this.games.values()].slice(start, start + games)
      .reduce((sum, { decisions, loss }) => ({ decisions: sum.decisions + decisions, loss: sum.loss + loss }), { decisions: 0, loss: 0 }));
    return { games, recent: together(this.count - games), earlier: this.count < FEWEST_TO_COMPARE ? null : together(this.count - 2 * games) };
  }
}
