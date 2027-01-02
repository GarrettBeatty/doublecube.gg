import { CHAT_MAX_LENGTH, type PlayerColor } from "../../../server/src/protocol";
import { feel } from "../feel";
import { find } from "../screen";

const MUTED_KEY = "doublecube.board.muted";
const [MAX_MUTED, MAX_ROWS, MAX_BUBBLE] = [20, 50, 70];
/** Where the panel beside the board has room for the box, so that it is always open. The same as in style.css. */
const PANEL = matchMedia("(min-width: 900px) and (min-height: 501px) and (min-aspect-ratio: 3/2)");

/**
 * Chat in online matches: a button at the top, and the small box that it opens. The game goes on beside the box. While
 * it's closed, what someone says shows for a moment over their name. In wide windows it has a place of its own beside
 * the board, and stays open.
 */
export class Chat {
  private readonly box = find("chat");
  private readonly button = find<HTMLButtonElement>("talk");
  private readonly rows = this.box.querySelector("ol")!;
  private readonly input = find<HTMLInputElement>("message");
  private opponent = "";

  /** @param say Returns whether it could be sent. Null for someone who only watches: the server doesn't send them what is said. */
  constructor(private readonly code: string, private readonly say: ((text: string) => boolean) | null) {
    if (!say) return;
    this.input.maxLength = CHAT_MAX_LENGTH;
    this.button.addEventListener("click", () => this.toggle());
    find("close-chat").addEventListener("click", () => this.toggle());
    find("mute").addEventListener("click", () => this.mute());
    this.box.addEventListener("keydown", (event) => {
      event.stopPropagation(); // The keys for the board
      if (event.key !== "Escape") return;
      if (PANEL.matches) this.input.blur();
      else this.toggle();
    });
    this.box.querySelector("form")!.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = this.input.value.trim();
      if (text && say(text)) this.input.value = "";
    });
    PANEL.addEventListener("change", () => { if (!this.button.hidden) this.arrange(); });
    this.showMuted();
  }

  private arrange(): void {
    this.box.hidden = !PANEL.matches;
    this.button.setAttribute("aria-expanded", String(!this.box.hidden));
    if (!this.box.hidden) this.button.querySelector("i")!.hidden = true;
  }

  /** The match is on, so there is someone to talk to. */
  setOpponent(name: string): void {
    if (this.button.hidden) {
      this.button.hidden = false;
      this.arrange();
    }
    this.opponent = name;
    this.showMuted();
  }

  receive(by: PlayerColor, name: string, text: string, isFromOpponent: boolean): void {
    if (isFromOpponent && this.isMuted) return;
    this.rows.append(this.rowOf(name, text));
    if (this.rows.children.length > MAX_ROWS) this.rows.firstElementChild!.remove();
    this.rows.scrollTop = this.rows.scrollHeight;
    if (isFromOpponent) feel.click();
    if (!this.box.hidden) return;
    if (isFromOpponent) this.button.querySelector("i")!.hidden = false;
    this.showBubble(by, text);
  }

  /** What was said before this page was loaded, or the connection was lost. */
  restore(lines: { name: string; text: string; isFromOpponent: boolean }[]): void {
    const shown = lines.filter(({ isFromOpponent }) => !isFromOpponent || !this.isMuted);
    this.rows.replaceChildren(...shown.map(({ name, text }) => this.rowOf(name, text)));
    this.rows.scrollTop = this.rows.scrollHeight;
  }

  private rowOf(name: string, text: string): HTMLElement {
    const row = document.createElement("li");
    row.append(Object.assign(document.createElement("b"), { textContent: `${name}: ` }), text);
    return row;
  }

  private showBubble(by: PlayerColor, text: string): void {
    const player = find(by);
    player.querySelector(".bubble")?.remove();
    const letters = [...text];
    const bubble = Object.assign(document.createElement("span"), { className: "bubble", textContent: letters.length > MAX_BUBBLE ? `${letters.slice(0, MAX_BUBBLE).join("")}...` : text });
    player.append(bubble);
    setTimeout(() => bubble.remove(), 4000 + 40 * Math.min(MAX_BUBBLE, letters.length));
  }

  private toggle(): void {
    feel.click();
    this.box.hidden = !this.box.hidden;
    this.button.setAttribute("aria-expanded", String(!this.box.hidden));
    if (this.box.hidden) return this.button.focus();
    this.button.querySelector("i")!.hidden = true;
    for (const bubble of document.querySelectorAll(".bubble")) bubble.remove();
    this.rows.scrollTop = this.rows.scrollHeight;
    this.input.focus();
  }

  private get muted(): string[] {
    return (localStorage.getItem(MUTED_KEY) ?? "").split(",").filter(Boolean);
  }

  private get isMuted(): boolean {
    return this.muted.includes(this.code);
  }

  /** Only this device knows about it, and only for this match. */
  private mute(): void {
    feel.click();
    const others = this.muted.filter((code) => code !== this.code);
    localStorage.setItem(MUTED_KEY, (this.isMuted ? others : [...others, this.code].slice(-MAX_MUTED)).join());
    this.showMuted();
  }

  private showMuted(): void {
    find("mute").textContent = this.isMuted ? "Unmute" : "Mute";
    this.rows.dataset.empty = this.isMuted ? `You won't see what ${this.opponent} says in this match.` : "Say hello!";
  }
}
