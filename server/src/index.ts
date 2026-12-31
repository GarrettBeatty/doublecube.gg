import http from "node:http";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { parseClientMessage } from "./protocol.js";
import { RoomManager } from "./rooms.js";

export interface AppServer {
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
}

export function createAppServer(): AppServer {
  const corsOrigin = process.env.CORS_ORIGIN || "*";
  const roomManager = new RoomManager();
  const wss = new WebSocketServer({ noServer: true });

  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", corsOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET" && url.pathname === "/health") {
      const payload = JSON.stringify({
        status: "ok",
        rooms: roomManager.getRoomCount(),
        waitingPlayers: roomManager.getWaitingPlayerCount(),
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(payload);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (url.pathname !== "/ws" && url.pathname !== "/") {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  });

  wss.on("connection", (ws: WebSocket) => {
    ws.on("message", (data) => {
      const raw = typeof data === "string" ? data : data.toString("utf8");
      const message = parseClientMessage(raw);
      if (!message) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: "error",
              code: "INVALID_MESSAGE",
              message: "Malformed or unsupported message payload.",
            }),
          );
        }
        return;
      }

      roomManager.handleMessage(ws, message);
    });

    ws.on("close", () => {
      roomManager.handleDisconnect(ws);
    });

    ws.on("error", () => {
      roomManager.handleDisconnect(ws);
    });
  });

  return { server, wss, roomManager };
}

const isEntrypoint =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntrypoint) {
  const port = Number(process.env.PORT) || 8080;
  const { server } = createAppServer();

  server.listen(port, () => {
    console.log(`OpenBackgammon server listening on http://0.0.0.0:${port} (ws: /ws, /)`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
