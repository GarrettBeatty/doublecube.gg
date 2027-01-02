import { MATCH_LENGTHS, type ColorChoice, type MatchInfo, type MatchLength, type SeatGrant } from "../../../server/src/protocol";
import type { SharedGame } from "../../../server/src/history";
import { feel } from "../feel";
import { copyLater, find, points, share } from "../screen";
import { SITE } from "../settings";
import { FREE_SECONDS, MINUTES_PER_POINT } from "./clock";
import { matchAddress } from "./links";
import { wantedLengths } from "./search-notes";
import { linkTo, playerName, server, ServerProblem } from "./server";

// Shared with the New game page.
const LENGTH_KEY = "doublecube.length";
const COLOR_KEY = "doublecube.color";
const CLOCK_KEY = "doublecube.board.clock";

const dialog = find<HTMLDialogElement>("friend");
dialog.addEventListener("cancel", (event) => event.preventDefault());
dialog.addEventListener("keydown", (event) => { if (event.key === "Escape") event.preventDefault(); });
for (const button of dialog.querySelectorAll(".back")) button.addEventListener("click", () => location.assign(`${SITE}/`));

function open(id: string): HTMLElement {
  for (const part of dialog.children) (part as HTMLElement).hidden = part.id !== id;
  if (!dialog.open) dialog.showModal();
  return find(id);
}

export function closeLobby(): void {
  dialog.close();
}

/** Lets a form ask the server something, and shows what goes wrong in it. */
function onSubmit(form: HTMLFormElement, act: (name: string) => Promise<void>): void {
  const name = form.elements.namedItem("name") as HTMLInputElement;
  const [button, problem] = [form.querySelector<HTMLButtonElement>(".go")!, form.querySelector(".problem")!];
  name.value = playerName.value;
  form.onsubmit = async (event) => {
    event.preventDefault();
    feel.click();
    if (!name.value.trim()) return name.focus();
    button.disabled = true;
    problem.textContent = "";
    playerName.value = name.value.trim();
    try {
      await act(name.value.trim());
    } catch (error) {
      if (!(error instanceof ServerProblem)) console.error(error);
      problem.textContent = error instanceof ServerProblem ? error.message : "Something went wrong. Please try again.";
    }
    button.disabled = false;
  };
}

function showLengths(form: HTMLFormElement, type: "radio" | "checkbox", chosen: MatchLength[]): void {
  form.querySelector(".chips")!.replaceChildren(...MATCH_LENGTHS.map((choice) => {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), { type, name: "length", value: String(choice), checked: chosen.includes(choice) });
    label.append(input, Object.assign(document.createElement("span"), { textContent: String(choice) }));
    return label;
  }));
}

/** Asks how to play a stranger. */
export function askForOpponent(problem: string, search: (lengths: MatchLength[]) => void): void {
  const form = open("new-search") as HTMLFormElement;
  showLengths(form, "checkbox", wantedLengths.load());
  const chosen = () => MATCH_LENGTHS.filter((length) => new FormData(form).getAll("length").includes(String(length)));
  // The last one stays, because there has to be something to play.
  form.onchange = ({ target }) => { if (chosen().length === 0) (target as HTMLInputElement).checked = true; };
  form.querySelector(".clock-help")!.textContent = `There's a clock: ${FREE_SECONDS} free seconds a turn, then your own ${MINUTES_PER_POINT} minutes per point.`;
  onSubmit(form, async () => {
    wantedLengths.save(chosen());
    await server.makeSurePlayerExists();
    search(chosen());
  });
  form.querySelector(".problem")!.textContent = problem;
}

/** The search, while it goes on. @param goOn What the player does in the meantime. */
export function showSearch(news: string, label: string, goOn: () => void, stop: () => void): void {
  const part = open("searching");
  part.querySelector(".status")!.textContent = news;
  const [play, end] = part.querySelectorAll("button");
  play.textContent = label;
  play.onclick = () => { feel.click(); goOn(); };
  end.onclick = () => { feel.click(); stop(); };
}

export const isShowingSearch = () => dialog.open && !find("searching").hidden;

/** Asks how to play, and makes the match. */
export function askForInvite(length: MatchLength | undefined, done: (seat: SeatGrant) => void): void {
  const form = open("new-invite") as HTMLFormElement;
  const wanted = length ?? MATCH_LENGTHS.find((known) => String(known) === localStorage.getItem(LENGTH_KEY)) ?? 3;
  showLengths(form, "radio", [wanted]);
  const color = form.elements.namedItem("color") as RadioNodeList;
  color.value = localStorage.getItem(COLOR_KEY) ?? "random";
  const clock = form.elements.namedItem("clock") as HTMLInputElement;
  clock.checked = localStorage.getItem(CLOCK_KEY) === "on";
  form.querySelector("small")!.textContent = `${FREE_SECONDS} free seconds a turn, then your own ${MINUTES_PER_POINT} minutes per point`;
  onSubmit(form, async (name) => {
    const chosen = Number(new FormData(form).get("length")) as MatchLength;
    localStorage.setItem(LENGTH_KEY, String(chosen));
    localStorage.setItem(COLOR_KEY, color.value);
    localStorage.setItem(CLOCK_KEY, clock.checked ? "on" : "off");
    const making = server.createMatch(name, chosen, clock.checked, color.value as ColorChoice);
    void copyLater(making.then(({ roomCode }) => linkTo(roomCode))).then((isCopied) => {
      if (isCopied) find("sending").textContent = "The link is copied. Send it to them.";
    });
    done(await making);
  });
}

/** The link, until somebody has followed it. */
export function showOpenInvite(code: string, status: string, cancel: () => void): void {
  const part = open("open-invite");
  const link = part.querySelector<HTMLInputElement>(".link")!;
  part.querySelector(".code")!.textContent = code;
  part.querySelector(".status")!.textContent = status;
  link.value = linkTo(code);
  link.onclick = () => link.select();
  const button = find("send-link");
  const label = "share" in navigator && matchMedia("(pointer: coarse)").matches ? "Share the link" : "Copy the link";
  button.textContent ||= label;
  button.onclick = async () => {
    feel.click();
    button.textContent = (await share("Play backgammon with me on DoubleCube!", link.value, true)) || label;
    setTimeout(() => { button.textContent = label; }, 2500);
  };
  find("cancel-invite").onclick = cancel;
}

/** Somebody followed a friend's link. */
export function showInvitation(info: MatchInfo, done: (seat: SeatGrant) => void): void {
  const form = open("invitation") as HTMLFormElement;
  form.querySelector("h2")!.textContent = `${info.hostName} invited you to play`;
  form.querySelector("p")!.textContent = `A match to ${points(info.matchLength)}${info.hasClock ? `, with a clock: ${FREE_SECONDS} free seconds a turn, then your own ${info.matchLength * MINUTES_PER_POINT} minutes` : ""}.`;
  onSubmit(form, async (name) => done(await server.joinMatch(info.roomCode, name, info.nextDiceHash)));
}

/** The finished games of a match, for anyone with its link. */
export function showGames(code: string, games: SharedGame[]): void {
  const part = open("shared-games");
  const { whiteName, blackName } = games[0].record;
  part.querySelector("h2")!.textContent = `${whiteName} and ${blackName}`;
  part.querySelector("ol")!.replaceChildren(...games.map(({ number, record }) => {
    const item = document.createElement("li");
    const link = Object.assign(document.createElement("a"), { href: matchAddress(code, number) });
    const winner = record.winner === 0 ? record.whiteName : record.blackName;
    const score = [record.whiteScore, record.blackScore].map((before, side) => Math.min(record.matchLength, before + (record.winner === side ? record.points : 0)));
    link.append(
      Object.assign(document.createElement("b"), { textContent: `Game ${number}: ${winner} won ${points(record.points)}` }),
      Object.assign(document.createElement("small"), { textContent: `${record.whiteName} ${score[0]}, ${record.blackName} ${score[1]}, playing to ${record.matchLength}` }),
    );
    item.append(link);
    return item;
  }));
}
