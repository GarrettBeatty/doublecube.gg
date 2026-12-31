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
    if (location.search) history.replaceState(null, "", location.pathname);
  }
});
