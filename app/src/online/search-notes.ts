import { MATCH_LENGTHS, type MatchLength } from "../../../server/src/protocol";

// Both are for this tab alone, so that other tabs don't search too.
const SEARCH_KEY = "doublecube.board.search";
const FOUND_KEY = "doublecube.board.found";
const LENGTHS_KEY = "doublecube.board.lengths";
const DEFAULT_LENGTHS: MatchLength[] = [3, 5];
/** Someone who was away from the game's pages for longer has stopped looking. */
const FORGOTTEN_MS = 2 * 60_000;

export interface SearchNotes {
  lengths: MatchLength[];
  /** When the player began to wait. */
  since: number;
  /** When a page last searched. */
  seenAt: number;
  /** Something to say about it. */
  news?: string;
}

/** The search that opened a match, in case the opponent doesn't come. */
export interface FoundNotes { code: string; lengths: MatchLength[]; waitedMs: number }

function read<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** The search goes on from page to page, so that the player can do other things in the meantime. */
export const searchNotes = {
  load(now = Date.now()): SearchNotes | null {
    const notes = read<SearchNotes>(SEARCH_KEY);
    return notes && now - notes.seenAt < FORGOTTEN_MS ? notes : null;
  },
  save: (notes: SearchNotes) => sessionStorage.setItem(SEARCH_KEY, JSON.stringify(notes)),
  clear: () => sessionStorage.removeItem(SEARCH_KEY),

  /** Turns the search into the one that found this match. */
  found(code: string, now = Date.now()): void {
    const notes = read<SearchNotes>(SEARCH_KEY);
    if (notes) sessionStorage.setItem(FOUND_KEY, JSON.stringify({ code, lengths: notes.lengths, waitedMs: now - notes.since } satisfies FoundNotes));
    this.clear();
  },

  /** The opponent wasn't there, so the search goes on with the time the player had waited. False if it wasn't begun in this tab. */
  goOn(code: string, news: string, now = Date.now()): boolean {
    const found = read<FoundNotes>(FOUND_KEY);
    sessionStorage.removeItem(FOUND_KEY);
    if (found?.code !== code) return false;
    this.save({ lengths: found.lengths, since: now - found.waitedMs, seenAt: now, news });
    return true;
  },
};

/** The lengths that the player would play a stranger to. Anything strange leads to the usual ones. */
export const wantedLengths = {
  load(): MatchLength[] {
    const saved = (localStorage.getItem(LENGTHS_KEY) ?? "").split(",");
    const lengths = MATCH_LENGTHS.filter((length) => saved.includes(String(length)));
    return lengths.length > 0 ? lengths : DEFAULT_LENGTHS;
  },
  save: (lengths: MatchLength[]) => localStorage.setItem(LENGTHS_KEY, lengths.join()),
};
