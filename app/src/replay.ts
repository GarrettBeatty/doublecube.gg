import type { MatchLength, PlayerColor } from "../../server/src/protocol";
import { EventType, type GameRecord } from "../../server/src/record";
import { Board, placeOf } from "./board";
import { feel } from "./feel";
import { costliest, highlight, verdictOf, type Decision, type Review } from "./engine/review";
import { skillOf } from "./engine/skill";
import { review as reviewGame } from "./engine/think";
import { finishedGames, saveSkill, type LocalRecord } from "./history";
import { isOff } from "./paths";
import { ask, asStep, find, points, showPlayers } from "./screen";
import { describeDecision, describeTrend, describeVerdict, summarize, titleOf } from "./review-words";
import { SITE } from "./settings";
import { matchAddress } from "./online/links";
import { server, ServerProblem } from "./online/server";
import { checkDice } from "./online/check-dice";
import { timelineOf, type Stop } from "./timeline";

const PAUSES: Partial<Record<number, number>> = { [EventType.roll]: 1250, [EventType.double]: 1800, [EventType.take]: 1800 };
const MOVE_PAUSE = 800;
const MISTAKES_SHOWN = 3;
const TREND_BARS = 12;

/** Plays a finished game back, forwards or backwards, at the viewer's pace. */
export async function start(request: URLSearchParams): Promise<void> {
  const online = request.get("online");
  if (online) return startOwn(online, request);
  const leave = () => (request.get("from") === "game" ? location.replace(location.pathname) : location.assign(`${SITE}/games`));
  const record = finishedGames().find(({ finishedAt }) => String(finishedAt) === request.get("game"));
  if (!record) return ask("This game isn't here any more", "Only the last 50 games stay on this device.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  // Only the person's own decisions are judged, or both sides' when two shared this device.
  replay(record, leave, request.has("review"), record.whiteName === "You" ? "white" : null);
}

/** An online game from before games had links. */
async function startOwn(id: string, request: URLSearchParams): Promise<void> {
  try {
    const { record, color } = await server.ownGame(id);
    startShared(record, color, "", request);
  } catch (error) {
    ask("This game didn't open", error instanceof ServerProblem ? error.message : "Something went wrong.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  }
}

/** An online game, by its link. Anyone can open it. @param color The side that this player had, if they were in it. */
export function startShared(record: GameRecord, color: PlayerColor | null, code: string, request: URLSearchParams): void {
  const own = color && { [color === "white" ? "whiteName" : "blackName"]: "You" };
  const leave = () => location.assign(color ? `${SITE}/games` : matchAddress(code));
  replay({ ...record, ...own }, leave, request.has("review"), color);
  if (!record.dice) return;
  const button = find("check-dice");
  button.hidden = false;
  button.addEventListener("click", () => { find<HTMLDialogElement>("options").close(); checkDice(record); });
}

function replay(record: LocalRecord, leave: () => void, startsReview: boolean, viewer: PlayerColor | null): void {
  const stops = timelineOf(record);
  const nameOf = (color: PlayerColor) => (color === "white" ? record.whiteName : record.blackName);
  const nothing = () => {};
  const board = new Board(find("board"), find("table"), { pickUp: () => [], drop: nothing, quickMove: nothing, tapDice: nothing, tapCube: nothing });
  const [position, run] = [find<HTMLInputElement>("position"), find<HTMLButtonElement>("run")];
  let at = 0;
  let timer = 0;
  board.flip(viewer === "black");
  const [judge, summary] = [find<HTMLButtonElement>("judge"), find<HTMLDialogElement>("review")];
  let review: Review | null = null;
  /** What to say while the review isn't ready. */
  let notice = "";

  for (const id of ["playing", "match", "flipping", "resign"]) find(id).hidden = true;
  find("replay").hidden = false;
  position.max = String(stops.length - 1);

  function show(isForward = false): void {
    const stop = stops[at];
    const { event } = stop;
    const isOver = at === stops.length - 1;
    const { turn, remainingDice } = stop.position;
    board.show({ ...stop.position, dice: stop.dice, turnPhase: "move", pendingDouble: false, cubeEnabled: record.cubeEnabled, legalMoves: [] });
    board.showDice(stop.dice, remainingDice, turn, isForward && event?.type === EventType.roll);
    board.markMovable([]);
    // The moves of the turn so far stay visible, and after them those of the turn before.
    board.showTrail(stop.lastTurn?.player ?? turn, stop.lastTurn?.moves.map(asStep) ?? []);
    const whiteWon = isOver && record.winner === 0;
    const blackWon = isOver && record.winner === 1;
    showPlayers(stop.position, {
      length: record.matchLength as MatchLength,
      whiteScore: Math.min(record.matchLength, record.whiteScore + (whiteWon ? record.points : 0)),
      blackScore: Math.min(record.matchLength, record.blackScore + (blackWon ? record.points : 0)),
    }, { white: record.whiteName, black: record.blackName }, !isOver);
    const decision = timer ? undefined : decisionAt(at);
    find("news").textContent = notice || (decision ? describeVerdict(decision, nameOf) : isOver ? describeResult(record) : describe(stop, nameOf));
    if (decision?.kind === "play") board.compare(decision.player, decision.best.map(asStep), verdictOf(decision) === "best" ? null : decision.played.map(asStep));
    position.value = String(at);
    run.textContent = timer ? "Pause" : isOver ? "Play again" : "Play";
    find<HTMLButtonElement>("back").disabled = at === 0;
    find<HTMLButtonElement>("on").disabled = isOver;
    if (!isForward || !event) return;
    if (event.type === EventType.roll) feel.roll();
    else if (event.type === EventType.move) (isOff(event.b) ? feel.off : stops[at - 1].position.points[event.b] === (event.player === 0 ? -1 : 1) ? feel.hit : feel.move)();
  }

  function stopPlaying(): void {
    clearTimeout(timer);
    timer = 0;
  }

  function goTo(stop: number, isForward = false): void {
    at = Math.max(0, Math.min(stops.length - 1, stop));
    show(isForward);
  }

  function playOn(): void {
    timer = 0;
    if (at === stops.length - 1) return show();
    const isLast = at + 1 === stops.length - 1;
    if (!isLast) timer = window.setTimeout(playOn, PAUSES[stops[at + 1].event!.type] ?? MOVE_PAUSE);
    goTo(at + 1, true);
  }

  function toggle(): void {
    if (timer) {
      stopPlaying();
      return show();
    }
    if (at === stops.length - 1) at = 0;
    timer = window.setTimeout(playOn, MOVE_PAUSE);
    show();
  }

  /** Two decisions can share a position. The one that cost more is the one to talk about. */
  function decisionAt(stop: number): Decision | undefined {
    return review?.decisions.filter((decision) => decision.stop === stop).sort((a, b) => b.loss - a.loss)[0];
  }

  async function showReview(): Promise<void> {
    if (judge.disabled) return;
    stopPlaying();
    judge.disabled = true;
    try {
      const say = (text: string) => { notice = text; find("news").textContent = text; };
      if (!review) say("Reviewing the game...");
      review ??= await reviewGame(record, viewer ? [viewer] : ["white", "black"], (done) => say(`Reviewing the game... ${Math.floor(done * 100)}%`));
      stopPlaying();
      notice = "";
      fillSummary(review);
      summary.showModal();
    } catch (error) {
      console.error(error);
      notice = "The review didn't load. Please try again.";
    }
    judge.disabled = false;
    show();
    notice = "";
  }

  function fillSummary(review: Review): void {
    const { score, whose, dice, decisions, details } = summarize(review, record, viewer, nameOf);
    const set = (selector: string, text: string) => { summary.querySelector(selector)!.textContent = text; };
    set(".result strong", score);
    set(".result small", whose);
    set(".result b", dice);
    set(".result span", decisions);
    set(".details", details);

    const trend = find("trend");
    const history = viewer && saveSkill(record.finishedAt, skillOf(review, viewer));
    const words = history ? describeTrend(history) : "";
    trend.hidden = !words;
    const text = Object.assign(document.createElement("span"), { textContent: words });
    // One bar alone says nothing.
    const bars = history && history.count > 1 ? history.latestScores(TREND_BARS) : [];
    trend.replaceChildren(text, ...bars.map((score) => {
      const bar = document.createElement("i");
      bar.style.height = `${score * 0.32}px`;
      return bar;
    }));

    // One thing to improve is enough for somebody's very first game.
    const best = highlight(review);
    const rows = [...costliest(review, finishedGames().length === 1 ? 1 : MISTAKES_SHOWN), ...(best ? [best] : [])];
    find("decisions").replaceChildren(...rows.map((decision) => {
      const item = document.createElement("li");
      const button = Object.assign(document.createElement("button"), { className: verdictOf(decision) });
      const title = Object.assign(document.createElement("b"), { textContent: titleOf(decision, decision === best) });
      button.append(title, describeDecision(decision, nameOf));
      button.addEventListener("click", () => { summary.close(); goTo(decision.stop); });
      item.append(button);
      return item;
    }));
  }

  judge.addEventListener("click", () => void showReview());
  run.addEventListener("click", toggle);
  const step = (by: number) => { stopPlaying(); goTo(at + by, by > 0); };
  find("back").addEventListener("click", () => step(-1));
  find("on").addEventListener("click", () => step(1));
  position.addEventListener("input", () => { stopPlaying(); goTo(Number(position.value)); });
  find("leave").addEventListener("click", leave);
  find("menu").addEventListener("click", () => find<HTMLDialogElement>("options").showModal());
  addEventListener("keydown", (event) => {
    if (document.querySelector("dialog[open]")) return;
    // The bar moves by the arrow keys on its own.
    if (event.target !== position && event.key === "ArrowLeft") step(-1);
    else if (event.target !== position && event.key === "ArrowRight") step(1);
    else if (event.key === " " && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); toggle(); }
    else if (event.key === "Escape") leave();
  });
  if (startsReview) {
    show();
    void showReview();
  } else toggle();
}

function describe({ event, position }: Stop, nameOf: (color: PlayerColor) => string): string {
  if (!event) return "The start of the game.";
  const color = event.player === 0 ? "white" : "black";
  const name = nameOf(color);
  const does = (verb: string) => `${name} ${name === "You" ? verb : `${verb}s`}`;
  const number = (place: number) => (placeOf(place, "from") === "bar" ? "bar" : color === "white" ? 24 - place : place + 1);
  switch (event.type) {
    case EventType.roll: return `${name} rolled ${event.a}-${event.b}.`;
    case EventType.move: return `${does("move")} ${number(event.a)}/${isOff(event.b) ? "off" : number(event.b)}.`;
    case EventType.double: return `${does("double")} to ${position.doublingCube * 2}.`;
    case EventType.take: return `${does("take")}.`;
    default: return "";
  }
}

function describeResult(record: LocalRecord): string {
  const last = record.events.at(-1)?.type;
  const how = last === EventType.drop ? " by a dropped double"
    : last === EventType.resign ? " by resignation"
    : record.winType === 2 ? " with a gammon"
    : record.winType === 3 ? " with a backgammon"
    : "";
  const name = record.winner === 0 ? record.whiteName : record.blackName;
  return `${name} ${name === "You" ? "win" : "wins"}${how}: ${points(record.points)}.`;
}
