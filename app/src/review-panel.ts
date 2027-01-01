import type { PlayerColor } from "../../server/src/protocol";
import { EventType, type GameRecord } from "../../server/src/record";
import { opponentOf } from "../../server/src/rules";
import { describePlay } from "./engine/notation";
import { chancesOf, highlight, mistakesOf, turningPointsOf, verdictOf, type Decision, type Review, type TurningPoint, type Verdict } from "./engine/review";
import { exercisesOf } from "./exercises";
import { find } from "./screen";
import { choicesOf, describeCost, describeTurn, differenceOf, summarize, titleOf, whoLeads, type NameOf } from "./review-words";
import type { Stop } from "./timeline";

const SIGNS: Record<Verdict, string> = { best: "\u2713", fine: "\u2713", mistake: "?", blunder: "??" };
/** How close to a mark on the line a mouse has to come to get there, in pixels. Fingers get more. */
const REACH = { major: 18, minor: 10 };
const FINGER = 1.5;

/** A place on the line that it's easy to get to. */
interface Mark { stop: number; isMajor: boolean; element: HTMLElement }

interface Row {
  stop: number;
  player: PlayerColor;
  button: HTMLButtonElement;
  /** Where to look at the decision behind it, which can be one stop earlier. */
  target: number;
}

/** What surrounds the board in a replay: what the review says, the chance to win from roll to roll, and the moves. */
export class ReviewPanel {
  private readonly coach = find("coach");
  private readonly position = find<HTMLInputElement>("position");
  private readonly last: number;
  private readonly rows: Row[];
  private review: Review | null = null;
  private trend: Node[] = [];
  private mistakes: number[] = [];
  /** White's chance to win, from roll to roll. */
  private points: { stop: number; win: number }[] = [];
  private turns: TurningPoint[] = [];
  private marks: Mark[] = [];
  /** How far a mark reaches while the line is touched, or null when it is moved by the keyboard. */
  private touch: number | null = null;
  private at = 0;

  /** @param viewer The one person who played, or null when two shared this device, or a stranger is watching. */
  constructor(
    private readonly record: GameRecord, private readonly stops: Stop[], private readonly viewer: PlayerColor | null,
    private readonly nameOf: NameOf, private readonly goTo: (stop: number) => void, practise: () => void,
  ) {
    this.last = stops.length - 1;
    for (const id of ["side", "chances"]) find(id).hidden = false;
    this.rows = this.listMoves();
    this.position.max = String(this.last);
    this.position.addEventListener("pointerdown", ({ pointerType }) => { this.touch = pointerType === "touch" ? FINGER : 1; });
    for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => { this.touch = null; });
    // A mouse sees where a click would lead.
    this.position.addEventListener("pointermove", ({ clientX, pointerType }) => {
      if (pointerType === "touch") return;
      const { left, width } = find("chances").querySelector("svg")!.getBoundingClientRect();
      this.point(this.markNear(((clientX - left) / width) * this.last, 1));
    });
    this.position.addEventListener("pointerleave", () => this.point(undefined));
    this.position.addEventListener("input", () => {
      const stop = Number(this.position.value);
      goTo((this.touch && this.markNear(stop, this.touch)?.stop) ?? stop);
    });
    const { before, practice, next } = this.ways();
    practice.addEventListener("click", practise);
    before.addEventListener("click", () => goTo(this.mistakes.filter((stop) => stop < this.at).at(-1) ?? this.at));
    next.addEventListener("click", () => goTo(this.nextStop()));
    this.drawLine();
  }

  /** @param trend How the player has been doing lately, if that is known. */
  fill(review: Review, trend: Node[]): void {
    this.review = review;
    this.trend = trend;
    this.mistakes = [...new Set(mistakesOf(review).map(({ stop }) => stop))].sort((a, b) => a - b);
    for (const row of this.rows) this.mark(row);
    this.drawLine();
    this.say("");
  }

  /** How far the review is, or what went wrong with it. */
  say(text: string): void {
    this.coach.querySelector(".top span")!.textContent = text;
  }

  /** @param words What happened at this stop. @returns The decision to show on the board. */
  show(at: number, words: string, isPlaying: boolean): Decision | undefined {
    this.at = at;
    this.position.value = String(at);
    const win = this.winAt(at);
    const lead = win === undefined ? "" : whoLeads(win, this.nameOf);
    find("chances").querySelector("header span")!.textContent = lead;
    this.position.setAttribute("aria-valuetext", lead ? `${words} ${lead}` : words);
    for (const { stop, element } of this.marks) element.classList.toggle("here", stop === at);
    find("chances").style.setProperty("--at", String(at / this.last));
    this.showRow();
    const decision = isPlaying ? undefined : this.decisionAt(at);
    const isSummary = !isPlaying && at === this.last && this.review !== null;
    const sign = this.coach.querySelector<HTMLElement>(".top i")!;
    sign.hidden = !decision;
    if (decision) setSign(sign, verdictOf(decision));
    this.coach.querySelector("h2")!.textContent = decision ? titleOf(decision) : words;
    this.coach.querySelector(".body")!.replaceChildren(...(decision ? this.explain(decision) : isSummary ? this.sumUp() : []), ...(isPlaying ? [] : this.turnAt(at)));
    if (this.review) this.showWay(at);
    return decision;
  }

  /** The words of the practice, in the same place. @param results What became of each exercise so far. */
  practise(title: string, verdict: Verdict | null, count: string, words: string, results: (boolean | null)[]): void {
    const sign = this.coach.querySelector<HTMLElement>(".top i")!;
    sign.hidden = !verdict;
    if (verdict) setSign(sign, verdict);
    this.coach.querySelector("h2")!.textContent = title;
    this.say(count);
    const steps = made("div", "steps", ...results.map((result) => made("i", result === null ? "" : result ? "found" : "missed")));
    steps.setAttribute("aria-hidden", "true");
    this.coach.querySelector(".body")!.replaceChildren(steps, made("p", "", words));
  }

  /** Two decisions can share a position. The one that cost more is the one to talk about. */
  private decisionAt(stop: number): Decision | undefined {
    return this.review?.decisions.filter((decision) => decision.stop === stop).sort((a, b) => b.loss - a.loss)[0];
  }

  /** After the last mistake comes the end of the game with the summary, and after that the first one again. */
  private nextStop(): number {
    return this.mistakes.find((stop) => stop > this.at) ?? (this.at === this.last ? this.mistakes[0] ?? this.last : this.last);
  }

  private showWay(at: number): void {
    const { before, practice, next } = this.ways();
    const isEnd = at === this.last;
    next.hidden = this.mistakes.length === 0;
    practice.hidden = !isEnd || exercisesOf(this.review!).length === 0;
    before.hidden = isEnd || !this.mistakes.some((stop) => stop < at);
    practice.parentElement!.hidden = practice.hidden && before.hidden;
    const isLast = !this.mistakes.some((stop) => stop > at);
    next.textContent = isEnd ? (this.viewer ? "Show my mistakes" : "Show the mistakes") : isLast ? "Summary" : "Next mistake";
    // At the end the summary is already there, and after the last mistake the big button leads to it.
    find("summary").hidden = isEnd || (isLast && !next.hidden);
    const number = this.mistakes.indexOf(at);
    this.say(number >= 0 && !isEnd ? `${number + 1} of ${this.mistakes.length}` : "");
  }

  private ways() {
    const [before, practice] = this.coach.querySelectorAll<HTMLButtonElement>(":scope > .buttons button");
    return { before, practice, next: find<HTMLButtonElement>("next-mistake") };
  }

  private explain(decision: Decision): Node[] {
    const { did, better } = choicesOf(decision);
    const name = this.nameOf(decision.player);
    const choice = (title: string, text: string, kind: string) => made("div", `choice ${kind}`, made("small", "", title), made("b", "", text));
    const isPlay = decision.kind === "play";
    const isGood = verdictOf(decision) === "best" || did === better;
    const choices = made("div", "choices", choice(isPlay ? `${name} played` : name === "You" ? "You chose" : `${name} chose`, did, isGood ? "good" : "bad"), ...(isGood ? [] : [choice("Better", better, "good")]));
    if (isGood) return [choices];
    const difference = differenceOf(decision, this.stops[decision.stop].position);
    return [choices, made("p", "", `${difference} ${describeCost(decision, this.record.matchLength, this.nameOf)}`.trim())];
  }

  private sumUp(): Node[] {
    const review = this.review!;
    const { score, whose, dice, details, counts } = summarize(review, this.record, this.viewer, this.nameOf);
    const mark = made("div", this.viewer ? "score ring" : "score", made("strong", "", score), made("small", "", whose));
    mark.style.setProperty("--score", String(parseInt(score) || 0));
    const count = (verdict: Verdict, number: number, thing: string) => {
      const sign = made("i", "");
      setSign(sign, verdict);
      return made("li", "", sign, `${number} ${thing}${number === 1 ? "" : "s"}`);
    };
    const list = made("ul", "counts", count("best", counts.good, "good move"), count("mistake", counts.mistake, "mistake"), count("blunder", counts.blunder, "blunder"));
    const best = highlight(review);
    if (best) {
      const link = made("button", "link", "See the best");
      link.addEventListener("click", () => this.goTo(best.stop));
      list.append(made("li", "", link));
    }
    return [made("div", "result", mark, list), made("p", "", made("b", "", dice), ` ${details}`.trimEnd()), ...this.trend];
  }

  // ------------------------------------------------------------------
  // The chance to win
  // ------------------------------------------------------------------

  /**
   * White's side is above the middle and Black's below, as chess players know it. The line is as wide as the slider on
   * top of it, so a finger on the line moves through the game.
   */
  private drawLine(): void {
    const plot = find("chances").querySelector("div")!;
    this.points = this.review ? chancesOf(this.review, "white", this.last, this.record.winner === 0) : [];
    // A mistake says more than the change that came with it.
    this.turns = turningPointsOf(this.points).filter(({ stop }) => !this.mistakes.includes(stop));
    const line = this.points.map(({ stop, win }) => `${((100 * stop) / this.last).toFixed(2)} ${(100 - 100 * win).toFixed(1)}`).join("L");
    const area = (side: string, top: number) => `<clipPath id="${side}-side"><rect y="${top}" width="100" height="50"/></clipPath><path class="${side}" clip-path="url(#${side}-side)" d="M0 50L${line}L100 50z"/>`;
    plot.querySelector("svg")!.outerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${line && area("white", 0) + area("black", 50)}<path class="half" d="M0 50H100"/>${line && `<path class="line" d="M${line}"/>`}</svg>`;
    for (const { element } of this.marks) element.remove();
    this.marks = [
      ...this.turns.map(({ stop }) => ({ stop, isMajor: true, element: made("span", "mark turn") })),
      ...this.mistakes.map((stop) => {
        const verdict = verdictOf(this.decisionAt(stop)!);
        return { stop, isMajor: verdict === "blunder", element: made("span", `mark ${verdict}`) };
      }),
    ];
    for (const { stop, element } of this.marks) {
      element.style.cssText = `--x: ${stop / this.last}; --y: ${1 - this.winAt(stop)!}`;
      plot.insertBefore(element, this.position);
    }
  }

  private winAt(stop: number): number | undefined {
    return this.points.filter((point) => point.stop <= stop).at(-1)?.win;
  }

  /** The mark that a touch of the line means, if it is close to one. @param reach How much further than a mouse. */
  private markNear(stop: number, reach: number): Mark | undefined {
    const pixels = find("chances").querySelector("svg")!.getBoundingClientRect().width / this.last;
    const distance = (mark: Mark) => (Math.abs(mark.stop - stop) * pixels) / (reach * (mark.isMajor ? REACH.major : REACH.minor));
    return this.marks.filter((mark) => distance(mark) <= 1).sort((a, b) => distance(a) - distance(b))[0];
  }

  private point(mark: Mark | undefined): void {
    for (const { element } of this.marks) element.classList.toggle("near", element === mark?.element);
  }

  private turnAt(stop: number): Node[] {
    const turn = this.turns.find((turn) => turn.stop === stop);
    return turn ? [made("p", "", made("b", "", "Turning point."), ` ${describeTurn(turn, this.viewer ?? "white", this.nameOf)}`)] : [];
  }

  // ------------------------------------------------------------------
  // The moves
  // ------------------------------------------------------------------

  private listMoves(): Row[] {
    const rows: Row[] = [];
    this.stops.forEach(({ event, dice }, stop) => {
      if (!event || event.type === EventType.move) return;
      const player = event.player === 0 ? "white" : "black";
      let end = stop + 1;
      while (this.stops[end]?.event?.type === EventType.move) end++;
      // Whether a checker was hit is known from the position before each step.
      const moves = this.stops.slice(stop + 1, end).map(({ event }, i) => ({ from: event!.a, to: event!.b, hits: this.stops[stop + i].position.points[event!.b] === (player === "white" ? -1 : 1) }));
      const what = event.type === EventType.roll ? describePlay(moves, player) || (stop === this.last ? "" : "No move")
        : event.type === EventType.double ? "Doubles" : event.type === EventType.take ? "Accepts" : event.type === EventType.drop ? "Drops" : "Resigns";
      const button = made("button", player, made("i", ""), made("span", "", event.type === EventType.roll ? dice.join("-") : ""), made("b", "", what)) as HTMLButtonElement;
      button.setAttribute("aria-label", [this.nameOf(player), event.type === EventType.roll ? dice.join("-") : "", what].filter(Boolean).join(", "));
      const row: Row = { stop, player, button, target: stop };
      button.addEventListener("click", () => this.goTo(row.target));
      rows.push(row);
    });
    // One column for each player, the viewer's own first.
    const first = this.viewer ?? "white";
    const names = find("moves").querySelectorAll(".names span");
    [first, opponentOf(first)].forEach((player, i) => { names[i].textContent = this.nameOf(player); });
    find("moves").querySelector("ol")!.replaceChildren(...rows.map(({ button, player }) => made("li", player === first ? "first" : "second", button)));
    return rows;
  }

  /**
   * Shows how good a turn was. Whether to double was decided in the position before the roll, which is where the turn
   * before it ended, and whether to accept in the position in which the other player doubled.
   */
  private mark(row: Row): void {
    const decision = this.review!.decisions
      .filter(({ player, kind, stop }) => player === row.player && (stop === row.stop ? kind !== "answer" : stop === row.stop - 1 && kind !== "play"))
      .sort((a, b) => b.loss - a.loss || b.stop - a.stop)[0];
    if (!decision) return;
    row.target = decision.stop;
    setSign(row.button.querySelector("i")!, verdictOf(decision));
  }

  private showRow(): void {
    const list = find("moves").querySelector("ol")!;
    const current = this.rows.find(({ target }) => target === this.at) ?? this.rows.filter(({ stop }) => stop <= this.at).at(-1);
    for (const { button } of this.rows) {
      if (button === current?.button) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    // Only the list moves, never the page.
    const row = current?.button.parentElement;
    list.scrollTop = row ? row.offsetTop - (list.clientHeight - row.offsetHeight) / 2 : 0;
  }
}

function setSign(sign: HTMLElement, verdict: Verdict): void {
  sign.className = `sign ${verdict}`;
  sign.textContent = SIGNS[verdict];
}

function made(tag: string, className: string, ...content: (Node | string)[]): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...content);
  return element;
}
