import { feel } from "../feel";
import { hasUnfinishedMatch } from "../history";
import { find, points } from "../screen";
import { formatTime } from "./clock";
import { MatchConnection } from "./connection";
import { type FoundOpponent, OpponentFinder } from "./finder";
import { boardAddress, matchAddress } from "./links";
import { askForOpponent, closeLobby, isShowingSearch, showSearch } from "./lobby";
import { tell } from "./news";
import { searchNotes } from "./search-notes";
import { currentPlayer, playerName, SERVER } from "./server";

const NEWS = "Play something while you wait.";
const QUIET_NEWS = "Nobody else is looking right now. We'll keep trying while you play.";
/** How long it takes before the game admits that nobody else is looking. */
const QUIET_MS = 20_000;
/** How long an opponent is announced before the match opens. They wait for 30 seconds. */
const COUNTDOWN_MS = 5_000;
const SOCKETS = SERVER.replace(/^http/, "ws");

let finder: OpponentFinder | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
/** On the page for finding an opponent there is no board to go back to. */
let isOwnPage = false;
let wasToldItsQuiet = false;

/** The page for finding an opponent: what to play, or the search that is going on. */
export function startSearchPage(): void {
  isOwnPage = true;
  if (finder) show();
  else ask();
}

function ask(problem = ""): void {
  askForOpponent(problem, (lengths) => {
    searchNotes.save({ lengths, since: Date.now(), seenAt: Date.now() });
    goOnSearching();
    show();
  });
}

/** Goes on with the search that this tab began on an earlier page, if there is one. */
export function goOnSearching(): void {
  const notes = searchNotes.load();
  const player = currentPlayer();
  if (!notes || !player) return searchNotes.clear();
  wasToldItsQuiet = Date.now() - notes.since >= QUIET_MS;
  finder = new OpponentFinder(`${SOCKETS}/ws/queue`, { player, name: playerName.value, lengths: notes.lengths, since: notes.since }, {
    found: announce,
    fail(reason) {
      end();
      if (isOwnPage) ask(reason);
      else { closeLobby(); tell(reason); }
    },
  });
  find("looking").onclick = () => { feel.click(); show(); };
  timer = setInterval(tick, 250);
  tick();
}

/** Playing someone online ends it. */
export function endSearch(): void {
  end();
  searchNotes.clear();
}

function end(): void {
  finder?.stop();
  finder = null;
  clearInterval(timer);
  find("looking").hidden = true;
  searchNotes.clear();
}

function tick(): void {
  const notes = searchNotes.load();
  if (!notes) return end();
  const waited = Date.now() - notes.since;
  searchNotes.save({ ...notes, seenAt: Date.now() });
  const time = formatTime(Math.floor(waited / 1000) * 1000);
  const button = find("looking");
  button.hidden = false;
  button.querySelector("b")!.textContent = time;
  if (isShowingSearch()) find("searching").querySelector(".time")!.textContent = time;
  if (wasToldItsQuiet || waited < QUIET_MS) return;
  wasToldItsQuiet = true;
  if (isShowingSearch()) find("searching").querySelector(".status")!.textContent = QUIET_NEWS;
  else tell(QUIET_NEWS);
}

function show(): void {
  const news = searchNotes.load()?.news ?? (wasToldItsQuiet ? QUIET_NEWS : NEWS);
  showSearch(news, !isOwnPage ? "Back to the board" : hasUnfinishedMatch() ? "Resume your match" : "Play the computer", () => {
    if (!isOwnPage) return closeLobby();
    const [level, length] = ["level", "length"].map((name) => localStorage.getItem(`doublecube.${name}`));
    location.assign(boardAddress(hasUnfinishedMatch() ? "" : `?mode=computer&level=${level ?? 2}&length=${length ?? 3}`));
  }, () => {
    endSearch();
    if (isOwnPage) ask();
    else closeLobby();
  });
  tick();
}

/** Someone is there. The match opens by itself, because they wait for only half a minute. */
function announce(opponent: FoundOpponent): void {
  searchNotes.found(opponent.roomCode);
  end();
  feel.turn();
  const dialog = find<HTMLDialogElement>("found");
  const title = document.title;
  const opensAt = Date.now() + COUNTDOWN_MS;
  const openNow = () => { clearInterval(countdown); location.assign(matchAddress(opponent.roomCode)); };
  const count = () => {
    const left = opensAt - Date.now();
    if (left <= 0) return openNow();
    dialog.querySelector("p")!.textContent = `Your match to ${points(opponent.matchLength)} opens in ${Math.ceil(left / 1000)}...${!isOwnPage ? " What you're doing here is saved." : ""}`;
  };
  const countdown = setInterval(count, 200);
  dialog.querySelector("h2")!.textContent = `Found ${opponent.opponentName}!`;
  // Seen in the browser's tabs by someone who is on another one.
  document.title = `Found ${opponent.opponentName}!`;
  const [open, decline] = dialog.querySelectorAll("button");
  open.onclick = openNow;
  decline.onclick = () => {
    clearInterval(countdown);
    dialog.close();
    document.title = title;
    turnDown(opponent);
    if (isOwnPage) ask();
  };
  count();
  closeLobby();
  dialog.showModal();
}

/** Lets the opponent know at once, so that they can look for someone else. */
function turnDown({ roomCode, seatToken }: FoundOpponent): void {
  const connection = new MatchConnection(`${SOCKETS}/ws/match/${roomCode}`, seatToken, {
    receive: () => {},
    change(isConnected) {
      if (!isConnected) return;
      connection.send({ type: "leave_match" });
      setTimeout(() => connection.close(), 500);
    },
    fail: () => {},
  });
}
