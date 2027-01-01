import type { MatchSummary } from "../../../server/src/protocol";
import { feel } from "../feel";
import { find } from "../screen";
import { SITE } from "../settings";
import { currentLink, matchAddress } from "./links";
import { newsBetween } from "./news-between";
import { server } from "./server";

const REFRESH_MS = 15_000;
const CHECK_IN_MS = 30_000;
const TOAST_MS = 8_000;

/** Says when a friend joins one of the player's other matches or moves there, and counts this game as open. */
export function followMatches(): void {
  const session = crypto.randomUUID();
  const checkIn = () => void server.checkIn(session).catch(() => {});
  checkIn();
  setInterval(checkIn, CHECK_IN_MS);

  let known: MatchSummary[] | null = null;
  const look = async (): Promise<void> => {
    // Nothing happens by itself in matches against the computer.
    if (document.hidden || known?.every((match) => match.computerLevel)) return;
    const matches = await server.matches();
    const { joined, yourTurn } = newsBetween(known ?? matches, matches, currentLink()?.code);
    known = matches;
    if (joined.length > 0) tell(`${joined[0].opponentName} joined your match.`, matchAddress(joined[0].roomCode));
    else if (yourTurn.length === 1) tell(`It's your turn against ${yourTurn[0].opponentName}.`, matchAddress(yourTurn[0].roomCode));
    else if (yourTurn.length > 1) tell(`It's your turn in ${yourTurn.length} matches.`, `${SITE}/games`);
  };
  void look().catch(() => {});
  setInterval(() => void look().catch(() => {}), REFRESH_MS);
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** A note that goes away by itself. @param address What it is about. */
export function tell(text: string, address?: string): void {
  feel.turn();
  const toast = find("toast");
  toast.replaceChildren(text, ...(address ? [" ", Object.assign(document.createElement("a"), { textContent: "Open", href: address })] : []));
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { toast.hidden = true; }, TOAST_MS);
}
