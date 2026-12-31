// Google Analytics for Firebase in the browser version, whose Unity package doesn't support browsers. The game calls
// this through Analytics.jslib. Nothing is loaded from Google, and nothing is sent, until the player agrees.
// prepare.mjs puts this file on the game's page only when there is a firebase.config.json.
(() => {
  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
  let loading = null;
  let isEnabled = false;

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
      page_location: location.origin + "/play",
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
      isEnabled = enabled;
      if (enabled) loading ??= load();
      use(({ analytics, instance }) => analytics.setAnalyticsCollectionEnabled(instance, isEnabled));
    },
    log(name, parameters) {
      if (isEnabled) use(({ analytics, instance }) => isEnabled && analytics.logEvent(instance, name, parameters));
    },
  };
})();
