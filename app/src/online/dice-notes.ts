/**
 * The hashes of dice that this device was shown before their games began, and the random number it added to each. Only
 * with them can the check after the game tell that the server didn't choose its secret later.
 */
export const DICE_KEY = "doublecube.board.dice";
const KEPT = 60;

type Store = Pick<Storage, "getItem" | "setItem">;

const read = (store: Store) => (store.getItem(DICE_KEY) ?? "").split(",").filter(Boolean);

/** This device's number for the dice with that hash. It is made up and noted the first time. */
export function seedFor(hash: string, store: Store = localStorage): string {
  const known = findSeed(hash, store);
  if (known) return known;
  const seed = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  store.setItem(DICE_KEY, [...read(store), `${hash}:${seed}`].slice(-KEPT).join());
  return seed;
}

/** Null when this device never saw the hash, or too long ago. */
export function findSeed(hash: string, store: Store = localStorage): string | null {
  return read(store).find((note) => note.startsWith(`${hash}:`))?.slice(hash.length + 1) ?? null;
}
