mergeInto(LibraryManager.library, {
  OB_WS_Connect: function (urlPtr, gameObjectNamePtr) {
    var url = UTF8ToString(urlPtr);
    var goName = gameObjectNamePtr ? UTF8ToString(gameObjectNamePtr) : "BackgammonNetClient";
    if (!goName) {
      goName = "BackgammonNetClient";
    }

    if (typeof window === "undefined") {
      return;
    }

    if (window.__obWebSocket) {
      try {
        window.__obWebSocket.onopen = null;
        window.__obWebSocket.onmessage = null;
        window.__obWebSocket.onclose = null;
        window.__obWebSocket.onerror = null;
        window.__obWebSocket.close();
      } catch (e) {
        // Ignore close errors on stale socket
      }
      window.__obWebSocket = null;
    }

    try {
      var ws = new WebSocket(url);
      window.__obWebSocket = ws;

      ws.onopen = function () {
        if (window.__obWebSocket !== ws) return;
        SendMessage(goName, "OnWebGLOpen", "");
      };

      ws.onmessage = function (evt) {
        if (window.__obWebSocket !== ws) return;
        if (typeof evt.data === "string") {
          SendMessage(goName, "OnWebGLMessage", evt.data);
        }
      };

      ws.onclose = function (evt) {
        // Closing a replaced or deliberately closed socket is not news.
        if (window.__obWebSocket !== ws) return;
        window.__obWebSocket = null;
        var reason = (evt && evt.reason) ? evt.reason : ("code:" + (evt ? evt.code : 0));
        SendMessage(goName, "OnWebGLClose", reason);
      };

      ws.onerror = function () {
        if (window.__obWebSocket !== ws) return;
        SendMessage(goName, "OnWebGLError", "WebSocket connection error");
      };
    } catch (err) {
      var msg = (err && err.message) ? err.message : String(err);
      SendMessage(goName, "OnWebGLError", msg);
    }
  },

  OB_WS_Send: function (msgPtr) {
    if (typeof window === "undefined" || !window.__obWebSocket) {
      return;
    }
    var ws = window.__obWebSocket;
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      var msg = UTF8ToString(msgPtr);
      ws.send(msg);
    } catch (err) {
      // Ignore transient send errors; onerror/onclose will notify Unity
    }
  },

  OB_WS_Close: function () {
    if (typeof window === "undefined" || !window.__obWebSocket) {
      return;
    }
    var ws = window.__obWebSocket;
    window.__obWebSocket = null;
    try {
      ws.close(1000, "Client closed");
    } catch (err) {
      // Ignore close errors
    }
  }
});
