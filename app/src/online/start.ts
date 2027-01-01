import { Capacitor } from "@capacitor/core";
import { MATCH_LENGTHS, type SeatGrant } from "../../../server/src/protocol";
import { ask, find } from "../screen";
import { SITE } from "../settings";
import { askForInvite, showGames, showInvitation } from "./lobby";
import { openMatch, showEmptyBoard } from "./match";
import { server, ServerProblem } from "./server";

/** Opens what a link such as /j/ABCD2345 leads to, or without one makes a new link for a friend. */
export async function start(request: URLSearchParams, link: { code: string; number: number } | null): Promise<void> {
  const menu = find<HTMLDialogElement>("options");
  if (link?.number) return replay(link, request);
  showEmptyBoard();
  const openMenu = () => menu.showModal();
  find("menu").addEventListener("click", openMenu);
  const open = (code: string, token: string | null) => { find("menu").removeEventListener("click", openMenu); openMatch(code, token); };

  const takeSeat = ({ roomCode, seatToken }: SeatGrant) => {
    // So that loading the page again comes back to the match, and so does the browser's history.
    if (!Capacitor.isNativePlatform()) history.replaceState(null, "", `/j/${roomCode}`);
    open(roomCode, seatToken);
  };
  if (!link) return askForInvite(MATCH_LENGTHS.find((length) => String(length) === request.get("length")), takeSeat);

  const { code } = link;
  try {
    // Following the link to your own match just brings you back to it.
    const mine = (await server.matches().catch(() => [])).find((match) => match.roomCode === code && match.status !== "closed");
    if (mine) return open(code, mine.seatToken);

    let problem: unknown;
    const info = await server.matchInfo(code).catch((error) => { problem = error; return null; });
    if (!info || info.isOver) {
      const games = await server.gamesIn(code).catch(() => []);
      if (games.length > 0) return showGames(code, games);
    }
    if (!info) throw problem;
    if (info.isOpen) return showInvitation(info, takeSeat);
    ask(`${info.hostName} is playing ${info.guestName}`, `A match to ${info.matchLength}. Both seats are taken, but you can watch.`, [
      { label: "Watch", act: () => open(code, null) },
      { label: "Home page", act: () => location.assign(`${SITE}/`) },
    ]);
  } catch (error) {
    fail(error, "This match didn't open");
  }
}

async function replay({ code, number }: { code: string; number: number }, request: URLSearchParams): Promise<void> {
  try {
    const { record, color } = await server.game(code, number);
    (await import("../replay")).startShared(record, color ?? null, code, request);
  } catch (error) {
    fail(error, "This game didn't open");
  }
}

function fail(error: unknown, title: string): void {
  if (!(error instanceof ServerProblem)) console.error(error);
  ask(title, error instanceof ServerProblem ? error.message : "Something went wrong.", [
    { label: "Try again", act: () => location.reload() },
    { label: "Home page", act: () => location.assign(`${SITE}/`) },
  ]);
}
