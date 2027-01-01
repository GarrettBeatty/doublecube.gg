import { Capacitor } from "@capacitor/core";
import { finishedGames } from "./history";

/** "no" once the player has switched statistics off. Until January 2027 the game asked first, and "no" from then counts. */
export const ANSWER_KEY = "doublecube.statistics";
/** This device's first and latest day with statistics, and whether a match has been finished. Only what follows from it is sent. */
const DAYS_KEY = "doublecube.statistics.days";
/** What couldn't be sent without a connection. */
const WAITING_KEY = "doublecube.statistics.waiting";
const MOST_WAITING = 50;

// Traks, the owner's own copy. The key isn't a secret: every browser that plays gets it.
const ADDRESS = "https://analytics-collect.doublecube.gg/api/event";
const SITE_KEY = "pb_live_jxs9htj1qk2gak19qxyyz5pg";

// The levels' former names, so that numbers from before and after can be compared.
const LEVEL_NAMES = ["Pip", "Marlow", "Odette", "Bastian", "The Professor"];

/** The computer's, or null for two players on one device. */
type Level = number | "online" | null;
type Details = Record<string, string | number | boolean>;
interface Days { first: string; latest: string; hasFinished: boolean }

const platform = Capacitor.getPlatform();
/** Says which views belong together until the page closes. It isn't stored, so nobody is recognized later. */
const visit = crypto.randomUUID?.() ?? String(Math.random()).slice(2);
let hasStarted = false;

/**
 * Anonymous numbers about how the game is used. There is no ID of a player or device in them, and the page's address is
 * never sent, because an invite's holds its code.
 */
export const statistics = {
  /** Not on staging, while developing, or in someone's own copy of the website. */
  get isAvailable(): boolean {
    return import.meta.env.PROD && (Capacitor.isNativePlatform() || location.origin === "https://doublecube.gg");
  },
  get isShared(): boolean {
    return localStorage.getItem(ANSWER_KEY) !== "no";
  },
  set isShared(isYes: boolean) {
    localStorage.setItem(ANSWER_KEY, isYes ? "yes" : "no");
    if (isYes) statistics.start();
    else {
      hasStarted = false;
      for (const key of [DAYS_KEY, WAITING_KEY]) localStorage.removeItem(key);
    }
  },
  start(): void {
    if (hasStarted || !statistics.isAvailable || !statistics.isShared) return;
    hasStarted = true;
    sendWaiting();
    void send({ t: "pageview" });
    const today = new Date().toLocaleDateString("sv"); // Such as 2027-01-31
    const days = readDays() ?? { first: firstGameDay() ?? today, latest: "", hasFinished: finishedGames().length > 0 };
    if (days.latest === today) return;
    localStorage.setItem(DAYS_KEY, JSON.stringify({ ...days, latest: today }));
    log("day_played", { days_since_first: daysBetween(days.first, today) });
  },
  matchStarted(level: Level): void {
    log("match_start", { ...describe(level), first_match: isFirstMatch() });
  },
  matchEnded(level: Level, winner: string, winType: string, moves: number): void {
    log("match_end", { ...describe(level), winner: capitalized(winner), win_type: capitalized(winType), moves, first_match: isFirstMatch() });
    const days = hasStarted && readDays();
    if (days) localStorage.setItem(DAYS_KEY, JSON.stringify({ ...days, hasFinished: true }));
  },
  reviewOpened(): void {
    log("review_open", {});
  },
};

const describe = (level: Level) => ({
  mode: level === null ? "local" : level === "online" ? "online" : "vs_ai",
  difficulty: typeof level === "number" ? LEVEL_NAMES[level - 1] : "none",
});
const capitalized = (word: string) => word[0].toUpperCase() + word.slice(1);
const isFirstMatch = () => !readDays()?.hasFinished;

function readDays(): Days | null {
  try {
    return JSON.parse(localStorage.getItem(DAYS_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** For players from before these numbers, so that they don't count as new. */
function firstGameDay(): string | null {
  const times = finishedGames().map(({ finishedAt }) => finishedAt * 1000).filter((time) => time > 0);
  return times.length > 0 ? new Date(Math.min(...times)).toLocaleDateString("sv") : null;
}

/** In steps, because an exact number could single someone out. */
export function daysBetween(first: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000);
  if (!(days > 0)) return "0";
  if (days === 1) return "1";
  return days < 7 ? "2-6" : days < 14 ? "7-13" : days < 30 ? "14-29" : "30+";
}

function log(name: string, details: Details): void {
  if (hasStarted) void send({ t: "event", en: name, ep: JSON.stringify({ platform, ...details }) });
}

/** Statistics are never worth bothering a player about, so nothing here is reported. */
async function send(event: object): Promise<void> {
  await post(JSON.stringify({ s: SITE_KEY, p: platform === "web" ? "/board" : `/${platform}-app`, h: "doublecube.gg", sid: visit, sw: screen.width, ...event }));
}

async function post(body: string): Promise<void> {
  try {
    // As plain text, so that the browser doesn't have to ask the server first.
    await fetch(ADDRESS, { method: "POST", headers: { "Content-Type": "text/plain" }, body, keepalive: true, credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    if (hasStarted) localStorage.setItem(WAITING_KEY, JSON.stringify([...readWaiting(), body].slice(-MOST_WAITING)));
  }
}

function readWaiting(): string[] {
  try {
    return JSON.parse(localStorage.getItem(WAITING_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function sendWaiting(): void {
  if (!hasStarted) return;
  const waiting = readWaiting();
  localStorage.removeItem(WAITING_KEY);
  for (const body of waiting) void post(body);
}

globalThis.addEventListener?.("online", sendWaiting);
