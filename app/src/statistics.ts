/** What the page has where statistics are set up (site/analytics.js). Nothing is loaded or sent until the player agrees. */
interface Analytics { setEnabled(enabled: boolean): void; log(name: string, parameters: Record<string, string | number>): void }
declare global { interface Window { doubleCubeAnalytics?: Analytics } }

/** The player's answer, "yes" or "no". The Unity game's page reads and writes it too. */
export const ANSWER_KEY = "doublecube.statistics";

// The levels' former names, so that numbers from before and after can be compared.
const LEVEL_NAMES = ["Pip", "Marlow", "Odette", "Bastian", "The Professor"];

/** The computer's, or null for two players on one device. */
type Level = number | "online" | null;

export const statistics = {
  /** Whether they go anywhere, so that asking makes sense. */
  get isAvailable(): boolean {
    return Boolean(window.doubleCubeAnalytics);
  },
  get isShared(): boolean {
    return localStorage.getItem(ANSWER_KEY) === "yes";
  },
  set isShared(isYes: boolean) {
    localStorage.setItem(ANSWER_KEY, isYes ? "yes" : "no");
    window.doubleCubeAnalytics?.setEnabled(isYes);
  },
  /** Once ever, and only after a finished match, when players know what they'd be helping. */
  get shouldAsk(): boolean {
    return this.isAvailable && localStorage.getItem(ANSWER_KEY) === null;
  },
  start(): void {
    if (this.isShared) window.doubleCubeAnalytics?.setEnabled(true);
  },
  matchStarted(level: Level): void {
    log("match_start", { mode: modeOf(level), difficulty: typeof level === "number" ? LEVEL_NAMES[level - 1] : "none" });
  },
  matchEnded(level: Level, winner: string, winType: string, moves: number): void {
    log("match_end", { mode: modeOf(level), winner: capitalized(winner), win_type: capitalized(winType), moves });
  },
};

const modeOf = (level: Level) => (level === null ? "local" : level === "online" ? "online" : "vs_ai");
const capitalized = (word: string) => word[0].toUpperCase() + word.slice(1);

function log(name: string, parameters: Record<string, string | number>): void {
  if (statistics.isShared) window.doubleCubeAnalytics?.log(name, parameters);
}
