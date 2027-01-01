mergeInto(LibraryManager.library, {
  OB_CanShare: function () {
    // Desktop browsers have share sheets too, but copying a link is what people expect there.
    return navigator.share && window.matchMedia("(pointer: coarse)").matches ? 1 : 0;
  },

  OB_Share: function (textPtr, urlPtr) {
    // Closing the share sheet without choosing anything counts as an error.
    navigator.share({ text: UTF8ToString(textPtr), url: UTF8ToString(urlPtr) }).catch(function () {});
  },

  OB_CopyText: function (textPtr) {
    var text = UTF8ToString(textPtr);
    var showInstead = function () {
      window.prompt("Copy this link:", text);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(showInstead);
    else showInstead();
  },

  OB_ShowHomeUrl: function () {
    var home = window.doubleCubeHome || location.pathname;
    if (location.search || location.hash || location.pathname !== home) history.replaceState(null, "", home);
  },

  OB_ShowMatchUrl: function (pathPtr) {
    history.replaceState(null, "", "/j/" + UTF8ToString(pathPtr));
  },

  // The website can't read the game's saves, so the game leaves it a text.
  OB_TellHomePage: function (keyPtr, textPtr) {
    try {
      localStorage.setItem("doublecube." + UTF8ToString(keyPtr), UTF8ToString(textPtr));
    } catch (e) {
      // Without storage, the website just doesn't mention it. An old text would be wrong, and the game reads some back.
      try { localStorage.removeItem("doublecube." + UTF8ToString(keyPtr)); } catch (e) {}
    }
  },

  // Null when nobody has left anything there.
  OB_ReadFromWebsite__deps: ["$stringToNewUTF8"],
  OB_ReadFromWebsite: function (keyPtr) {
    try {
      var text = localStorage.getItem("doublecube." + UTF8ToString(keyPtr));
      return text === null ? 0 : stringToNewUTF8(text);
    } catch (e) {
      return 0;
    }
  },

  OB_CameFromGames: function () {
    try {
      var from = new URL(document.referrer);
      return from.origin === location.origin && /^\/games(\.html)?$/.test(from.pathname) ? 1 : 0;
    } catch (e) {
      return 0; // Opened directly
    }
  },

  OB_Open__deps: ["$FS"],
  OB_Open: function (urlPtr) {
    var url = UTF8ToString(urlPtr);
    var hasLeft = false;
    var leave = function () {
      if (!hasLeft) location.assign(url);
      hasLeft = true;
    };
    // Saves are written in the background, and leaving too soon would lose the last ones.
    setTimeout(leave, 1000);
    FS.syncfs(false, leave);
  }
});
