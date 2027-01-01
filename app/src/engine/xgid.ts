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

/** Parses an XGID string (or URL containing an XGID or /a/<id>) into a validated position and match state, or null if invalid. */
export function decodeXgid(input: string): DecodedXgid | null {
  const shortMatch = /\/a\/([A-Za-z0-9_-]{18})(?:[/?#]|$)/.exec(input.trim());
  if (shortMatch) return decodeCompact(shortMatch[1]);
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

// ------------------------------------------------------------------
// Compact 18-character URL-safe base64 encoding for /a/<id> links
// Layout: 10 bytes (80 bits) board unary-encoded + 3 bytes (24 bits) metadata = 13 bytes -> 18 base64url chars.
// ------------------------------------------------------------------

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64_ALPHABET[b2 & 63];
  }
  return out;
}

function fromBase64Url(text: string): Uint8Array | null {
  if (text.length !== 18) return null;
  const vals = new Uint8Array(18);
  for (let i = 0; i < 18; i++) {
    const v = B64_ALPHABET.indexOf(text[i]);
    if (v < 0) return null;
    vals[i] = v;
  }
  const bytes = new Uint8Array(13);
  let bi = 0;
  for (let i = 0; i < 18; i += 4) {
    const a = vals[i];
    const b = vals[i + 1];
    const c = i + 2 < 18 ? vals[i + 2] : 0;
    const d = i + 3 < 18 ? vals[i + 3] : 0;
    bytes[bi++] = (a << 2) | (b >> 4);
    if (bi < 13) bytes[bi++] = ((b & 15) << 4) | (c >> 2);
    if (bi < 13) bytes[bi++] = ((c & 3) << 6) | d;
  }
  return bytes;
}

/** Packs a position and match score into an 18-character URL-safe ID for `/a/<id>` links. */
export function encodeCompact(position: Omit<Position, "remainingDice"> & { dice?: number[] }, match: SavedMatch): string {
  const bytes = new Uint8Array(13);
  let bit = 0;
  const push = (val: number) => {
    if (val) bytes[bit >> 3] |= 1 << (bit & 7);
    bit++;
  };
  for (const isWhite of [true, false]) {
    for (let i = 0; i < 24; i++) {
      const count = isWhite ? Math.max(0, position.points[i]) : Math.max(0, -position.points[i]);
      for (let c = 0; c < count; c++) push(1);
      push(0);
    }
    const bar = isWhite ? position.whiteBar : position.blackBar;
    for (let c = 0; c < bar; c++) push(1);
    push(0);
  }

  const cubeIdx = Math.max(0, VALID_CUBES.indexOf(position.doublingCube as (typeof VALID_CUBES)[number]));
  const ownerBits = position.cubeOwner === "white" ? 1 : position.cubeOwner === "black" ? 2 : 0;
  const d1 = position.dice && position.dice.length === 2 ? position.dice[0] : 0;
  const d2 = position.dice && position.dice.length === 2 ? position.dice[1] : 0;
  const lenIdx = Math.max(0, (MATCH_LENGTHS as readonly number[]).indexOf(match.length));
  const wScore = Math.max(0, Math.min(6, match.whiteScore));
  const bScore = Math.max(0, Math.min(6, match.blackScore));
  const meta =
    (position.turn === "black" ? 1 : 0) |
    (cubeIdx << 1) |
    (ownerBits << 4) |
    (d1 << 6) |
    (d2 << 9) |
    (lenIdx << 12) |
    (wScore << 14) |
    (bScore << 17) |
    ((match.isCrawfordGame ? 1 : 0) << 20);

  bytes[10] = meta & 0xff;
  bytes[11] = (meta >> 8) & 0xff;
  bytes[12] = (meta >> 16) & 0xff;
  return toBase64Url(bytes);
}

/** Decodes an 18-character `/a/<id>` token back into a validated position and match state, or null if invalid. */
export function decodeCompact(id: string): DecodedXgid | null {
  const bytes = fromBase64Url(id.trim());
  if (!bytes) return null;

  let bit = 0;
  const readBit = (): number | null => {
    if (bit >= 80) return null;
    const val = (bytes[bit >> 3] >> (bit & 7)) & 1;
    bit++;
    return val;
  };

  const points = new Array<number>(24).fill(0);
  let whiteBar = 0;
  let blackBar = 0;
  let whiteTotal = 0;
  let blackTotal = 0;

  for (const isWhite of [true, false]) {
    for (let slot = 0; slot < 25; slot++) {
      let count = 0;
      for (;;) {
        const b = readBit();
        if (b === null) return null;
        if (b === 0) break;
        count++;
        if (count > 15) return null;
      }
      if (slot < 24) {
        if (count > 0) {
          if (isWhite) {
            points[slot] = count;
            whiteTotal += count;
          } else {
            if (points[slot] > 0) return null;
            points[slot] = -count;
            blackTotal += count;
          }
        }
      } else if (isWhite) {
        whiteBar = count;
        whiteTotal += count;
      } else {
        blackBar = count;
        blackTotal += count;
      }
    }
  }

  if (whiteTotal > 15 || blackTotal > 15) return null;
  const whiteOff = 15 - whiteTotal;
  const blackOff = 15 - blackTotal;
  if (whiteOff === 15 || blackOff === 15) return null;

  const meta = bytes[10] | (bytes[11] << 8) | (bytes[12] << 16);
  const turn: PlayerColor = (meta & 1) === 1 ? "black" : "white";
  const cubeIdx = (meta >> 1) & 7;
  if (cubeIdx >= VALID_CUBES.length) return null;
  const doublingCube = VALID_CUBES[cubeIdx];
  const ownerBits = (meta >> 4) & 3;
  if (ownerBits > 2) return null;
  const cubeOwner: CubeOwner = ownerBits === 1 ? "white" : ownerBits === 2 ? "black" : "none";
  const d1 = (meta >> 6) & 7;
  const d2 = (meta >> 9) & 7;
  if ((d1 === 0) !== (d2 === 0) || d1 > 6 || d2 > 6) return null;
  const dice = d1 > 0 ? [d1, d2] : [];
  const lenIdx = (meta >> 12) & 3;
  const length = MATCH_LENGTHS[lenIdx];
  const whiteScore = Math.min(length - 1, (meta >> 14) & 7);
  const blackScore = Math.min(length - 1, (meta >> 17) & 7);
  const isCrawfordGame = length > 1 && ((meta >> 20) & 1) === 1 && (length - whiteScore === 1 || length - blackScore === 1);

  return {
    points,
    whiteBar,
    blackBar,
    whiteOff,
    blackOff,
    turn,
    dice,
    doublingCube,
    cubeOwner: doublingCube === 1 ? "none" : cubeOwner,
    match: { length, whiteScore, blackScore, gameNumber: 1, isCrawfordGame, crawfordPlayed: false },
  };
}
