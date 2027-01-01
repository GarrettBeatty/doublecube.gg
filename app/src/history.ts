import type { GameRecord } from "../../server/src/record";
import { SkillHistory, type Skill } from "./engine/skill";

const KEY = "doublecube.board.games";
const MATCH_KEY = "doublecube.board.match";
export const SKILL_KEY = "doublecube.board.skill";
const KEPT = 20;

export interface LocalRecord extends GameRecord {
  /** The computer's level, such as "level 3". */
  opponentDetail?: string;
}

/** The finished games on this device, newest first. The website lists them too (site/landing/games.html). */
export function finishedGames(): LocalRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null")?.games ?? [];
  } catch {
    return [];
  }
}

/** Returns when it finished, which is what it is found by. */
export function saveGame(record: LocalRecord): number {
  const games = finishedGames();
  while (games.some(({ finishedAt }) => finishedAt === record.finishedAt)) record.finishedAt++;
  localStorage.setItem(KEY, JSON.stringify({ games: [record, ...games].slice(0, KEPT) }));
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

/** A line about the unfinished match, for the website's list. */
export function rememberMatch(line: string | null): void {
  if (line) localStorage.setItem(MATCH_KEY, line);
  else localStorage.removeItem(MATCH_KEY);
}
