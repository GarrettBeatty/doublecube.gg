// For every page of the website: what the game has left in this browser, and the server's answers for its player.

// Storage can be switched off, and then the page just doesn't remember.
const storage = {
  get(key) { try { return localStorage.getItem("doublecube." + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem("doublecube." + key, value); } catch {} },
};

/** What the game wrote as JSON, or null. */
function stored(key) {
  try { return JSON.parse(storage.get(key) || "null"); } catch { return null; }
}

/** Asks the server as the player of this browser. Null when nobody here has played online, or the player is gone. */
async function askAsPlayer(path) {
  const player = stored("player");
  if (!player?.playerId || !player.secret) return null;
  const response = await fetch("/api/" + path, { headers: { Authorization: `Bearer ${player.playerId}.${player.secret}` } });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.message ?? "The server didn't answer.");
  return response.json();
}

const waitsForYou = (match) => match.status === "playing" && match.isYourTurn;

// How many matches wait for this player, at My games. Also runs when the browser brings a page back from its memory.
addEventListener("pageshow", () => {
  const badge = document.getElementById("waiting");
  if (!badge) return;
  askAsPlayer("matches").then((list) => {
    const waiting = list?.matches.filter(waitsForYou).length ?? 0;
    badge.hidden = waiting === 0;
    badge.textContent = waiting;
    badge.setAttribute("aria-label", `${waiting} waiting for your move`);
  }).catch(() => {});
});
