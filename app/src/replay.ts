import type { MatchLength, PlayerColor } from "../../server/src/protocol";
import { EventType } from "../../server/src/record";
import { Board, placeOf } from "./board";
import { feel } from "./feel";
import { finishedGames, type LocalRecord } from "./history";
import { isOff } from "./paths";
import { ask, asStep, find, points, showPlayers } from "./screen";
import { SITE } from "./settings";
import { timelineOf, type Stop } from "./timeline";

const PAUSES: Partial<Record<number, number>> = { [EventType.roll]: 1250, [EventType.double]: 1800, [EventType.take]: 1800 };
const MOVE_PAUSE = 800;

/** Plays a finished game back, forwards or backwards, at the viewer's pace. */
export function start(request: URLSearchParams): void {
  const leave = () => (request.get("from") === "game" ? location.replace(location.pathname) : location.assign(`${SITE}/games`));
  const record = finishedGames().find(({ finishedAt }) => String(finishedAt) === request.get("game"));
  if (!record) return ask("This game isn't here any more", "Only the last 20 games stay on this device.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  replay(record, leave);
}

function replay(record: LocalRecord, leave: () => void): void {
  const stops = timelineOf(record);
  const nameOf = (color: PlayerColor) => (color === "white" ? record.whiteName : record.blackName);
  const nothing = () => {};
  const board = new Board(find("board"), find("table"), { pickUp: () => [], drop: nothing, quickMove: nothing, tapDice: nothing, tapCube: nothing });
  const [position, run] = [find<HTMLInputElement>("position"), find<HTMLButtonElement>("run")];
  let at = 0;
  let timer = 0;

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
    find("news").textContent = isOver ? describeResult(record) : describe(stop, nameOf);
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
  toggle();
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
