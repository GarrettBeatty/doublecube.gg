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
async function askAsPlayer(path, method = "GET") {
  const player = stored("player");
  if (!player?.playerId || !player.secret) return null;
  const response = await fetch("/api/" + path, { method, headers: { Authorization: `Bearer ${player.playerId}.${player.secret}` } });
  if (response.status === 401) return null;
  return answerOf(response);
}

/** What the server answered, or an error with words for the player. */
async function answerOf(response) {
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) throw new Error(answer?.message ?? "The server didn't answer. Please try again.");
  return answer;
}

/**
 * Makes this browser forget who plays online here, or plays as someone else from now on. The game looks at the same
 * place, also when it is open in another tab.
 */
function changePlayer(player) {
  storage.set("player", player ? JSON.stringify(player) : "");
  if (!player) storage.set("name", "");
}

/** The name other players see, as the server will cut it. */
const cleanName = (name) => [...name.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, 24).join("").trim();

const presence = fetch("/api/presence").then(answerOf);
presence.catch(() => {});

/** The player's results, or null without a player, and whether they can sign in here and have done so. */
async function askForProfile() {
  const [{ signInWith }, profile] = await Promise.all([presence, askAsPlayer("profile")]);
  return { profile, offersSignIn: signInWith?.includes("google") ?? false, isSignedIn: profile?.signedInWith?.length > 0 };
}

// The link at the top right. What it said last shows at once, so that nothing moves when the server has answered.
function showAccount(text) {
  const link = document.getElementById("account");
  if (!link) return;
  link.hidden = !text;
  link.textContent = text;
  link.href = text === "Sign in" ? "/sign-in" : "/profile";
}

/** Only asks for the results where they say whether someone is signed in. */
async function updateAccount() {
  const { signInWith } = await presence;
  const text = !signInWith?.includes("google") ? "" : (await askForProfile()).isSignedIn ? cleanName(storage.get("name") ?? "") || "Profile" : "Sign in";
  storage.set("account", text);
  showAccount(text);
}

showAccount(storage.get("account") ?? "");
addEventListener("pageshow", () => updateAccount().catch(() => {}));

// The computer never has to wait for anyone.
const waitsForYou = (match) => match.status === "playing" && match.isYourTurn && !match.computerLevel;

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

// The settings open on top of the page. They are the game's own, and only load when someone wants them.
const openSettings = async () => (await import("/* SETTINGS */")).openSettings();

document.addEventListener("click", (event) => {
  if (!event.target.closest?.('a[href="/profile#settings"]') || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  openSettings().catch(() => {
    // After a release, a page that was open before it asks for a file that is gone. The profile as it is now has the new one.
    if (location.pathname !== "/profile") return location.assign("/profile#settings");
    history.replaceState(null, "", "#settings");
    location.reload();
  });
});
if (location.hash === "#settings") {
  history.replaceState(null, "", location.pathname);
  openSettings().catch(console.error);
}
