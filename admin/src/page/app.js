// Names come from strangers. Everything is put on the page with textContent, and never as HTML.
const $ = (id) => document.getElementById(id);
const COLORS = ["White", "Black"];
const WINS = { 1: "single game", 2: "gammon", 3: "backgammon" };

/** Goes up when the site is switched, so that late answers about the other one are dropped. */
let visit = 0;

async function ask(question, body = {}) {
  const current = visit;
  const response = await fetch(`/api/${question}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ place: $("place").value, ...body }),
    redirect: "manual",
  });
  // Access answers with a way to its sign-in page once the session is over.
  if (response.type === "opaqueredirect" || response.status === 403) throw new Error("You are signed out. Reload the page to sign in again.");
  const answer = await response.json().catch(() => ({ error: `The dashboard answered ${response.status}.` }));
  if (!response.ok) throw new Error(answer.error);
  if (current !== visit) throw new Dropped();
  return answer;
}

class Dropped extends Error {}

/** Runs something that can fail, and says so at the top of the page. */
async function attempt(action, area) {
  area?.classList.add("loading");
  try {
    await action();
    return true;
  } catch (error) {
    if (!(error instanceof Dropped)) show(error.message);
    return false;
  } finally {
    area?.classList.remove("loading");
  }
}

function show(problem) {
  $("problem").textContent = problem;
  $("problem").hidden = !problem;
  if (problem) $("problem").scrollIntoView({ block: "nearest" });
}

// ------------------------------------------------------------------
// Building the page
// ------------------------------------------------------------------

/** Children that are strings become plain text. */
function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

/** A name can be written from right to left, which shouldn't turn the words around it. */
const nameOf = (name) => element("bdi", {}, name);
const button = (text, onclick, className = "") => element("button", { type: "button", className, onclick }, text);
const time = (seconds) => new Date(seconds * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const dayName = (day) => new Date(day * 86_400_000).toLocaleDateString([], { timeZone: "UTC", month: "short", day: "numeric" });

function table(headings, rows, className = "cards") {
  const cells = (row) =>
    row.map((cell, i) => {
      const td = element("td", {}, ...[cell].flat());
      td.dataset.label = headings[i];
      return td;
    });
  return element(
    "table",
    { className },
    element("thead", {}, element("tr", {}, ...headings.map((heading) => element("th", { scope: "col" }, heading)))),
    element("tbody", {}, ...rows.map((row) => element("tr", {}, ...cells(row)))),
  );
}

// ------------------------------------------------------------------
// Overview
// ------------------------------------------------------------------

async function loadOverview() {
  const { playersOnline, days, games } = await ask("overview");
  $("online").textContent = playersOnline;
  $("today").textContent = days.at(-1).games;
  $("month").textContent = days.reduce((sum, { games }) => sum + games, 0);
  drawDays(days);
  if (!$("text").value.trim()) showGames(games, "The latest 20.");
}

function drawDays(days) {
  const most = Math.max(1, ...days.map(({ games }) => games));
  const label = ({ day, games }) => `${games} ${games === 1 ? "game" : "games"}, ${dayName(day)}`;
  $("chart").replaceChildren(
    ...days.map((day) => {
      const bar = element("i");
      bar.style.height = day.games === 0 ? "0" : `${Math.max(3, (day.games / most) * 100)}%`;
      const column = element("div", { className: "day" }, bar);
      column.onpointerenter = () => {
        const { left, width, top } = column.getBoundingClientRect();
        $("tooltip").textContent = label(day);
        $("tooltip").hidden = false;
        const half = $("tooltip").offsetWidth / 2 + 4;
        $("tooltip").style.left = `${Math.min(innerWidth - half, Math.max(half, left + width / 2))}px`;
        $("tooltip").style.top = `${top}px`;
      };
      column.onpointerleave = () => ($("tooltip").hidden = true);
      return column;
    }),
  );
  $("days").replaceChildren(table(["Day (UTC)", "Games"], days.toReversed().map(({ day, games }) => [dayName(day), String(games)]), ""));
}

async function loadHealth() {
  const { address, isUp, problem, milliseconds } = await ask("health");
  $("health").textContent = isUp ? "✓ Works" : "✗ Problem";
  $("health-details").textContent = isUp ? `${new URL(address).host} answered in ${milliseconds} ms` : problem;
}

// ------------------------------------------------------------------
// Finished games
// ------------------------------------------------------------------

function showGames(games, note) {
  $("games-note").textContent = note;
  const player = (game, color) => {
    const name = game[`${color}Name`];
    const id = game[`${color}Id`];
    const won = (game.winner === 0) === (color === "white");
    return element(
      "div",
      {},
      id ? button(name || "(no name)", () => search(id), "link") : nameOf(name || "(no name)"),
      won ? " won " : " ",
      button("Rename", () => replaceStored(name, id ? { playerId: id } : { matchId: game.matchId }), "link"),
    );
  };
  const rows = games.map((game) => [
    time(game.finishedAt),
    [player(game, "white"), player(game, "black")],
    `${COLORS[game.winner]} won a ${WINS[game.winType]}, ${game.points} ${game.points === 1 ? "point" : "points"}`,
    `Match to ${game.matchLength}, ${game.events} steps`,
  ]);
  $("games").replaceChildren(rows.length > 0 ? table(["Finished", "White, black", "Result", "Length"], rows) : element("p", { className: "muted" }, "None."));
}

async function search(text) {
  $("text").value = text;
  show("");
  await attempt(async () => {
    if (!text.trim()) return loadOverview();
    const { playerId, games, total } = await ask("search", { text });
    const note = playerId
      ? `Player ${playerId} has finished ${total} ${total === 1 ? "game" : "games"}.`
      : "Games with this name. Choose a name to see all games of that player.";
    showGames(games, games.length === 50 ? `${note} The latest 50 are shown.` : note);
  }, $("games"));
}

// ------------------------------------------------------------------
// A match
// ------------------------------------------------------------------

async function lookUp(code) {
  show("");
  $("match").replaceChildren();
  await attempt(async () => showMatch(await ask("match", { code })), $("match"));
}

function showMatch(match) {
  const states = { waiting: "Waiting for someone to join", playing: "Being played", finished: "Played to the end, a rematch is possible", closed: "Closed" };
  const phases = { roll: "to roll", move: "to move", double_response: "offered a double", game_over: "" };
  const facts = [
    states[match.status] + (match.leftBy ? `, because ${match.leftBy} left` : ""),
    `Match to ${match.matchLength}, game ${match.gameNumber}`,
    ...(match.turn && phases[match.phase] && match.status !== "closed" ? [`${match.turn === "white" ? "White" : "Black"} ${phases[match.phase]}, cube at ${match.cube}`] : []),
    `Last change ${time(match.updatedAt)}. ${match.status === "closed" ? "Forgotten" : "Closes by itself"} ${time(match.expiresAt)}.`,
  ];
  const rows = match.players.map((player) => [
    nameOf(player.name),
    player.color === "white" ? "White" : "Black",
    String(player.score),
    player.isHere ? "Connected" : "Away",
    player.playerId ? button("Their games", () => search(player.playerId), "link") : "",
    button("Rename", () => replaceInMatch(match.code, player.name), "link"),
  ]);
  const close = button("Close this match", () => closeMatch(match), "danger");
  close.disabled = match.status === "closed";
  $("match").replaceChildren(
    element("h3", {}, match.code),
    ...facts.map((fact) => element("div", {}, fact)),
    table(["Name", "Color", "Score", "Here", "", ""], rows),
    element("p", {}, close),
  );
}

// ------------------------------------------------------------------
// Changing things
// ------------------------------------------------------------------

/** Returns null when cancelled, and otherwise the new name, if there was a field for one. */
function confirmFirst({ title, text, action, asksName = false }) {
  const dialog = $("dialog");
  $("dialog-title").textContent = title;
  $("dialog-text").textContent = `${$("place").value === "live" ? "On the live site. " : "On staging. "}${text}`;
  $("dialog-ok").textContent = action;
  $("dialog-name").hidden = !asksName;
  $("new-name").required = asksName;
  $("new-name").value = "Player";
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.onclose = () => resolve(dialog.returnValue === "ok" ? $("new-name").value : null);
  });
}

async function closeMatch({ code, players }) {
  const answer = await confirmFirst({
    title: `Close match ${code}?`,
    text: `It ends at once for ${players.map(({ name }) => name).join(" and ")}, without a winner. This can't be undone.`,
    action: "Close the match",
  });
  if (answer === null) return;
  show("");
  await attempt(async () => void (await ask("close-match", { code })));
  await Promise.all([refreshMatch(code), loadLog()]);
}

async function replaceInMatch(code, from) {
  const to = await confirmFirst({
    title: `Replace the name “${from}”?`,
    text: `In match ${code} and its finished games. The players see it at once. The log keeps the old name.`,
    action: "Replace the name",
    asksName: true,
  });
  if (to === null) return;
  show("");
  await attempt(async () => void (await ask("replace-name", { code, from, to })));
  await Promise.all([refreshMatch(code), loadLog()]);
}

async function replaceStored(from, whose) {
  const to = await confirmFirst({
    title: `Replace the name “${from}”?`,
    text: `${whose.playerId ? "In all stored games where this player used it" : "In all stored games of this match"}. To change a match that is still going on, look it up by its code. The log keeps the old name.`,
    action: "Replace the name",
    asksName: true,
  });
  if (to === null) return;
  show("");
  const isDone = await attempt(async () => {
    const { isMore } = await ask("replace-name", { ...whose, from, to });
    if (isMore) show("There are more games with this name. Replace it once more.");
  });
  const problem = $("problem").textContent;
  // Searching for the old name would now come up empty.
  await search(isDone && whose.playerId ? whose.playerId : $("text").value);
  show(problem);
  await attempt(loadLog);
}

const refreshMatch = (code) => attempt(async () => showMatch(await ask("match", { code })), $("match"));

async function loadLog() {
  const { entries } = await ask("log");
  const rows = entries.map(({ at, action, target, outcome, details }) => [
    time(at),
    action,
    element("code", {}, target),
    outcome,
    element("details", {}, element("summary", {}, "Details"), element("code", {}, details)),
  ]);
  $("log").replaceChildren(rows.length > 0 ? table(["Time", "Action", "Target", "Outcome", ""], rows) : element("p", { className: "muted" }, "Nothing yet."));
}

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------

function loadAll() {
  show("");
  $("health").textContent = "…";
  $("health-details").textContent = "";
  const text = $("text").value;
  return Promise.all([
    attempt(loadOverview, $("overview")),
    attempt(loadHealth),
    attempt(loadLog, $("log")),
    ...(text.trim() ? [search(text)] : []),
  ]);
}

$("dialog-cancel").onclick = () => $("dialog").close();
$("refresh").onclick = loadAll;
$("place").onchange = () => {
  visit++;
  const isStaging = $("place").value === "staging";
  $("banner").hidden = !isStaging;
  $("errors").href = $("errors").href.replace(/view\/[\w-]+/, `view/${isStaging ? "doublecube-staging" : "doublecube"}`);
  $("text").value = "";
  for (const id of ["match", "games", "games-note", "log", "chart", "days"]) $(id).replaceChildren();
  for (const id of ["online", "today", "month"]) $(id).textContent = "–";
  loadAll();
};
$("match-form").onsubmit = (event) => {
  event.preventDefault();
  lookUp($("code").value);
};
$("search-form").onsubmit = (event) => {
  event.preventDefault();
  search($("text").value);
};
$("place").value = "live";
loadAll();
