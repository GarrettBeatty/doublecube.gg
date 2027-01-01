import type { MatchSummary } from "../../../server/src/protocol";
import { feel } from "../feel";
import { find } from "../screen";
import { readLink } from "./links";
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
    if (document.hidden) return;
    const matches = await server.matches();
    const { joined, yourTurn } = newsBetween(known ?? matches, matches, readLink(location.pathname)?.code);
    known = matches;
    if (joined.length > 0) tell(`${joined[0].opponentName} joined your match.`, joined[0].roomCode);
    else if (yourTurn.length === 1) tell(`It's your turn against ${yourTurn[0].opponentName}.`, yourTurn[0].roomCode);
    else if (yourTurn.length > 1) tell(`It's your turn in ${yourTurn.length} matches.`);
  };
  void look().catch(() => {});
  setInterval(() => void look().catch(() => {}), REFRESH_MS);
}

let timer: ReturnType<typeof setTimeout> | undefined;

function tell(text: string, code?: string): void {
  feel.turn();
  const toast = find("toast");
  const link = Object.assign(document.createElement("a"), { textContent: "Open", href: code ? `/j/${code}` : "/games" });
  toast.replaceChildren(text, " ", link);
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { toast.hidden = true; }, TOAST_MS);
}
