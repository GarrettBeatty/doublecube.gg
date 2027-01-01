import type { Match } from "../../server/src/match";
import type { PlayerColor } from "../../server/src/protocol";
import { placeOf, type Step } from "./board";
import type { PlayedMove } from "./paths";

export const LEVEL_COUNT = 5;

export const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** An answer closes the question, and help only adds to its text. */
export type Answer = { label: string; isDanger?: boolean } & ({ act: () => void } | { help: () => Promise<string> });

const question = find<HTMLDialogElement>("question");
question.addEventListener("cancel", (event) => event.preventDefault());
// Browsers let a second Escape through, but these questions need an answer.
question.addEventListener("keydown", (event) => { if (event.key === "Escape") event.preventDefault(); });

export function ask(title: string, text: string, answers: Answer[]): void {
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
  if (!question.open) question.showModal();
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

export function showPlayers(position: Checkers, match: Pick<Match, "length" | "whiteScore" | "blackScore">, names: Record<PlayerColor, string>, isPlaying: boolean): void {
  for (const color of ["white", "black"] as const) {
    const row = find(color);
    row.classList.toggle("turn", position.turn === color && isPlaying);
    row.querySelector("b")!.textContent = names[color];
    const word = document.createElement("span");
    word.textContent = " pips";
    row.querySelector(".pips")!.replaceChildren(String(pipsOf(position, color)), word);
    row.querySelector(".points")!.textContent = `${color === "white" ? match.whiteScore : match.blackScore}/${match.length}`;
  }
}

function pipsOf({ points, whiteBar, blackBar }: Checkers, color: PlayerColor): number {
  const isWhite = color === "white";
  return points.reduce((sum, count, i) => sum + (isWhite ? Math.max(0, count) * (24 - i) : Math.max(0, -count) * (i + 1)), 25 * (isWhite ? whiteBar : blackBar));
}
