import { sha256 } from "./sha256.js";
import { EventType, type GameEvent } from "./record.js";

/**
 * Dice that can be checked afterwards (docs/DESIGN.md, 2.7). Before a game, the server makes up a secret and shows the
 * players its hash. Then each player's device adds a random number. Every roll follows from these three, so nobody can
 * choose one: the server is bound by the hash, and the players don't know the secret. It is revealed after the game.
 *
 * The game does the same calculation (app/src/online/check-dice.ts), and stored games depend on it, so it must never change.
 */
export interface DiceProof {
  /** SHA-256 of the secret's text. The players got it before the game. */
  hash: string;
  secret: string;
  /** What the players' devices added. Empty when nothing arrived in time. */
  whiteSeed: string;
  blackSeed: string;
}

/** What a player's device adds to the game whose secret has this hash. */
export interface DiceSeed {
  hash: string;
  seed: string;
}

/** The dice of a game being played. The secret must not reach anyone before the game is over. */
export interface SavedDice extends Omit<DiceProof, "hash"> {
  /** How many single dice have been thrown. */
  used: number;
}

/** The dice of a game that hasn't begun. */
export interface PreparedDice {
  secret: string;
  /** By seat. */
  seeds: [string, string];
}

const SEED = /^[0-9a-f]{32}$/;
const HASH = /^[0-9a-f]{64}$/;

export function parseDiceSeed(hash: unknown, seed: unknown): DiceSeed | null {
  return typeof hash === "string" && typeof seed === "string" && HASH.test(hash) && SEED.test(seed) ? { hash, seed } : null;
}

export function prepareDice(): PreparedDice {
  return { secret: toHex(crypto.getRandomValues(new Uint8Array(32))), seeds: ["", ""] };
}

export function hashOf(secret: string): string {
  return toHex(sha256(secret));
}

/** All dice of a game, in the order they are thrown. */
export function* diceOf({ secret, whiteSeed, blackSeed }: Omit<DiceProof, "hash">): Generator<number, never> {
  for (let block = 0; ; block++) {
    for (const byte of sha256(`${secret}:${whiteSeed}:${blackSeed}:${block}`)) {
      // From 252 on, some numbers would come up more often.
      if (byte < 252) yield (byte % 6) + 1;
    }
  }
}

/** Throws the next die each time, and counts it in what is saved. */
export function rollerOf(saved: SavedDice): () => number {
  const dice = diceOf(saved);
  for (let i = 0; i < saved.used; i++) dice.next();
  return () => {
    saved.used++;
    return dice.next().value;
  };
}

/** Whether the rolls of a finished game are the ones that the proof leads to. */
export function isProven(events: readonly GameEvent[], proof: DiceProof): boolean {
  if (hashOf(proof.secret) !== proof.hash) return false;
  const dice = diceOf(proof);
  const rolls = events.filter(({ type }) => type === EventType.roll);
  return rolls.every(({ player, a, b }, index) => {
    let [first, second] = [dice.next().value, dice.next().value];
    // The opening roll has one die of each player, White's first, and is repeated while they are equal.
    while (index === 0 && first === second) [first, second] = [dice.next().value, dice.next().value];
    if (index === 0 && player !== (first > second ? 0 : 1)) return false;
    return a === Math.max(first, second) && b === Math.min(first, second);
  });
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
