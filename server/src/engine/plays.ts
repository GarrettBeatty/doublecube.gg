import { BAR, furthest, LENGTH, OFF, SIDE } from "./cells.js";

const SLOTS = 4096;

/** Fixed random numbers. Their sums identify positions, and stay small enough to be exact. */
const KEYS = (() => {
  let seed = 0x9e3779b9;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  return Float64Array.from({ length: LENGTH }, () => (next() % 2 ** 14) * 2 ** 32 + next());
})();

/** Finds every different position the first player can legally reach with a roll. It reuses its memory between rolls. */
export class Plays {
  /** The resulting positions, one after another. Result i starts at i * LENGTH. */
  results = new Int8Array(256 * LENGTH);
  /** How many results there are. A roll that can't be played gives one: the unchanged position. */
  count = 0;

  private steps = new Int32Array(256);
  private readonly work = Array.from({ length: 5 }, () => new Int8Array(LENGTH));
  private readonly seenKeys = new Float64Array(SLOTS);
  private readonly seenStamps = new Int32Array(SLOTS);
  private stamp = 0;
  private dice: number[] = [];
  private areDiceDifferent = false;
  private mostDiceUsed = 0;
  /** When one die can be played but not both, and the larger one can, then it has to be that one. */
  private isSmallDieAloneBarred = false;

  find(cells: Int8Array, start: number, dice: number[]): void {
    this.work[0].set(cells.subarray(start, start + LENGTH));
    this.dice = [...dice].sort((a, b) => b - a);
    this.areDiceDifferent = dice.length === 2 && dice[0] !== dice[1];
    this.mostDiceUsed = 0;
    this.isSmallDieAloneBarred = false;
    this.clear();
    this.explore(0, BAR, 0, 0);
    if (!this.areDiceDifferent) return;

    this.isSmallDieAloneBarred = this.mostDiceUsed === 1;
    this.dice.reverse();
    this.explore(0, BAR, 0, 0);
  }

  /** The checker moves that lead to a result: the distance each starts from and the die it uses. */
  stepsOf(result: number): { from: number; die: number }[] {
    const steps = [];
    for (let packed = this.steps[result]; packed !== 0; packed >>>= 8) steps.push({ from: (packed & 0xff) >> 3, die: packed & 7 });
    return steps;
  }

  private clear(): void {
    this.count = 0;
    this.stamp++;
  }

  private explore(depth: number, highestStart: number, key: number, steps: number): void {
    const cells = this.work[depth];
    // Bearing off the last checker wins at once, whatever dice are left.
    if (depth === this.dice.length || cells[OFF] === 15) return this.add(cells, this.dice.length, key, steps);

    const die = this.dice[depth];
    const back = furthest(cells, 0);
    let hasMoved = false;
    // The order of equal dice makes no difference, so they are always played from the back.
    let from = back === BAR || this.areDiceDifferent ? back : Math.min(back, highestStart);
    const last = back === BAR ? BAR : 1;
    for (; from >= last; from--) {
      if (cells[from] === 0) continue;
      let to = from - die;
      if (to > 0) {
        if (cells[LENGTH - 1 - to] > 1) continue;
      } else {
        if (back > 6 || (to < 0 && from !== back)) continue;
        to = OFF;
      }

      hasMoved = true;
      const next = this.work[depth + 1];
      next.set(cells);
      let nextKey = key - KEYS[from] + KEYS[to];
      next[from]--;
      next[to]++;
      const theirs = LENGTH - 1 - to;
      if (to > 0 && next[theirs] === 1) {
        next[theirs] = 0;
        next[SIDE + BAR]++;
        nextKey += KEYS[SIDE + BAR] - KEYS[theirs];
      }
      this.explore(depth + 1, from, nextKey, steps | (((from << 3) | die) << (8 * depth)));
    }
    if (!hasMoved) this.add(cells, depth, key, steps);
  }

  private add(cells: Int8Array, diceUsed: number, key: number, steps: number): void {
    // As many dice as possible must be played.
    if (diceUsed < this.mostDiceUsed) return;
    if (diceUsed > this.mostDiceUsed) {
      this.mostDiceUsed = diceUsed;
      this.clear();
    } else if (this.isSmallDieAloneBarred && diceUsed === 1) return;
    if (this.wasSeen(key)) return;

    if (this.count === this.steps.length) {
      const [steps, results] = [new Int32Array(2 * this.count), new Int8Array(2 * this.count * LENGTH)];
      steps.set(this.steps);
      results.set(this.results);
      [this.steps, this.results] = [steps, results];
    }
    this.results.set(cells, this.count * LENGTH);
    this.steps[this.count++] = steps;
  }

  private wasSeen(key: number): boolean {
    let slot = ((key % SLOTS) + SLOTS) % SLOTS;
    while (this.seenStamps[slot] === this.stamp) {
      if (this.seenKeys[slot] === key) return true;
      slot = (slot + 1) % SLOTS;
    }
    this.seenStamps[slot] = this.stamp;
    this.seenKeys[slot] = key;
    return false;
  }
}
