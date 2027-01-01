import { SkillHistory } from "./engine/skill";
import { describeMatch, EARLIER_KEY, EARLIER_LINE_KEY, GAMES_KEY, type LocalRecord, MATCH_KEY, SAVE_KEY, SKILL_KEY } from "./history";
import { gamesIn, unfinishedMatchIn } from "./unity-games";
import { LESSONS_KEY, Progress } from "./lessons/progress";
import { DICE_KEY } from "./online/dice-notes";
import { PuzzleAnswers, PUZZLES_KEY } from "./puzzle/answers";
import { FLIP_KEY } from "./settings-keys";
import { ANSWER_KEY } from "./statistics";
import { OLD_THEME_KEY, readThemes, THEMES_KEY, writeThemes } from "./themes";
import { readUnitySave, type UnitySave } from "./unity-save";
import { VOLUME_KEY } from "./feel";

/** Which parts have been brought along, counted up as more of the game moves. */
const DONE_KEY = "doublecube.board.imported";
const LATEST = 5;

/** Whether that is done. Before it is, a choice made in the Unity game may still be unknown here. */
export const isImported = () => Number(localStorage.getItem(DONE_KEY) ?? 0) >= LATEST;

/**
 * Brings along what the player had in the Unity game, which was the live one until January 2027, once. Keep this: some
 * players only come back after a long time. Choices already made here stay as they are.
 */
export async function importFromUnity(): Promise<void> {
  if (isImported()) return;
  const done = Number(localStorage.getItem(DONE_KEY) ?? 0);
  // Browsers have been known to leave a question like this unanswered. The next visit tries again.
  const late = Symbol();
  const save = await Promise.race([readUnitySave(), new Promise<typeof late>((resolve) => setTimeout(resolve, 1500, late))]);
  if (save === late) return;
  if (save) copyFrom(save, localStorage, done);
  localStorage.setItem(DONE_KEY, String(LATEST));
}

/** @param done The parts that came along on an earlier visit. */
export function copyFrom(save: UnitySave, storage: Pick<Storage, "getItem" | "setItem">, done = 0): void {
  const copy = (key: string, value: string | null) => { if (value !== null && storage.getItem(key) === null) storage.setItem(key, value); };
  const text = (key: string) => { const value = save.get(key); return typeof value === "string" ? value : null; };
  const number = (key: string) => { const value = save.get(key); return typeof value === "number" ? value : null; };

  const answer = number("DoubleCube.AnalyticsConsent");
  copy(ANSWER_KEY, answer === null ? null : answer === 1 ? "yes" : "no");
  // What was done here in the meantime stays, because the first visit may not have got an answer from the browser.
  const puzzles = text("obg_puzzles");
  if (done < 3 && puzzles) {
    const answers = PuzzleAnswers.fromText(puzzles);
    answers.include(PuzzleAnswers.fromText(storage.getItem(PUZZLES_KEY)));
    storage.setItem(PUZZLES_KEY, answers.toText());
  }
  if (done < 5) {
    copyGames();
    copyMatch();
  }
  // The same form here and there. Only matters for checking the dice of games that the Unity game began.
  if (done < 4) copy(DICE_KEY, text("obg_dice_notes"));
  const lessons = text("obg_tutorial");
  if (done < 2 && lessons) {
    const progress = Progress.fromText(storage.getItem(LESSONS_KEY));
    progress.include(Progress.fromText(lessons));
    storage.setItem(LESSONS_KEY, progress.toText());
  }
  if (done < 1) copyChoices();

  function copyGames(): void {
    const earlier = gamesIn(save);
    if (earlier.length === 0) return;
    const games: LocalRecord[] = JSON.parse(storage.getItem(GAMES_KEY) ?? "null")?.games ?? [];
    const isNew = ({ finishedAt }: LocalRecord) => !games.some((game) => game.finishedAt === finishedAt);
    storage.setItem(GAMES_KEY, JSON.stringify({ games: [...games, ...earlier.filter(isNew)].sort((a, b) => b.finishedAt - a.finishedAt) }));
  }

  /** A match that was begun here already stays the current one, and the earlier one waits beside it. */
  function copyMatch(): void {
    const earlier = unfinishedMatchIn(save);
    if (!earlier) return;
    const isFree = storage.getItem(MATCH_KEY) === null;
    storage.setItem(isFree ? SAVE_KEY : EARLIER_KEY, JSON.stringify(earlier));
    storage.setItem(isFree ? MATCH_KEY : EARLIER_LINE_KEY, describeMatch(earlier.level ?? null, earlier.match));
  }

  function copyChoices(): void {
    const themes = text("obg_themes");
    if (themes) {
      const { own, current } = readThemes(themes);
      copy(THEMES_KEY, writeThemes(own, storage.getItem(OLD_THEME_KEY) ?? current.id));
    }
    const volume = number("obg_sfx_volume");
    copy(VOLUME_KEY, volume === null ? null : String(Math.round(volume * 100) / 100));
    const flips = number("obg_flip_board");
    copy(FLIP_KEY, flips === null ? null : flips === 1 ? "on" : "off");

    const earlier = text("obg_skill");
    if (earlier) {
      const history = SkillHistory.fromText(earlier);
      history.include(SkillHistory.fromText(storage.getItem(SKILL_KEY)));
      storage.setItem(SKILL_KEY, history.toText());
    }
  }
}
