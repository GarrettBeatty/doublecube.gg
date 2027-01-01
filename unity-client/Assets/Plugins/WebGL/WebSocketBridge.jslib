mergeInto(LibraryManager.library, {
  OB_WS_Connect: function (urlPtr, gameObjectNamePtr) {
    var url = UTF8ToString(urlPtr);
    var goName = gameObjectNamePtr ? UTF8ToString(gameObjectNamePtr) : "MatchSocket";

    if (typeof window === "undefined") {
      return;
    }

    // One socket for each game object that asks for one
    var sockets = window.__obWebSockets = window.__obWebSockets || {};
    var old = sockets[goName];
    if (old) {
      delete sockets[goName];
      try {
        old.close();
      } catch (e) {
        // Ignore close errors on stale socket
      }
    }

    try {
      var ws = new WebSocket(url);
      sockets[goName] = ws;

      ws.onopen = function () {
        if (sockets[goName] !== ws) return;
        SendMessage(goName, "OnWebGLOpen", "");
      };

      ws.onmessage = function (evt) {
        if (sockets[goName] !== ws) return;
        if (typeof evt.data === "string") {
          SendMessage(goName, "OnWebGLMessage", evt.data);
        }
      };

      ws.onclose = function (evt) {
        // Closing a replaced or deliberately closed socket is not news.
        if (sockets[goName] !== ws) return;
        delete sockets[goName];
        var reason = (evt && evt.reason) ? evt.reason : ("code:" + (evt ? evt.code : 0));
        SendMessage(goName, "OnWebGLClose", reason);
      };

      ws.onerror = function () {
        if (sockets[goName] !== ws) return;
        SendMessage(goName, "OnWebGLError", "WebSocket connection error");
      };
    } catch (err) {
      var msg = (err && err.message) ? err.message : String(err);
      SendMessage(goName, "OnWebGLError", msg);
    }
  },

  OB_WS_Send: function (gameObjectNamePtr, msgPtr) {
    var ws = typeof window !== "undefined" && window.__obWebSockets && window.__obWebSockets[UTF8ToString(gameObjectNamePtr)];
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      ws.send(UTF8ToString(msgPtr));
    } catch (err) {
      // Ignore transient send errors; onerror/onclose will notify Unity
    }
  },

  OB_WS_Close: function (gameObjectNamePtr) {
    var goName = UTF8ToString(gameObjectNamePtr);
    var ws = typeof window !== "undefined" && window.__obWebSockets && window.__obWebSockets[goName];
    if (!ws) {
      return;
    }
    delete window.__obWebSockets[goName];
    try {
      ws.close(1000, "Client closed");
    } catch (err) {
      // Ignore close errors
    }
  }
});
