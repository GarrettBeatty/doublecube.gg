import type { SavedMatch } from "../../../server/src/match";
import { MATCH_LENGTHS, type CubeOwner, type MatchLength, type PlayerColor } from "../../../server/src/protocol";
import { BackgammonGame, createInitialPoints, type SavedGame } from "../../../server/src/rules";
import type { Position } from "../../../server/src/engine/cells";

export interface DecodedXgid {
  points: number[];
  whiteBar: number;
  blackBar: number;
  whiteOff: number;
  blackOff: number;
  turn: PlayerColor;
  dice: number[];
  doublingCube: number;
  cubeOwner: CubeOwner;
  match: SavedMatch;
}

const VALID_CUBES = [1, 2, 4, 8, 16, 32, 64] as const;

function countChar(count: number, isWhite: boolean): string {
  if (count <= 0) return "-";
  return String.fromCharCode((isWhite ? 64 : 96) + Math.min(15, count));
}

function parseCount(ch: string): { color: PlayerColor | null; count: number } | null {
  if (ch === "-") return { color: null, count: 0 };
  const code = ch.charCodeAt(0);
  if (code >= 65 && code <= 79) return { color: "white", count: code - 64 }; // A..O
  if (code >= 97 && code <= 111) return { color: "black", count: code - 96 }; // a..o
  return null;
}

/**
 * Encodes a DoubleCube position and match score into standard XGID format:
 * `XGID=<26-char board>:<cubeLog2>:<cubeOwner>:<turn>:<dice>:<whiteScore>:<blackScore>:<crawford>:<matchLength>:10`
 *
 * Board chars: [0] = Black bar, [1..24] = points 1..24 from White's perspective (DoubleCube points[24 - p]), [25] = White bar.
 */
export function encodeXgid(position: Omit<Position, "remainingDice"> & { dice?: number[] }, match: SavedMatch): string {
  let board = countChar(position.blackBar, false);
  for (let p = 1; p <= 24; p++) {
    const val = position.points[24 - p] ?? 0;
    board += val === 0 ? "-" : countChar(Math.abs(val), val > 0);
  }
  board += countChar(position.whiteBar, true);

  const cubeIdx = Math.max(0, VALID_CUBES.indexOf(position.doublingCube as (typeof VALID_CUBES)[number]));
  const cubeOwner = position.cubeOwner === "white" ? 1 : position.cubeOwner === "black" ? -1 : 0;
  const turn = position.turn === "white" ? 1 : -1;
  const dice = position.dice && position.dice.length === 2 ? `${position.dice[0]}${position.dice[1]}` : "00";
  const crawford = match.isCrawfordGame ? 1 : 0;

  return `XGID=${board}:${cubeIdx}:${cubeOwner}:${turn}:${dice}:${match.whiteScore}:${match.blackScore}:${crawford}:${match.length}:10`;
}

/** Extracts an XGID string from raw text or a DoubleCube share link (`#xgid=...` or `?xgid=...`). */
export function extractXgid(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const hashMatch = /[#?&]xgid=([^&#\s]+)/i.exec(trimmed);
  if (hashMatch) return decodeURIComponent(hashMatch[1]);
  const prefixMatch = /XGID=([^\s]+)/i.exec(trimmed);
  if (prefixMatch) return prefixMatch[1];
  // Bare 10-field colon-separated string
  if (trimmed.split(":").length >= 9 && trimmed.split(":")[0].length === 26) return trimmed;
  return null;
}

/** Parses an XGID string (or URL containing one) into a validated position and match state, or null if invalid. */
export function decodeXgid(input: string): DecodedXgid | null {
  const raw = extractXgid(input);
  if (!raw) return null;
  const parts = raw.split(":");
  if (parts.length < 9) return null;

  const [board, cubeStr, ownerStr, turnStr, diceStr, whiteScoreStr, blackScoreStr, crawfordStr, lengthStr] = parts;
  if (board.length !== 26) return null;

  const blackBarCell = parseCount(board[0]);
  const whiteBarCell = parseCount(board[25]);
  if (!blackBarCell || (blackBarCell.color && blackBarCell.color !== "black")) return null;
  if (!whiteBarCell || (whiteBarCell.color && whiteBarCell.color !== "white")) return null;

  const points = new Array<number>(24).fill(0);
  let whiteOnBoard = whiteBarCell.count;
  let blackOnBoard = blackBarCell.count;

  for (let p = 1; p <= 24; p++) {
    const cell = parseCount(board[p]);
    if (!cell) return null;
    if (cell.color === "white") {
      points[24 - p] = cell.count;
      whiteOnBoard += cell.count;
    } else if (cell.color === "black") {
      points[24 - p] = -cell.count;
      blackOnBoard += cell.count;
    }
  }

  if (whiteOnBoard > 15 || blackOnBoard > 15) return null;
  const whiteOff = 15 - whiteOnBoard;
  const blackOff = 15 - blackOnBoard;
  // A finished position (all 15 borne off) isn't playable for analysis.
  if (whiteOff === 15 || blackOff === 15) return null;

  const cubeIdx = Number(cubeStr);
  if (!Number.isInteger(cubeIdx) || cubeIdx < 0 || cubeIdx >= VALID_CUBES.length) return null;
  const doublingCube = VALID_CUBES[cubeIdx];

  const ownerNum = Number(ownerStr);
  const cubeOwner: CubeOwner = ownerNum === 1 ? "white" : ownerNum === -1 ? "black" : "none";
  if (ownerNum !== -1 && ownerNum !== 0 && ownerNum !== 1) return null;

  const turnNum = Number(turnStr);
  if (turnNum !== 1 && turnNum !== -1) return null;
  const turn: PlayerColor = turnNum === 1 ? "white" : "black";

  let dice: number[] = [];
  if (diceStr && diceStr !== "00" && diceStr !== "D" && diceStr !== "B" && diceStr !== "R") {
    if (!/^[1-6]{2}$/.test(diceStr)) return null;
    dice = [Number(diceStr[0]), Number(diceStr[1])];
  }

  const rawLength = Number(lengthStr);
  const length: MatchLength = (MATCH_LENGTHS as readonly number[]).includes(rawLength)
    ? (rawLength as MatchLength)
    : rawLength === 0
      ? 1
      : 5;
  const whiteScore = Math.max(0, Math.min(length - 1, Number(whiteScoreStr) || 0));
  const blackScore = Math.max(0, Math.min(length - 1, Number(blackScoreStr) || 0));
  const isCrawfordGame = length > 1 && crawfordStr === "1" && (length - whiteScore === 1 || length - blackScore === 1);

  return {
    points,
    whiteBar: whiteBarCell.count,
    blackBar: blackBarCell.count,
    whiteOff,
    blackOff,
    turn,
    dice,
    doublingCube,
    cubeOwner: doublingCube === 1 ? "none" : cubeOwner,
    match: {
      length,
      whiteScore,
      blackScore,
      gameNumber: 1,
      isCrawfordGame,
      crawfordPlayed: false,
    },
  };
}

/** Builds a playable BackgammonGame from a decoded XGID (or edited board position). */
export function gameFromPosition(pos: Omit<DecodedXgid, "match">, match: SavedMatch): BackgammonGame {
  const hasDice = pos.dice.length === 2;
  const remainingDice = !hasDice ? [] : pos.dice[0] === pos.dice[1] ? [pos.dice[0], pos.dice[0], pos.dice[0], pos.dice[0]] : [...pos.dice];
  const cubeEnabled = match.length > 1 && !match.isCrawfordGame;
  const state: SavedGame["state"] = {
    points: [...pos.points],
    whiteBar: pos.whiteBar,
    blackBar: pos.blackBar,
    whiteOff: pos.whiteOff,
    blackOff: pos.blackOff,
    turn: pos.turn,
    dice: [...pos.dice],
    remainingDice,
    turnPhase: hasDice ? "move" : "roll",
    doublingCube: cubeEnabled ? pos.doublingCube : 1,
    cubeOwner: cubeEnabled && pos.doublingCube > 1 ? pos.cubeOwner : "none",
    pendingDouble: false,
    cubeEnabled,
  };
  const turnStart = hasDice
    ? { points: [...pos.points], whiteBar: pos.whiteBar, blackBar: pos.blackBar, whiteOff: pos.whiteOff, blackOff: pos.blackOff, remainingDice: [...remainingDice] }
    : null;
  return BackgammonGame.restore({ state, turnStart, result: null });
}

/** Standard opening position, ready to roll or pick dice. */
export function initialDecoded(length: MatchLength = 5): DecodedXgid {
  return {
    points: createInitialPoints(),
    whiteBar: 0,
    blackBar: 0,
    whiteOff: 0,
    blackOff: 0,
    turn: "white",
    dice: [],
    doublingCube: 1,
    cubeOwner: "none",
    match: { length, whiteScore: 0, blackScore: 0, gameNumber: 1, isCrawfordGame: false, crawfordPlayed: false },
  };
}
