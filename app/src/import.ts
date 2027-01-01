import { SkillHistory } from "./engine/skill";
import { SKILL_KEY } from "./history";
import { LESSONS_KEY } from "./lessons/progress";
import { FLIP_KEY } from "./settings-keys";
import { ANSWER_KEY } from "./statistics";
import { OLD_THEME_KEY, readThemes, THEMES_KEY, writeThemes } from "./themes";
import { readUnitySave, type UnitySave } from "./unity-save";
import { VOLUME_KEY } from "./feel";

/** Which parts have been brought along, counted up as more of the game moves. */
const DONE_KEY = "doublecube.board.imported";
const LATEST = 2;

/** Brings along what the player had in the Unity game, once. Choices already made here stay as they are. */
export async function importFromUnity(): Promise<void> {
  const done = Number(localStorage.getItem(DONE_KEY) ?? 0);
  // An answer about statistics can still be given in the Unity game later on, and it counts here too.
  if (done >= LATEST && localStorage.getItem(ANSWER_KEY)) return;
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
  if (done < 2) copy(LESSONS_KEY, text("obg_tutorial"));
  if (done < 1) copyChoices();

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
