import { BAR, hasContact, LENGTH, OFF, SIDE, winSize } from "./cells.js";
import { turned, won, type Chances } from "./chances.js";

const INPUTS_PER_CELL = 4;
const INPUTS = LENGTH * INPUTS_PER_CELL;
const OUTPUTS = 5;
const FILE_MARK = 0x31454344; // "DCE1"

/** One of the four inputs that describe a cell. All are zero when it's empty. */
function inputValue(cell: number, checkers: number, part: number): number {
  const distance = cell < SIDE ? cell : cell - SIDE;
  if (distance === OFF || distance === BAR) {
    // The first checker off rules out losing a gammon.
    if (part === 0) return checkers > 0 ? 1 : 0;
    return part === 1 ? (distance === OFF ? checkers / 15 : checkers * 0.5) : 0;
  }
  // A lone checker and a made point mean very different things, so each gets its own input.
  switch (part) {
    case 0: return checkers === 1 ? 1 : 0;
    case 1: return checkers >= 2 ? 1 : 0;
    case 2: return checkers >= 3 ? 1 : 0;
    default: return checkers >= 4 ? (checkers - 3) * 0.5 : 0;
  }
}

/**
 * A small neural network: checker counts in, one hidden layer, five chances out. It keeps the hidden layer of the last
 * position it saw. The plays of one roll differ by only a few checkers, so moving on to the next position takes much
 * less work than starting over.
 */
class Network {
  private readonly cells = new Int8Array(LENGTH);
  private readonly sums: Float32Array;
  private movesLeft = 0;

  constructor(
    private readonly hidden: number,
    private readonly inputWeights: Float32Array,
    private readonly hiddenBias: Float32Array,
    private readonly outputWeights: Float32Array,
    private readonly outputBias: Float32Array,
  ) {
    this.sums = new Float32Array(hidden);
  }

  judge(cells: Int8Array, roller: number, other: number): number[] {
    // Rounding errors pile up slowly, so start over once in a while.
    if (this.movesLeft-- <= 0) {
      this.movesLeft = 200;
      this.cells.fill(0);
      this.sums.set(this.hiddenBias);
    }
    for (let cell = 0; cell < LENGTH; cell++) {
      const checkers = cell < SIDE ? cells[roller + cell] : cells[other + cell - SIDE];
      if (checkers !== this.cells[cell]) this.change(cell, this.cells[cell], checkers);
    }

    const { hidden, sums, outputWeights } = this;
    const outputs: number[] = [];
    for (let o = 0; o < OUTPUTS; o++) {
      let sum = this.outputBias[o];
      for (let h = 0, w = o * hidden; h < hidden; h++, w++) if (sums[h] > 0) sum += sums[h] * outputWeights[w];
      outputs.push(1 / (1 + Math.exp(-sum)));
    }
    return outputs;
  }

  private change(cell: number, before: number, after: number): void {
    const { hidden, sums, inputWeights } = this;
    for (let part = 0; part < INPUTS_PER_CELL; part++) {
      const change = inputValue(cell, after, part) - inputValue(cell, before, part);
      if (change === 0) continue;
      for (let h = 0, w = (cell * INPUTS_PER_CELL + part) * hidden; h < hidden; h++, w++) sums[h] += inputWeights[w] * change;
    }
    this.cells[cell] = after;
  }
}

/**
 * What the engine has learned by playing itself (engine-trainer/): one network for when the players can still hit each
 * other, and one for the race afterwards.
 */
export class Brain {
  private readonly contact: Network;
  private readonly race: Network;

  constructor(file: ArrayBuffer) {
    const view = new DataView(file);
    let at = 0;
    const int = () => { at += 4; return view.getInt32(at - 4, true); };
    const floats = (count: number) => Float32Array.from({ length: count }, () => { at += 4; return view.getFloat32(at - 4, true); });
    const network = () => {
      const [inputs, hidden] = [int(), int()];
      if (inputs !== INPUTS || hidden < 1 || hidden > 4096) throw new Error("Not a network for this engine.");
      return new Network(hidden, floats(INPUTS * hidden), floats(hidden), floats(OUTPUTS * hidden), floats(OUTPUTS));
    };
    if (int() !== FILE_MARK) throw new Error("Not an engine file.");
    this.contact = network();
    this.race = network();
  }

  /**
   * The chances of the player about to roll, at first sight.
   * @param start Where the 52 cells start.
   * @param isSecond True when the player about to roll has the second half.
   */
  judge(cells: Int8Array, start: number, isSecond: boolean): Chances {
    const roller = isSecond ? start + SIDE : start;
    const other = isSecond ? start : start + SIDE;
    if (cells[other + OFF] === 15) return turned(won(winSize(cells, roller)));

    const [win, gammon, backgammon, lostGammon, lostBackgammon] = (hasContact(cells, start) ? this.contact : this.race).judge(cells, roller, other);
    // The network answers each question separately, so make sure the answers fit together.
    const winGammon = cells[other + OFF] === 0 ? Math.min(gammon, win) : 0;
    const loseGammon = cells[roller + OFF] === 0 ? Math.min(lostGammon, 1 - win) : 0;
    return { win, winGammon, winBackgammon: Math.min(backgammon, winGammon), loseGammon, loseBackgammon: Math.min(lostBackgammon, loseGammon) };
  }
}
