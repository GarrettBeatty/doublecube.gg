mergeInto(LibraryManager.library, {
  // The page has this only where analytics are set up; see site/analytics.js.
  OB_Analytics_IsAvailable: function () {
    return window.doubleCubeAnalytics ? 1 : 0;
  },

  OB_Analytics_SetEnabled: function (enabled) {
    if (window.doubleCubeAnalytics) window.doubleCubeAnalytics.setEnabled(!!enabled);
  },

  OB_Analytics_Log: function (namePtr, parametersPtr) {
    if (window.doubleCubeAnalytics) window.doubleCubeAnalytics.log(UTF8ToString(namePtr), JSON.parse(UTF8ToString(parametersPtr)));
  }
});
