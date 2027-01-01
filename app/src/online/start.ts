import { MATCH_LENGTHS, type SeatGrant } from "../../../server/src/protocol";
import { lengthIn, levelIn } from "../requests";
import { ask, find, wait } from "../screen";
import { SITE } from "../settings";
import { askForInvite, showGames, showInvitation } from "./lobby";
import { openMatch, showEmptyBoard, showForDevice } from "./match";
import { boardAddress, matchAddress } from "./links";
import { startSearchPage } from "./search";
import { searchNotes } from "./search-notes";
import { server, ServerProblem } from "./server";

/** How long the server may take to begin a match against the computer, before this device plays it alone. */
const PATIENCE_MS = 5000;

/**
 * Begins a match against the computer on the server, which gives it a link. Returns false when that isn't possible, such
 * as without a connection, and then the device can play it alone.
 */
export async function startAgainstComputer(request: URLSearchParams): Promise<boolean> {
  if (!navigator.onLine) return false;
  showEmptyBoard("Computer");
  const level = levelIn(request);
  const grant = await Promise.race([server.createComputerMatch(lengthIn(request), level), wait(PATIENCE_MS)]).catch((error) => {
    if (!(error instanceof ServerProblem)) console.error(error);
  });
  if (!grant) { showForDevice(); return false; }
  history.replaceState(null, "", matchAddress(grant.roomCode));
  openMatch(grant.roomCode, grant.seatToken, level);
  return true;
}

/** Opens what a link such as /j/ABCD2345 leads to, or without one makes a new link for a friend, or looks for a stranger. */
export async function start(request: URLSearchParams, link: { code: string; number: number } | null): Promise<void> {
  const menu = find<HTMLDialogElement>("options");
  if (link?.number) return replay(link, request);
  const isSearch = request.get("mode") === "opponent" && !link;
  showEmptyBoard(isSearch ? "Your opponent" : "Your friend");
  const openMenu = () => menu.showModal();
  find("menu").addEventListener("click", openMenu);
  if (isSearch) return startSearchPage();
  const open = (code: string, token: string | null) => { find("menu").removeEventListener("click", openMenu); openMatch(code, token); };

  const takeSeat = ({ roomCode, seatToken }: SeatGrant) => {
    // So that loading the page again comes back to the match, and so does the browser's history.
    history.replaceState(null, "", matchAddress(roomCode));
    open(roomCode, seatToken);
  };
  if (!link) return askForInvite(MATCH_LENGTHS.find((length) => String(length) === request.get("length")), takeSeat);

  const { code } = link;
  try {
    // Following the link to your own match just brings you back to it.
    const mine = (await server.matches().catch(() => [])).find((match) => match.roomCode === code && match.status !== "closed");
    if (mine) { find("menu").removeEventListener("click", openMenu); return openMatch(code, mine.seatToken, mine.computerLevel); }

    let problem: unknown;
    const info = await server.matchInfo(code).catch((error) => { problem = error; return null; });
    if (!info || info.isOver) {
      const games = await server.gamesIn(code).catch(() => []);
      if (games.length > 0) return showGames(code, games);
    }
    if (!info) throw problem;
    if (info.isOpen) return showInvitation(info, takeSeat);
    const { computerLevel } = info;
    ask(`${info.hostName} is playing ${computerLevel ? `the computer, level ${computerLevel}` : info.guestName}`, `A match to ${info.matchLength}. ${computerLevel ? "You" : "Both seats are taken, but you"} can watch.`, [
      { label: "Watch", act: () => open(code, null) },
      { label: "Home page", act: () => location.assign(`${SITE}/`) },
    ]);
  } catch (error) {
    // A stranger can turn the match down before this page has opened it.
    const isGone = error instanceof ServerProblem && error.code !== null;
    if (isGone && searchNotes.goOn(code, "Your opponent didn't want to play right now. We're looking for someone else.")) return location.assign(boardAddress("?mode=opponent"));
    fail(error, "This match didn't open");
  }
}

async function replay({ code, number }: { code: string; number: number }, request: URLSearchParams): Promise<void> {
  try {
    const { record, color } = await server.game(code, number);
    (await import("../analyze")).startShared(record, color ?? null, code, request);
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
