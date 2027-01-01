/**
 * How a game is likely to end, for the player about to roll. Each chance includes the bigger results: win counts
 * gammons, and winGammon counts backgammons.
 */
export interface Chances {
  win: number;
  winGammon: number;
  winBackgammon: number;
  loseGammon: number;
  loseBackgammon: number;
}

export function noChances(): Chances {
  return { win: 0, winGammon: 0, winBackgammon: 0, loseGammon: 0, loseBackgammon: 0 };
}

/** The same position as the other player sees it. */
export function turned({ win, winGammon, winBackgammon, loseGammon, loseBackgammon }: Chances): Chances {
  return { win: 1 - win, winGammon: loseGammon, winBackgammon: loseBackgammon, loseGammon: winGammon, loseBackgammon: winBackgammon };
}

/** A game already won, by 1, 2 or 3 times the stake. */
export function won(size: number): Chances {
  return { win: 1, winGammon: size >= 2 ? 1 : 0, winBackgammon: size >= 3 ? 1 : 0, loseGammon: 0, loseBackgammon: 0 };
}

/** The same position as judged by someone a little too hopeful, or too gloomy when negative. */
export function shifted(chances: Chances, by: number): Chances {
  const win = Math.max(0.001, Math.min(0.999, chances.win + by));
  const more = chances.win > 0 ? win / chances.win : 0;
  const less = chances.win < 1 ? (1 - win) / (1 - chances.win) : 0;
  return {
    win,
    winGammon: chances.winGammon * more,
    winBackgammon: chances.winBackgammon * more,
    loseGammon: chances.loseGammon * less,
    loseBackgammon: chances.loseBackgammon * less,
  };
}

export function add(sum: Chances, other: Chances, weight: number): void {
  sum.win += other.win * weight;
  sum.winGammon += other.winGammon * weight;
  sum.winBackgammon += other.winBackgammon * weight;
  sum.loseGammon += other.loseGammon * weight;
  sum.loseBackgammon += other.loseBackgammon * weight;
}

/**
 * What gammons and backgammons are worth on top of a plain win, where a plain win is worth 1. In a long match each adds
 * about 1 more. Near the end of one they can be worth nothing, or everything.
 */
export type ResultValues = Omit<Chances, "win">;

/** From -1 for a certain plain loss to 1 for a certain plain win, and beyond for the bigger results. */
export function scoreOf(chances: Chances, values: ResultValues): number {
  return 2 * chances.win - 1
    + chances.winGammon * values.winGammon + chances.winBackgammon * values.winBackgammon
    - chances.loseGammon * values.loseGammon - chances.loseBackgammon * values.loseBackgammon;
}

export function turnedValues({ winGammon, winBackgammon, loseGammon, loseBackgammon }: ResultValues): ResultValues {
  return { winGammon: loseGammon, winBackgammon: loseBackgammon, loseGammon: winGammon, loseBackgammon: winBackgammon };
}
