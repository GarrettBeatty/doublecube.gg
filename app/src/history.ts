import type { GameRecord } from "../../server/src/record";
import { SkillHistory, type Skill } from "./engine/skill";

export const GAMES_KEY = "doublecube.board.games";
export const MATCH_KEY = "doublecube.board.match";
export const SKILL_KEY = "doublecube.board.skill";
const KEPT = 50;
/** The match that is being played, and one from the Unity game that waits beside it. Each has a line for the website's list. */
export const SAVE_KEY = "doublecube.board.saved";
export const EARLIER_KEY = "doublecube.board.earlier";
export const EARLIER_LINE_KEY = "doublecube.board.match.earlier";

export interface LocalRecord extends GameRecord {
  /** The computer's level, such as "level 3". */
  opponentDetail?: string;
}

/** The finished games on this device, newest first. The website lists them too (site/landing/games.html). */
export function finishedGames(): LocalRecord[] {
  try {
    return JSON.parse(localStorage.getItem(GAMES_KEY) ?? "null")?.games ?? [];
  } catch {
    return [];
  }
}

/** Returns when it finished, which is what it is found by. */
export function saveGame(record: LocalRecord): number {
  const games = finishedGames();
  while (games.some(({ finishedAt }) => finishedAt === record.finishedAt)) record.finishedAt++;
  localStorage.setItem(GAMES_KEY, JSON.stringify({ games: [record, ...games].slice(0, KEPT) }));
  return record.finishedAt;
}

/** Adds a reviewed game's result, and returns all of them. They are kept longer than the games themselves. */
export function saveSkill(finishedAt: number, skill: Skill): SkillHistory {
  const history = SkillHistory.fromText(localStorage.getItem(SKILL_KEY));
  history.add(finishedAt, skill);
  localStorage.setItem(SKILL_KEY, history.toText());
  return history;
}

export const hasUnfinishedMatch = () => localStorage.getItem(MATCH_KEY) !== null;

/** A line about an unfinished match, for the website's list. */
export const describeMatch = (level: number | null, { whiteScore, blackScore }: { whiteScore: number; blackScore: number }) =>
  `${level === null ? "Pass and play" : `vs Computer, level ${level}`}  \u00b7  ${whiteScore}-${blackScore}`;

/** Puts the match from the Unity game in the place of the current one, which waits instead. */
export function swapWithEarlier(): void {
  if (localStorage.getItem(EARLIER_KEY) === null) return;
  for (const [key, other] of [[SAVE_KEY, EARLIER_KEY], [MATCH_KEY, EARLIER_LINE_KEY]]) {
    const [current, earlier] = [localStorage.getItem(key), localStorage.getItem(other)];
    for (const [place, value] of [[key, earlier], [other, current]] as const) {
      if (value === null) localStorage.removeItem(place);
      else localStorage.setItem(place, value);
    }
  }
  // A finished match has nothing to come back for.
  if (localStorage.getItem(EARLIER_LINE_KEY) === null) localStorage.removeItem(EARLIER_KEY);
}

export function rememberMatch(line: string | null): void {
  if (line) localStorage.setItem(MATCH_KEY, line);
  else localStorage.removeItem(MATCH_KEY);
}
