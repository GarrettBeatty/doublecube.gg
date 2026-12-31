// Google Analytics for Firebase in the browser version, whose Unity package doesn't support browsers. The game calls
// this through Analytics.jslib. Nothing is loaded from Google, and nothing is sent, until the player agrees.
// prepare.mjs puts this file on the game's page only when there is a firebase.config.json.
(() => {
  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
  let loading = null;
  let isEnabled = false;

  async function load() {
    const [{ initializeApp }, analytics] = await Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-analytics.js")]);
    if (!(await analytics.isSupported())) return null;
    const instance = analytics.initializeAnalytics(initializeApp(window.doubleCubeFirebaseConfig), {
      config: { allow_google_signals: false, allow_ad_personalization_signals: false },
    });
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
