import type { PlayerColor, SerializedBoardState } from "../../server/src/protocol";

/** A point from 0 to 23, or a place for checkers that aren't on the board. */
export type Place = number | "bar" | "off";

/** Somewhere a checker can go. */
export interface Target {
  place: Place;
  hits: boolean;
  /** How many dice it takes. */
  dice: number;
}

/** A move that was made, for the lines that show it afterwards. */
export interface Step {
  from: Place;
  to: Place;
  hits: boolean;
}

/** The dotted lines of one turn. */
interface Trail { color: PlayerColor; steps: Step[]; look: string }

export interface BoardEvents {
  /** The places that a checker can go to, or nothing when it can't be picked up. */
  pickUp(from: Place): Target[];
  drop(from: Place, to: Place): void;
  /** A second tap on the checker in hand: it moves by the first die, or else by the other one. */
  quickMove(from: Place): void;
  tapDice(): void;
  tapCube(): void;
  /** The checker can't go there, or can't move at all when both places are the same. */
  refuse?(from: Place, to: Place): void;
  /** Optional hook for position editing: returns true when the board shouldn't pick up a checker. */
  clickPlace?(place: Place, remove: boolean): boolean;
}

interface Checker {
  color: PlayerColor;
  place: Place;
  level: number;
  element: HTMLElement;
}

// In units of the drawing, which is scaled to the space there is.
const EDGE = 26;
const POINT = 70;
const BAR = 62;
const TRAY = 66;
const WIDTH = 2 * EDGE + 12 * POINT + BAR + TRAY;
const BAR_CENTER = EDGE + 6 * POINT + BAR / 2;
const TRAY_CENTER = WIDTH - EDGE / 2 - TRAY / 2;
const SIZE = 62;
const DIE = 62;
const CUBE = 50;
const [LOWEST, TALLEST] = [724, 1240];
/** How far a finger or mouse may slip before it counts as dragging. */
const SLIP = 7;
/** A dragged checker stays visible above the finger. */
const ABOVE_FINGER = 38;

const PIPS: Record<number, number[]> = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

/** Draws a position, moves checkers from one position to the next, and lets the player pick them up by dragging or tapping. */
export class Board {
  private readonly checkers: Checker[] = [];
  private readonly dice: HTMLElement[] = [];
  private readonly cube = element("div", "cube");
  private height = LOWEST;
  private scale = 1;
  private state: SerializedBoardState | null = null;
  private held: { checker: Checker; targets: Target[]; start: [number, number]; isDragging: boolean; wasHeld: boolean } | null = null;
  private pointer: number | null = null;
  private isFlipped = false;
  private trails: Trail[] = [];
  private marks: number[] = [];

  constructor(private readonly root: HTMLElement, private readonly space: HTMLElement, private readonly events: BoardEvents) {
    for (const color of ["white", "black"] as const) {
      for (let i = 0; i < 15; i++) this.checkers.push({ color, place: "off", level: i, element: element("div", `checker ${color}`) });
    }
    new ResizeObserver(() => this.fit()).observe(space);
    root.addEventListener("pointerdown", (event) => this.press(event));
    root.addEventListener("contextmenu", (event) => this.rightClick(event));
    root.addEventListener("pointermove", (event) => this.drag(event));
    root.addEventListener("pointerup", (event) => this.release(event));
    root.addEventListener("pointercancel", () => this.letGo());
  }

  /** Whether a checker is in the player's hand. */
  get isHeld(): boolean {
    return this.held !== null;
  }

  /** Shows a position. Checkers that aren't where they should be slide there. */
  show(state: SerializedBoardState): void {
    this.letGo();
    this.state = state;
    for (const color of ["white", "black"] as const) this.arrange(color, state);
    this.layOut();
  }

  /** Puts Black's side at the bottom, or White's. */
  flip(isFlipped: boolean): void {
    // The player at the bottom of the board is also at the bottom beside it.
    document.body.classList.toggle("flipped", isFlipped);
    if (isFlipped === this.isFlipped) return;
    this.letGo();
    this.isFlipped = isFlipped;
    // Everything changes places at once, which would only be confusing to watch.
    this.root.classList.add("still");
    if (this.state) this.layOut();
    void this.root.offsetWidth;
    this.root.classList.remove("still");
  }

  /** Dotted lines for the moves that someone made, or should make, until told otherwise. */
  showTrail(color: PlayerColor, steps: Step[], isHint = false): void {
    this.trails = [{ color, steps, look: isHint ? "hint" : "" }];
    this.drawTrail();
  }

  /** Draws the play that was made, and over it the best one, unless they are the same. */
  compare(color: PlayerColor, best: Step[], played: Step[] | null): void {
    this.trails = [...(played ? [{ color, steps: played, look: "hits" }] : []), { color, steps: best, look: "best hint" }];
    this.drawTrail();
  }

  /** Draws attention to some points, until told otherwise. */
  markPoints(points: number[]): void {
    this.marks = points;
    this.drawMarks();
  }

  private drawMarks(): void {
    for (const shape of this.root.querySelectorAll<SVGElement>(".target[data-slot]")) {
      shape.classList.toggle("marked", this.marks.includes(this.slotOf(Number(shape.dataset.slot))));
    }
  }

  /** Marks where the player can start from. */
  markMovable(places: Place[]): void {
    for (const checker of this.checkers) {
      const isTop = checker.level === this.countAt(checker.place, checker.color) - 1;
      checker.element.classList.toggle("movable", isTop && checker.color === this.state?.turn && places.includes(checker.place));
    }
  }

  showDice(dice: number[], remaining: number[], owner: PlayerColor, isNew: boolean): void {
    const all = dice.length === 2 && dice[0] === dice[1] ? [...dice, ...dice] : dice;
    const left = [...remaining];
    const used = all.map((value) => {
      const i = left.indexOf(value);
      if (i >= 0) left.splice(i, 1);
      return i < 0;
    });
    // Equal dice are used from the left.
    if (all.length === 4) used.sort((a, b) => Number(b) - Number(a));
    while (this.dice.length > all.length) this.dice.pop()!.remove();
    while (this.dice.length < all.length) {
      const die = element("div", "die");
      this.dice.push(die);
      this.root.append(die);
    }
    this.dice.forEach((die, i) => {
      if (die.dataset.value !== String(all[i])) {
        die.dataset.value = String(all[i]);
        die.replaceChildren(...PIPS[all[i]].map((cell) => {
          const pip = element("i", "");
          pip.style.gridArea = `${Math.ceil(cell / 3)} / ${((cell - 1) % 3) + 1}`;
          return pip;
        }));
      }
      die.dataset.owner = owner;
      die.classList.toggle("used", used[i]);
      if (isNew) {
        die.classList.remove("rolling");
        void die.offsetWidth; // Starts the animation again.
        die.classList.add("rolling");
      }
    });
    this.layOutDice();
  }

  // ------------------------------------------------------------------
  // Where things are
  // ------------------------------------------------------------------

  private arrange(color: PlayerColor, state: SerializedBoardState): void {
    const isWhite = color === "white";
    const wanted = new Map<Place, number>([
      ["bar", isWhite ? state.whiteBar : state.blackBar],
      ["off", isWhite ? state.whiteOff : state.blackOff],
    ]);
    state.points.forEach((count, i) => wanted.set(i, Math.max(0, isWhite ? count : -count)));
    const own = this.checkers.filter((checker) => checker.color === color).sort((a, b) => a.level - b.level);
    const moving: Checker[] = [];
    for (const checker of own) {
      const missing = wanted.get(checker.place)!;
      if (missing > 0) wanted.set(checker.place, missing - 1);
      else moving.push(checker);
    }
    for (const [place, count] of wanted) {
      for (let i = 0; i < count; i++) {
        const checker = moving.pop()!;
        checker.place = place;
        checker.level = 99; // On top of those that are there.
      }
    }
    const levels = new Map<Place, number>();
    for (const checker of own.sort((a, b) => a.level - b.level)) {
      checker.level = levels.get(checker.place) ?? 0;
      levels.set(checker.place, checker.level + 1);
    }
  }

  private countAt(place: Place, color: PlayerColor): number {
    return this.checkers.filter((checker) => checker.place === place && checker.color === color).length;
  }

  /** The middle of a checker. White's home is at the bottom right. */
  private centerOf({ place, level, color }: Pick<Checker, "place" | "level" | "color">, count: number): [number, number] {
    const middle = this.height / 2;
    const down = (color === "white") !== this.isFlipped ? 1 : -1;
    if (place === "off") return [TRAY_CENTER, middle + down * (middle - EDGE - 12 - level * 17)];
    if (place === "bar") {
      const first = CUBE / 2 + 6 + SIZE / 2;
      const step = Math.min(SIZE + 1, (middle - EDGE - CUBE - first - SIZE / 2) / Math.max(1, count - 1));
      return [BAR_CENTER, middle + down * (first + level * step)];
    }
    const room = middle - EDGE - DIE / 2 - 8 - SIZE;
    const step = Math.min(SIZE + 1, room / Math.max(1, count - 1));
    const fromEdge = EDGE + 3 + SIZE / 2 + level * step;
    const slot = this.slotOf(place);
    return [columnOf(slot), isTop(slot) ? fromEdge : this.height - fromEdge];
  }

  /** Where a point is drawn. It works in both directions. */
  private slotOf(point: number): number {
    return this.isFlipped ? 23 - point : point;
  }

  private placeAt(x: number, y: number): Place | null {
    if (x > WIDTH - EDGE / 2 - TRAY - 6) return "off";
    if (Math.abs(x - BAR_CENTER) < BAR / 2) return "bar";
    const beforeBar = x < BAR_CENTER;
    const column = Math.floor((x - EDGE - (beforeBar ? 0 : BAR)) / POINT);
    const inside = Math.min(11, Math.max(0, column));
    return this.slotOf(y < this.height / 2 ? 11 - inside : 12 + inside);
  }

  // ------------------------------------------------------------------
  // Drawing
  // ------------------------------------------------------------------

  /** Fills the space: wide windows get a wide board, and upright phones a tall one with more room to the checkers. */
  private fit(): void {
    const { clientWidth, clientHeight } = this.space;
    if (!clientWidth || !clientHeight) return;
    this.height = Math.min(TALLEST, Math.max(LOWEST, (WIDTH * clientHeight) / clientWidth));
    this.scale = Math.min(clientWidth / WIDTH, clientHeight / this.height);
    const [width, height] = [WIDTH * this.scale, this.height * this.scale];
    Object.assign(this.root.style, { width: `${width}px`, height: `${height}px`, left: `${(clientWidth - width) / 2}px`, top: `${(clientHeight - height) / 2}px` });
    this.letGo();
    this.root.classList.add("still");
    this.root.innerHTML = this.drawing();
    this.root.append(this.cube, ...this.checkers.map((checker) => checker.element), ...this.dice);
    if (this.state) this.layOut();
    this.layOutDice();
    requestAnimationFrame(() => this.root.classList.remove("still"));
  }

  private drawing(): string {
    const { height } = this;
    const half = 6 * POINT;
    const inner = height - 2 * EDGE;
    const long = height / 2 - EDGE - DIE / 2 - 24;
    const trayLeft = WIDTH - EDGE / 2 - TRAY;
    const points = Array.from({ length: 24 }, (_, i) => {
      const x = columnOf(i);
      const [base, tip] = isTop(i) ? [EDGE, EDGE + long] : [height - EDGE, height - EDGE - long];
      const shape = `M${x - POINT / 2 + 2} ${base}h${POINT - 4}L${x} ${tip}z`;
      return `<path fill="var(--${i % 2 ? "light" : "dark"}-points)" d="${shape}"/>
        <path class="target" data-slot="${i}" d="${shape}"/>
        <text class="number" x="${x}" y="${isTop(i) ? 19 : height - 7}">${24 - i}</text>`;
    });
    const tray = (y: number, side: string) => `<rect fill="var(--table)" x="${trayLeft}" y="${y}" width="${TRAY}" height="${inner / 2 - 8}" rx="6"/>
      <rect class="target" data-side="${side}" x="${trayLeft}" y="${y}" width="${TRAY}" height="${inner / 2 - 8}" rx="6"/>`;
    return `<svg viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="The board">
      <path fill="var(--frame)" d="M0 0h${WIDTH}v${height}H0z"/>
      <g fill="var(--board)"><rect x="${EDGE}" y="${EDGE}" width="${half}" height="${inner}"/><rect x="${EDGE + half + BAR}" y="${EDGE}" width="${half}" height="${inner}"/></g>
      ${points.join("")}${tray(EDGE, "top")}${tray(height / 2 + 8, "bottom")}
    </svg><svg class="trail" viewBox="0 0 ${WIDTH} ${height}" aria-hidden="true"></svg>`;
  }

  private layOut(): void {
    for (const checker of this.checkers) this.put(checker);
    const { cubeEnabled, doublingCube, cubeOwner } = this.state!;
    this.cube.hidden = !cubeEnabled;
    this.cube.textContent = String(doublingCube === 1 ? 64 : doublingCube);
    const away = this.height / 2 - EDGE - CUBE / 2 - 4;
    const y = this.height / 2 + (cubeOwner === "none" ? 0 : (cubeOwner === "white") !== this.isFlipped ? away : -away);
    this.place(this.cube, BAR_CENTER, y, CUBE, CUBE);
    this.cube.style.fontSize = `${24 * this.scale}px`;
    this.drawTrail();
    this.drawMarks();
  }

  private put(checker: Checker): void {
    const [x, y] = this.centerOf(checker, this.countAt(checker.place, checker.color));
    const isOff = checker.place === "off";
    checker.element.classList.toggle("off", isOff);
    checker.element.style.borderRadius = isOff ? "3px" : "";
    // A number on the top checker, where a stack is too high to count at a glance.
    const count = this.countAt(checker.place, checker.color);
    const needsNumber = !isOff && checker.level === count - 1 && count > (checker.place === "bar" ? 1 : 5);
    checker.element.textContent = needsNumber ? String(count) : "";
    checker.element.style.fontSize = `${26 * this.scale}px`;
    checker.element.style.zIndex = String(checker.level + 1);
    this.place(checker.element, x, y, isOff ? TRAY - 12 : SIZE, isOff ? 15 : SIZE);
  }

  private layOutDice(): void {
    const isNear = (this.dice[0]?.dataset.owner === "white") !== this.isFlipped;
    const center = isNear ? BAR_CENTER + BAR / 2 + 3 * POINT : EDGE + 3 * POINT;
    this.dice.forEach((die, i) => {
      die.style.padding = `${DIE * 0.13 * this.scale}px`;
      const x = center + (i - (this.dice.length - 1) / 2) * (DIE + 14);
      // Not by a transform, like the rest: a die that spins would then turn around the corner of the board.
      die.style.width = die.style.height = `${DIE * this.scale}px`;
      die.style.left = `${(x - DIE / 2) * this.scale}px`;
      die.style.top = `${((this.height - DIE) / 2) * this.scale}px`;
      // They come from the side, and stay within their half even when there are four.
      die.style.setProperty("--from", `${(isNear ? 60 : -60) * this.scale}px`);
    });
  }

  private place(target: HTMLElement, x: number, y: number, width: number, height: number): void {
    const { scale } = this;
    target.style.width = `${width * scale}px`;
    target.style.height = `${height * scale}px`;
    target.style.transform = `translate3d(${(x - width / 2) * scale}px, ${(y - height / 2) * scale}px, 0)`;
  }

  // ------------------------------------------------------------------
  // Picking up checkers
  // ------------------------------------------------------------------

  private positionOf(event: PointerEvent): [number, number] {
    const box = this.root.getBoundingClientRect();
    return [(event.clientX - box.left) / this.scale, (event.clientY - box.top) / this.scale];
  }

  private isOver(event: PointerEvent, elements: HTMLElement[]): boolean {
    return elements.some((target) => {
      const box = target.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    });
  }

  private rightClick(event: MouseEvent): void {
    if (!this.events.clickPlace || !this.state) return;
    const box = this.root.getBoundingClientRect();
    const place = this.placeAt((event.clientX - box.left) / this.scale, (event.clientY - box.top) / this.scale);
    if (place !== null && this.events.clickPlace(place, true)) event.preventDefault();
  }

  private press(event: PointerEvent): void {
    if (this.pointer !== null || event.button !== 0 || !this.state) return;
    if (!this.held && this.isOver(event, [this.cube])) return this.events.tapCube();
    if (!this.held && this.isOver(event, this.dice)) return this.events.tapDice();
    const position = this.positionOf(event);
    const place = this.placeAt(...position);
    if (place === null) return;
    if (this.events.clickPlace?.(place, event.shiftKey)) return;

    const before = this.held;
    if (before && before.checker.place !== place) {
      // The second tap says where to go.
      if (before.targets.some((target) => target.place === place)) {
        const from = before.checker.place;
        this.letGo();
        this.events.drop(from, place);
        return;
      }
      this.letGo();
    }

    const targets = this.events.pickUp(place);
    if (targets.length === 0) return this.events.refuse?.(before ? before.checker.place : place, place);
    const own = this.checkers.filter((checker) => checker.place === place && checker.color === this.state!.turn);
    const checker = own.reduce((top, next) => (next.level > top.level ? next : top));
    this.held = { checker, targets, start: position, isDragging: false, wasHeld: before?.checker === checker };
    checker.element.classList.add("held");
    this.markTargets(targets);
    this.pointer = event.pointerId;
    this.root.setPointerCapture(event.pointerId);
  }

  private drag(event: PointerEvent): void {
    if (event.pointerId !== this.pointer || !this.held) return;
    const [x, y] = this.positionOf(event);
    const { start, checker } = this.held;
    if (!this.held.isDragging) {
      if (Math.hypot(x - start[0], y - start[1]) * this.scale < SLIP) return;
      this.held.isDragging = true;
      checker.element.classList.add("dragging");
    }
    this.place(checker.element, x, y - this.lift(event), SIZE * 1.08, SIZE * 1.08);
  }

  private lift(event: PointerEvent): number {
    return event.pointerType === "touch" ? ABOVE_FINGER / this.scale : 0;
  }

  private release(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    this.pointer = null;
    if (!this.held) return;
    const { checker, targets, isDragging, wasHeld } = this.held;
    if (!isDragging) {
      // A tap keeps the checker in hand, and another one plays it.
      if (!wasHeld) return;
      const from = checker.place;
      this.letGo();
      this.events.quickMove(from);
      return;
    }
    const [x, y] = this.positionOf(event);
    // Where the checker is counts, or else where the finger is.
    const near = [this.placeAt(x, y - this.lift(event)), this.placeAt(x, y)];
    const to = near.find((place) => targets.some((target) => target.place === place));
    const from = checker.place;
    this.letGo();
    if (to !== undefined && to !== null) this.events.drop(from, to);
    else if (near[0] !== null && !near.includes(from)) this.events.refuse?.(from, near[0]);
  }

  private letGo(): void {
    this.pointer = null;
    if (!this.held) return;
    const { checker } = this.held;
    this.held = null;
    checker.element.classList.remove("held", "dragging");
    this.markTargets([]);
    this.put(checker);
  }

  private markTargets(targets: Target[]): void {
    const ownSide = (this.state?.turn === "white") !== this.isFlipped ? "bottom" : "top";
    for (const shape of this.root.querySelectorAll<SVGElement>(".target")) {
      const { slot, side } = shape.dataset;
      const target = targets.find(({ place }) => (place === "off" ? side === ownSide : place !== "bar" && slot === String(this.slotOf(place))));
      shape.classList.toggle("on", target !== undefined);
      shape.classList.toggle("hits", target?.hits === true);
      shape.classList.toggle("far", target !== undefined && target.dice > 1);
    }
    this.drawTrail();
  }

  private drawTrail(): void {
    const drawing = this.root.querySelector(".trail");
    if (!drawing) return;
    drawing.innerHTML = this.held ? "" : this.trails.map((trail) => this.trailOf(trail)).join("");
  }

  private trailOf(trail: Trail): string {
    const topAt = (place: Place): [number, number] => {
      const count = this.countAt(place, trail.color);
      return this.centerOf({ place, color: trail.color, level: Math.max(0, count - 1) }, count);
    };
    return trail.steps.map(({ from, to, hits }, i) => {
      const goesOn = trail.steps[i + 1]?.from === to;
      return `<g class="${hits && !trail.look.startsWith("best") ? "hits" : trail.look}">${this.line(topAt(from), topAt(to), goesOn)}</g>`;
    }).join("");
  }

  /** Bends toward the middle of the board, to stay clear of the stacks. */
  private line([x1, y1]: [number, number], [x2, y2]: [number, number], goesOn: boolean): string {
    const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2 + 0.9 * (this.height / 2 - (y1 + y2) / 2)];
    const curve = `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}`;
    if (goesOn) return `<path d="${curve}"/><circle cx="${x2}" cy="${y2}" r="11"/>`;
    const angle = (Math.atan2(y2 - cy, x2 - cx) * 180) / Math.PI;
    return `<path d="${curve}"/><path class="tip" transform="translate(${x2} ${y2}) rotate(${angle})" d="M4 0L-24 -14V14z"/>`;
  }
}

/** Points 13 to 24, as White counts them, are at the top, from left to right. */
function isTop(index: number): boolean {
  return index < 12;
}

function columnOf(index: number): number {
  const column = isTop(index) ? 11 - index : index - 12;
  return EDGE + (column + 0.5) * POINT + (column >= 6 ? BAR : 0);
}

function element(tag: string, className: string): HTMLElement {
  const made = document.createElement(tag);
  made.className = className;
  return made;
}

/** The rules give the bar and the borne-off checkers a different number for each color. */
export function placeOf(index: number, end: "from" | "to"): Place {
  if (index >= 0 && index < 24) return index;
  return end === "from" ? "bar" : "off";
}

export function indexOf(place: Place, color: PlayerColor): number {
  if (typeof place === "number") return place;
  const white = place === "bar" ? -1 : 24;
  return color === "white" ? white : 23 - white;
}
