import type { Match } from "../../server/src/match";
import type { PlayerColor } from "../../server/src/protocol";
import { opponentOf } from "../../server/src/rules";
import { placeOf, type Step } from "./board";
import type { PlayedMove } from "./paths";

export const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** An answer closes the question, and help only adds to its text. */
export type Answer = { label: string; isDanger?: boolean } & ({ act: () => void } | { help: () => Promise<string> });

const question = find<HTMLDialogElement>("question");
question.addEventListener("cancel", (event) => event.preventDefault());
// Browsers let a second Escape through, but these questions need an answer.
question.addEventListener("keydown", (event) => { if (event.key === "Escape") event.preventDefault(); });

/** @param isModal False leaves the chat and the menu within reach. */
export function ask(title: string, text: string, answers: Answer[], isModal = true): void {
  closeQuestion();
  question.querySelector("h2")!.textContent = title;
  const details = question.querySelector("p")!;
  details.textContent = text;
  const row = question.querySelector(".buttons")!;
  row.classList.toggle("column", answers.length > 2);
  row.replaceChildren(...answers.map((answer, i) => {
    const button = document.createElement("button");
    button.className = answer.isDanger ? "danger" : i === 0 ? "go" : "quiet";
    button.textContent = answer.label;
    button.addEventListener("click", async () => {
      if ("act" in answer) {
        question.close();
        return answer.act();
      }
      button.disabled = true;
      button.textContent = "Thinking...";
      const help = await answer.help().catch((error) => { console.error(error); return "The hint didn't load."; });
      // By now it may be another question.
      if (button.isConnected) { button.remove(); details.textContent = `${text} ${help}`; }
    });
    return button;
  }));
  if (isModal) question.showModal();
  else question.show();
}

/** For a question that nobody has to answer any more. */
export function closeQuestion(): void {
  question.close();
}

/** Hands a link or a result on: to the phone's share sheet, or to the clipboard. Returns what to tell the player, if anything. */
export async function share(text: string, url: string, isLinkOnly = false): Promise<string> {
  // Computers have share sheets too, but copying is what people expect there.
  if ("share" in navigator && matchMedia("(pointer: coarse)").matches) {
    // Closing the sheet without choosing anything counts as an error.
    await navigator.share({ text, url }).catch(() => {});
    return "";
  }
  return navigator.clipboard.writeText(isLinkOnly ? url : text + url).then(() => "Copied", () => "Can't copy");
}

/** Copies a text that isn't known yet. Call it during the click: Safari doesn't allow copying that begins later. */
export async function copyLater(text: Promise<string>): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((known) => new Blob([known], { type: "text/plain" })) })]);
    return true;
  } catch {
    return false; // The browser doesn't allow it, or there is no text after all.
  }
}

/** A button under the instructions of a lesson or puzzle. */
export function makeButton(label: string, look: string, act: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = look;
  button.textContent = label;
  button.addEventListener("click", act);
  find("learning").append(button);
  return button;
}

/** The instructions of a lesson or puzzle. */
export function say(title: string, task: string, note: string, kind: "praise" | "problem" | "plain"): void {
  const words = find("lesson");
  words.querySelector("b")!.textContent = title;
  words.querySelector(".task")!.textContent = task;
  const line = words.querySelector(".note")!;
  line.textContent = note;
  line.className = `note ${kind}`;
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function points(count: number): string {
  return `${count} ${count === 1 ? "point" : "points"}`;
}

/** Nothing is certain until it has happened. */
export function percent(chance: number): string {
  return `${Math.max(1, Math.min(99, Math.round(chance * 100)))}%`;
}

export function asStep({ from, to, hits }: PlayedMove): Step {
  return { from: placeOf(from, "from"), to: placeOf(to, "to"), hits };
}

interface Checkers { points: number[]; whiteBar: number; blackBar: number; turn: PlayerColor }

export function showPlayers(position: Checkers, match: Pick<Match, "length" | "whiteScore" | "blackScore"> | null, names: Record<PlayerColor, string>, isPlaying: boolean): void {
  for (const color of ["white", "black"] as const) {
    const row = find(color);
    row.classList.toggle("turn", position.turn === color && isPlaying);
    row.querySelector("b")!.textContent = names[color];
    row.querySelector("i")!.textContent = [...names[color]][0]?.toUpperCase() ?? "";
    const pips = pipsOf(position, color);
    const ahead = pipsOf(position, opponentOf(color)) - pips;
    // Fewer pips left is better. Only the cards beside the board have room for this.
    row.querySelector(".pips")!.replaceChildren(String(pips), small(" pips"), ...(ahead > 0 ? [small(`, ${ahead} ahead`, "lead")] : []));
    row.querySelector(".points")!.replaceChildren(...(match ? [String(color === "white" ? match.whiteScore : match.blackScore), small(`/${match.length}`)] : []));
  }
}

function small(text: string, className = ""): HTMLElement {
  const element = document.createElement("span");
  element.className = className;
  element.textContent = text;
  return element;
}

function pipsOf({ points, whiteBar, blackBar }: Checkers, color: PlayerColor): number {
  const isWhite = color === "white";
  return points.reduce((sum, count, i) => sum + (isWhite ? Math.max(0, count) * (24 - i) : Math.max(0, -count) * (i + 1)), 25 * (isWhite ? whiteBar : blackBar));
}
