import type { Chances } from "../../../server/src/engine/chances";
import type { CubeAdvice } from "../../../server/src/engine/cube";
import type { SavedMatch } from "../../../server/src/match";
import type { Move } from "../../../server/src/protocol";
import type { BackgammonGame } from "../../../server/src/rules";
import { describePlay, resolveNotation } from "../engine/notation";
import { think } from "../engine/think";
import { encodeXgid } from "../engine/xgid";
import { withHits } from "../paths";

export interface PlaySuggestion {
  moves: Move[];
  notation: string;
  diffText: string;
  chances?: Chances;
}

export interface CubeEvaluation {
  action: string;
  badgeClass: "badge-best" | "badge-muted";
  rows: { label: string; text: string; isBest: boolean }[];
  chances?: Chances;
  note: string;
}

export interface EngineSnapshot {
  provider: "doublecube" | "gnubg";
  hasGnubg: boolean;
  loading: boolean;
  error: string;
  plays: PlaySuggestion[];
  cube: CubeEvaluation | null;
  chances: Chances | null;
}

interface GnubgPlay {
  rank: number;
  ply: number;
  notation: string;
  equity: number;
  diff: number;
  chances?: Chances;
}

type GnubgResult =
  | { engine: "gnubg"; plies: number; kind: "play"; plays: GnubgPlay[] }
  | { engine: "gnubg"; plies: number; kind: "cube"; action: string; rows: { label: string; equity: number; diff: number }[]; chances?: Chances };

const GNUBG_DEBOUNCE_MS = 350;

/**
 * Unified engine controller for the Analysis Board.
 * Runs either DoubleCube's on-device Web Worker or the optional GNU Backgammon container,
 * handling request cancellation, debouncing, and XGID result caching.
 */
export class AnalysisEngine {
  public hasGnubg = false;
  public provider: "doublecube" | "gnubg" = "doublecube";
  public loading = false;
  public error = "";
  public plays: PlaySuggestion[] = [];
  public cube: CubeEvaluation | null = null;
  public chances: Chances | null = null;

  private evalId = 0;
  private gnubgTimer = 0;
  private readonly gnubgCache = new Map<string, GnubgResult>();

  constructor(private readonly onChange: () => void) {
    void fetch("/api/presence")
      .then((r) => (r.ok ? r.json() : null))
      .then((info: { hasGnubg?: boolean } | null) => {
        if (info?.hasGnubg) {
          this.hasGnubg = true;
          this.onChange();
        }
      })
      .catch(() => {});
  }

  public setProvider(next: "doublecube" | "gnubg", target: { game: BackgammonGame; match: SavedMatch } | null): void {
    if (this.provider === next) return;
    this.provider = next;
    this.evaluate(target);
  }

  public clear(): void {
    this.evalId++;
    clearTimeout(this.gnubgTimer);
    this.loading = false;
    this.error = "";
    this.plays = [];
    this.cube = null;
    this.chances = null;
  }

  public evaluate(target: { game: BackgammonGame; match: SavedMatch } | null): void {
    const id = ++this.evalId;
    clearTimeout(this.gnubgTimer);
    this.error = "";

    if (!target) {
      this.loading = false;
      this.plays = [];
      this.cube = null;
      this.chances = null;
      this.onChange();
      return;
    }

    if (this.provider === "gnubg" && this.hasGnubg) {
      const xgid = encodeXgid(target.game.save().state, target.match);
      const cached = this.gnubgCache.get(xgid);
      if (cached) {
        this.applyGnubg(cached, target.game);
        this.loading = false;
        this.onChange();
      } else {
        this.plays = [];
        this.cube = null;
        this.chances = null;
        this.loading = true;
        this.onChange();
        this.gnubgTimer = window.setTimeout(() => void this.runGnubg(id, xgid, target.game), GNUBG_DEBOUNCE_MS);
      }
      return;
    }

    this.loading = true;
    this.plays = [];
    this.cube = null;
    this.onChange();
    void this.runDoubleCube(id, target.game, target.match);
  }

  private async runDoubleCube(id: number, game: BackgammonGame, match: SavedMatch): Promise<void> {
    try {
      if (game.turnPhase === "roll") {
        const { chances, advice } = await think("position", game, match);
        if (id !== this.evalId) return;
        this.chances = chances;
        this.plays = [];
        this.cube = formatDoubleCubeAdvice(game, chances, advice);
      } else {
        const ranked = await think("rankPlays", game, match);
        if (id !== this.evalId) return;
        const bestScore = ranked[0]?.score ?? 0;
        this.cube = null;
        this.plays = ranked.map((entry, i) => ({
          moves: entry.moves,
          notation: describePlay(withHits(game, entry.moves), game.turn) || "No move",
          diffText: i === 0 ? "Best" : `\u2212${Math.abs(entry.score - bestScore).toFixed(3)}`,
          chances: entry.chances,
        }));
        this.chances = ranked[0]?.chances ?? null;
      }
      this.loading = false;
      this.onChange();
    } catch (err) {
      console.error(err);
      if (id !== this.evalId) return;
      this.loading = false;
      this.error = "Engine analysis failed. Try again.";
      this.onChange();
    }
  }

  private async runGnubg(id: number, xgid: string, game: BackgammonGame): Promise<void> {
    try {
      const response = await fetch("/api/analyze/gnubg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xgid, plies: 2 }),
      });
      const raw = await response.text();
      let data: (GnubgResult & { message?: string; error?: string }) | null = null;
      try {
        data = JSON.parse(raw) as GnubgResult & { message?: string; error?: string };
      } catch {
        // Non-JSON upstream error
      }
      if (id !== this.evalId) return;
      if (!response.ok || !data) throw new Error(data?.message ?? data?.error ?? "GNU Backgammon didn't answer. Please try again.");
      this.gnubgCache.set(xgid, data);
      if (this.gnubgCache.size > 100) this.gnubgCache.delete(this.gnubgCache.keys().next().value!);
      this.applyGnubg(data, game);
    } catch (err) {
      if (id !== this.evalId) return;
      this.error = err instanceof Error ? err.message : "GNU Backgammon didn't answer.";
    } finally {
      if (id === this.evalId) {
        this.loading = false;
        this.onChange();
      }
    }
  }

  private applyGnubg(result: GnubgResult, game: BackgammonGame): void {
    if (result.kind === "play") {
      this.cube = null;
      this.plays = result.plays.map((p) => ({
        moves: resolveNotation(p.notation, game) ?? [],
        notation: p.notation,
        diffText: p.rank === 1 ? `${p.equity >= 0 ? "+" : ""}${p.equity.toFixed(3)}` : p.diff.toFixed(3),
        chances: p.chances,
      }));
      this.chances = result.plays[0]?.chances ?? null;
    } else {
      this.plays = [];
      this.chances = result.chances ?? null;
      const turnName = game.turn === "white" ? "White" : "Black";
      this.cube = {
        action: result.action,
        badgeClass: /no double/i.test(result.action) ? "badge-muted" : "badge-best",
        rows: result.rows.map((r, i) => ({
          label: r.label,
          text: `${r.equity >= 0 ? "+" : ""}${r.equity.toFixed(3)}${i === 0 ? "" : ` (${r.diff >= 0 ? "+" : ""}${r.diff.toFixed(3)})`}`,
          isBest: i === 0,
        })),
        chances: result.chances,
        note: result.chances ? `${turnName} has a ${Math.round(result.chances.win * 100)}% chance to win (2-ply GNU Backgammon).` : "2-ply GNU Backgammon cube evaluation.",
      };
    }
  }
}

function formatDoubleCubeAdvice(game: BackgammonGame, chances: Chances, advice: CubeAdvice): CubeEvaluation {
  const turnName = game.turn === "white" ? "White" : "Black";
  const oppName = game.turn === "white" ? "Black" : "White";
  const mayDouble = game.cubeEnabled && (game.cubeOwner === "none" || game.cubeOwner === game.turn);
  const action = !mayDouble
    ? "Cube unavailable"
    : advice.isTooGood
      ? "Too good to double"
      : !advice.shouldDouble
        ? "No double"
        : advice.shouldTake
          ? "Double \u00b7 Take"
          : "Double \u00b7 Drop";
  const bestVal = mayDouble ? Math.max(advice.noDouble, Math.min(advice.doubleTake, advice.doubleDrop)) : advice.noDouble;
  const row = (label: string, val: number, isBest: boolean) => {
    const diff = val - bestVal;
    const diffText = isBest ? "" : ` (${diff >= 0 ? "+" : ""}${(diff * 100).toFixed(1)}%)`;
    return { label, text: `${(val * 100).toFixed(1)}%${diffText}`, isBest };
  };
  const rows = [
    row("No double", advice.noDouble, !mayDouble || !advice.shouldDouble),
    ...(mayDouble
      ? [
          row("Double / Take", advice.doubleTake, advice.shouldDouble && advice.shouldTake),
          row("Double / Drop", advice.doubleDrop, advice.shouldDouble && !advice.shouldTake),
        ]
      : []),
  ];
  const pct = (c: number) => `${Math.max(1, Math.min(99, Math.round(c * 100)))}%`;
  const note = !mayDouble
    ? `${turnName} has a ${pct(chances.win)} chance to win this game.`
    : advice.isTooGood
      ? `${turnName} is too good to double (${pct(chances.winGammon)} gammon chance) \u2014 play on.`
      : advice.shouldDouble
        ? `${turnName} should double; ${oppName} should ${advice.shouldTake ? "take" : "drop"}.`
        : `Not a double yet (${pct(chances.win)} to win).`;
  return { action, badgeClass: !mayDouble || !advice.shouldDouble ? "badge-muted" : "badge-best", rows, chances, note };
}
