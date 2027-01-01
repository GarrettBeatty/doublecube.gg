import { Match } from "../../server/src/match";
import { MATCH_LENGTHS, type MatchLength, type PlayerColor, type WinType } from "../../server/src/protocol";
import { EventType, type GameEvent } from "../../server/src/record";
import { BackgammonGame, opponentOf } from "../../server/src/rules";
import type { LocalRecord } from "./history";
import { isOff, type PlayedMove } from "./paths";
import type { Saved } from "./play";
import type { UnitySave } from "./unity-save";

/** The only event that the server doesn't have: one move of this turn was taken back. */
const UNDO = 2;
const VERSUS_COMPUTER = 0;
const WIN_TYPES: WinType[] = ["normal", "gammon", "backgammon"];
/** From when each level had a name. */
const OLD_NAMES = ["pip", "marlow", "odette", "bastian", "the professor"];

/** The level, from 1, that a former name stands for, or null. Addresses had them as "odette" or "professor". */
export function levelOfOldName(name: string | null): number | null {
  const wanted = (name ?? "").toLowerCase();
  const index = OLD_NAMES.findIndex((old) => old === wanted || old === `the ${wanted}`);
  return index < 0 ? null : index + 1;
}

/** Unity's own form of an unfinished match (SavedMatch.cs). */
interface UnityMatch {
  mode: number;
  difficulty: number;
  matchLength: number;
  whiteScore: number;
  blackScore: number;
  gameNumber: number;
  isCrawfordGame: boolean;
  crawfordPlayed: boolean;
  cubeEnabled: boolean;
  events: GameEvent[];
}

/** The unfinished match, in the form that this game saves it, or null when there is none that can be played on. */
export function unfinishedMatchIn(save: UnitySave): Saved | null {
  const old = parse<UnityMatch>(save.get("obg_saved_match"));
  if (!old || !isLength(old.matchLength) || !Array.isArray(old.events)) return null;
  const { matchLength: length, whiteScore, blackScore, gameNumber, isCrawfordGame, crawfordPlayed } = old;
  const match = Match.restore({ length, whiteScore, blackScore, gameNumber, isCrawfordGame, crawfordPlayed });
  if (match.isOver) return null;
  try {
    const level = old.mode === VERSUS_COMPUTER ? Math.min(OLD_NAMES.length, Math.max(1, old.difficulty + 1)) : null;
    return { match: match.save(), ...playAgain(withoutUndone(old.events), old.cubeEnabled), level, finishedAt: 0, moveCount: 0 };
  } catch (error) {
    console.warn("The unfinished match from the earlier version couldn't be read", error);
    return null;
  }
}

/** The finished games on this device, newest first. Ones that can't be replayed are left out. */
export function gamesIn(save: UnitySave): LocalRecord[] {
  const games: LocalRecord[] = [];
  for (const id of String(save.get("obg_game_ids") ?? "").split(",")) {
    const old = parse<LocalRecord>(save.get(`obg_game_${id}`));
    if (!old || old.version !== 1 || !isLength(old.matchLength) || !Array.isArray(old.events) || old.events.length === 0) continue;
    // Unity writes empty ones, where this game leaves them out.
    const { dice, endedBy, opponentDetail, ...record } = old;
    const level = record.whiteName === "You" ? levelOfOldName(record.blackName) : null;
    const detail = level ? `level ${level}` : opponentDetail;
    games.unshift({
      ...record,
      ...(level && { blackName: "Computer" }),
      ...(detail && { opponentDetail: detail }),
      ...(endedBy && { endedBy }),
      ...(dice?.hash && { dice }),
      events: withoutUndone(record.events),
    });
  }
  return games;
}

/** Goes through a game's events by the rules. Throws if they don't allow it. */
function playAgain(events: GameEvent[], cubeEnabled: boolean): Pick<Saved, "game" | "moves" | "lastTurn"> {
  const [opening, ...rest] = events;
  if (opening?.type !== EventType.roll) throw new Error("It doesn't begin with a roll");
  const dice = opening.player === 0 ? [opening.a, opening.b] : [opening.b, opening.a];
  const game = new BackgammonGame(() => dice.shift() ?? 1, false, cubeEnabled);
  let moves: PlayedMove[] = [];
  let lastTurn: Saved["lastTurn"] = null;
  let hasPassed = false;
  for (const { type, player: number, a, b } of rest) {
    const player: PlayerColor = number === 0 ? "white" : "black";
    switch (type) {
      case EventType.roll:
        dice.push(a, b);
        // Without a legal move the turn passes by itself here, while Unity wrote that down as an event.
        hasPassed = game.rollDice(player).autoEnded;
        if (hasPassed) lastTurn = { player, moves: [] };
        break;
      case EventType.move:
        moves.push({ from: a, to: b, hits: !isOff(b) && game.points[b] === (player === "white" ? -1 : 1) });
        game.makeMove(player, a, b);
        break;
      case EventType.endTurn:
        if (hasPassed) { hasPassed = false; break; }
        game.endTurn(player);
        lastTurn = { player, moves };
        moves = [];
        break;
      case EventType.double:
        game.offerDouble(player);
        break;
      case EventType.take:
      case EventType.drop:
        game.respondDouble(player, type === EventType.take);
        break;
      case EventType.resign:
        game.resign(player, WIN_TYPES[a - 1] ?? "normal");
        break;
    }
  }
  return { game: game.save(), moves, lastTurn };
}

/** Moves that were taken back don't count. */
function withoutUndone(events: GameEvent[]): GameEvent[] {
  const kept: GameEvent[] = [];
  for (const event of events) {
    if ((event.type as number) === UNDO) kept.pop();
    else kept.push(event);
  }
  return kept;
}

const isLength = (length: number): length is MatchLength => (MATCH_LENGTHS as readonly number[]).includes(length);

function parse<T>(text: string | number | undefined): T | null {
  try {
    return typeof text === "string" ? (JSON.parse(text) as T | null) : null;
  } catch {
    return null;
  }
}
