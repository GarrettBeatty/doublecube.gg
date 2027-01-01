// Google Analytics for Firebase in browsers. The new game calls this from app/src/statistics.ts, and the Unity game, whose
// Firebase package doesn't support browsers, through Analytics.jslib. Nothing is loaded from Google, and nothing is sent, until the player agrees.
// prepare.mjs puts this file on the pages of both games only when there is a firebase.config.json.
(() => {
  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
  let loading = null;
  let isEnabled = false;
  let hasStarted = false;

  // One answer for both games, "yes" or "no". The new one also asks and stores it itself.
  const ANSWER_KEY = "doublecube.statistics";
  const answer = {
    get() { try { return localStorage.getItem(ANSWER_KEY); } catch { return null; } },
    set(value) { try { localStorage.setItem(ANSWER_KEY, value); } catch {} },
  };

  /**
   * Queued before Firebase starts, so that it applies to everything Google's script sends. The script ignores these in
   * Firebase's configuration, and sends its first page view before Firebase's own setDefaultEventParameters applies.
   */
  function gtag() {
    window.dataLayer ??= [];
    window.dataLayer.push(arguments);
  }

  async function load() {
    const [{ initializeApp }, analytics] = await Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-analytics.js")]);
    if (!(await analytics.isSupported())) return null;
    analytics.setConsent({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    gtag("set", {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      // An invite's address holds its code, which lets anyone take the seat, so the real address mustn't be sent.
      page_location: location.origin + (location.pathname === "/board" ? "/board" : "/play"),
      page_referrer: document.referrer && new URL(document.referrer).origin,
    });
    const instance = analytics.initializeAnalytics(initializeApp(window.doubleCubeFirebaseConfig));
    return { analytics, instance };
  }

  /** Statistics are never worth bothering a player about, so problems such as a blocked download are ignored. */
  function use(action) {
    loading?.then((loaded) => loaded && action(loaded)).catch(() => {});
  }

  window.doubleCubeAnalytics = {
    setEnabled(enabled) {
      // The Unity game starts with the answer it knows, which may be older than the one given in the new game. Only what
      // comes after that is the player's doing.
      if (hasStarted || (enabled && answer.get() === null)) answer.set(enabled ? "yes" : "no");
      hasStarted = true;
      isEnabled = enabled && answer.get() !== "no";
      if (isEnabled) loading ??= load();
      use(({ analytics, instance }) => analytics.setAnalyticsCollectionEnabled(instance, isEnabled));
    },
    log(name, parameters) {
      if (isEnabled) use(({ analytics, instance }) => isEnabled && analytics.logEvent(instance, name, parameters));
    },
  };
})();
