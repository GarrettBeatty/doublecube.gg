// Tells our own server when the game crashes or logs an error, also while it loads. prepare.mjs puts this on the game's
// page, before everything that could fail. The server takes out whatever could identify someone (server/src/crashes.ts).
(() => {
  const MAX_REPORTS = 5; // For each time the page is opened
  const { version } = document.currentScript.dataset;
  const sent = new Set();
  let isLeaving = false;

  /** Cuts at a space, so that no half of an address or code is left over that the server wouldn't recognize. */
  const shorten = (text, length) => (text.length <= length ? text : text.slice(0, length).replace(/\S*$/, ""));
  // The page's address can hold an invite code.
  const withoutQueries = (text) => text.replace(/(:\/\/[^\s?#()]*)[?#][^\s:()]*/g, "$1");

  function report(message, stack) {
    message = withoutQueries(String(message)).trim();
    stack = withoutQueries(String(stack ?? ""));
    // Browser extensions run in the page too, and closing the page breaks off its downloads.
    if (!message || isLeaving || stack.includes("-extension://")) return;
    const key = message.replace(/^Uncaught /, "");
    if (sent.has(key) || sent.size >= MAX_REPORTS) return;
    sent.add(key);
    // Unity's page has a loading screen, and the new game's page shows its board at once.
    const screen = document.getElementById("loading");
    const isLoading = screen ? screen.hidden !== true : !document.getElementById("board");
    const body = JSON.stringify({ message: shorten(message, 400), stack: shorten(stack, 2000), version, isLoading });
    fetch("/api/crashes", { method: "POST", body, keepalive: true }).catch(() => {});
  }

  function reportValue(value) {
    if (value instanceof Error) {
      const title = `${value.name}: ${value.message}`;
      return report(title, value.stack?.replace(title, "")); // Chrome repeats it there.
    }
    // Unity logs the message and the places in the code as one text.
    const [message, ...places] = String(value).trim().split("\n");
    report(message, places.join("\n"));
  }

  addEventListener("pagehide", () => (isLeaving = true));
  addEventListener("pageshow", () => (isLeaving = false));
  addEventListener("unhandledrejection", (event) => reportValue(event.reason));
  addEventListener(
    "error",
    (event) => {
      if (event.target instanceof HTMLScriptElement) {
        const { origin, pathname } = new URL(event.target.src);
        if (origin === location.origin) report(`Couldn't load ${pathname.split("/").pop()}`);
      } else if (event.error) {
        reportValue(event.error);
      } else if (event.filename?.startsWith(location.origin)) {
        report(event.message, `${event.filename}:${event.lineno}:${event.colno}`);
      }
    },
    true, // A script that can't be loaded tells nobody else.
  );

  // Where Unity reports errors in the game's own code, and the page that the game couldn't start
  const log = console.error;
  console.error = (...values) => {
    log.apply(console, values);
    try {
      reportValue(values.find((value) => value instanceof Error) ?? values.join(" "));
    } catch {
      // Reporting an error must never cause another one.
    }
  };
})();
