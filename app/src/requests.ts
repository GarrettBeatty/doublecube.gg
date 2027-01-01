import { LEVEL_COUNT, MATCH_LENGTHS, parseColorChoice, type ColorChoice, type MatchLength } from "../../server/src/protocol";
import { levelOfOldName } from "./unity-games";

/** What an address such as "?mode=computer&level=3&length=5" asks for. */
export const lengthIn = (request: URLSearchParams): MatchLength => MATCH_LENGTHS.find((length) => String(length) === request.get("length")) ?? 3;
export const colorIn = (request: URLSearchParams): ColorChoice => parseColorChoice(request.get("color") ?? undefined) ?? "random";
export const levelIn = (request: URLSearchParams): number =>
  Math.min(LEVEL_COUNT, Math.max(1, Math.round(Number(request.get("level"))) || levelOfOldName(request.get("opponent")) || 2));
