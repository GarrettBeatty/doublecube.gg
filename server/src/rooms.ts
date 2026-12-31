import { WebSocket } from "ws";
import { ClientMessage, PlayerColor, ServerMessage } from "./protocol.js";
import { BackgammonGame, RuleError } from "./rules.js";

interface PlayerSlot {
  socket: WebSocket;
  name: string;
  color: PlayerColor;
}

interface WaitingPlayer {
  socket: WebSocket;
  name: string;
}

interface Room {
  code: string;
  white: PlayerSlot;
  black: PlayerSlot | null;
  game: BackgammonGame | null;
  rematchVotes: Set<PlayerColor>;
}

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly socketToRoom = new Map<WebSocket, string>();
  private readonly waitingQueue: WaitingPlayer[] = [];

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getWaitingPlayerCount(): number {
    this.pruneClosedWaitingPlayers();
    return this.waitingQueue.length;
  }

  public handleMessage(socket: WebSocket, message: ClientMessage): void {
    switch (message.type) {
      case "ping":
        this.send(socket, { type: "pong" });
        return;

      case "quick_match":
        this.handleQuickMatch(socket, message.playerName);
        return;

      case "create_room":
        this.handleCreateRoom(socket, message.playerName);
        return;

      case "join_room":
        this.handleJoinRoom(socket, message.roomCode, message.playerName);
        return;

      case "roll_dice":
      case "make_move":
      case "undo_turn":
      case "end_turn":
      case "offer_double":
      case "respond_double":
      case "resign":
      case "rematch":
        this.handleGameAction(socket, message);
        return;
    }
  }

  public handleDisconnect(socket: WebSocket): void {
    // Remove from quick-match queue if waiting
    const queueIdx = this.waitingQueue.findIndex((p) => p.socket === socket);
    if (queueIdx !== -1) {
      this.waitingQueue.splice(queueIdx, 1);
    }

    const roomCode = this.socketToRoom.get(socket);
    if (!roomCode) return;

    this.socketToRoom.delete(socket);
    const room = this.rooms.get(roomCode);
    if (!room) return;

    const opponent = room.white.socket === socket ? room.black : room.white;
    if (opponent) {
      this.socketToRoom.delete(opponent.socket);
      this.send(opponent.socket, { type: "opponent_disconnected" });
    }

    this.rooms.delete(roomCode);
  }

  private handleQuickMatch(socket: WebSocket, playerName: string): void {
    this.leaveCurrentRoomOrQueue(socket);
    this.pruneClosedWaitingPlayers();

    const opponent = this.waitingQueue.shift();
    if (!opponent) {
      this.waitingQueue.push({ socket, name: playerName });
      return;
    }

    const code = this.generateRoomCode();
    const game = new BackgammonGame();
    const room: Room = {
      code,
      white: { socket: opponent.socket, name: opponent.name, color: "white" },
      black: { socket, name: playerName, color: "black" },
      game,
      rematchVotes: new Set(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(opponent.socket, code);
    this.socketToRoom.set(socket, code);

    this.broadcastMatchStarted(room);
  }

  private handleCreateRoom(socket: WebSocket, playerName: string): void {
    this.leaveCurrentRoomOrQueue(socket);

    const code = this.generateRoomCode();
    const room: Room = {
      code,
      white: { socket, name: playerName, color: "white" },
      black: null,
      game: null,
      rematchVotes: new Set(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socket, code);

    this.send(socket, {
      type: "room_created",
      roomCode: code,
      playerColor: "white",
    });
  }

  private handleJoinRoom(socket: WebSocket, roomCode: string, playerName: string): void {
    const normalized = roomCode.trim().toUpperCase();
    const room = this.rooms.get(normalized);

    if (!room) {
      this.sendError(socket, "ROOM_NOT_FOUND", `Room "${normalized}" does not exist.`);
      return;
    }
    if (room.black !== null) {
      this.sendError(socket, "ROOM_FULL", `Room "${normalized}" is already full.`);
      return;
    }
    if (room.white.socket === socket) {
      this.sendError(socket, "ALREADY_IN_ROOM", "You are already in this room.");
      return;
    }

    this.leaveCurrentRoomOrQueue(socket);

    room.black = { socket, name: playerName, color: "black" };
    room.game = new BackgammonGame();
    room.rematchVotes.clear();
    this.socketToRoom.set(socket, normalized);

    this.broadcastMatchStarted(room);
  }

  private handleGameAction(
    socket: WebSocket,
    message: Extract<
      ClientMessage,
      {
        type:
          | "roll_dice"
          | "make_move"
          | "undo_turn"
          | "end_turn"
          | "offer_double"
          | "respond_double"
          | "resign"
          | "rematch";
      }
    >,
  ): void {
    const roomCode = this.socketToRoom.get(socket);
    if (!roomCode) {
      this.sendError(socket, "NOT_IN_ROOM", "You are not currently in a room.");
      return;
    }

    const room = this.rooms.get(roomCode);
    if (!room || !room.game || !room.black) {
      this.sendError(socket, "MATCH_NOT_STARTED", "Waiting for an opponent to join.");
      return;
    }

    const playerColor: PlayerColor = room.white.socket === socket ? "white" : "black";
    const game = room.game;

    try {
      switch (message.type) {
        case "roll_dice": {
          const result = game.rollDice(playerColor);
          const event = result.autoEnded
            ? `${playerColor}_rolled_no_moves`
            : `${playerColor}_rolled`;
          this.broadcastStateUpdate(room, event);
          return;
        }

        case "make_move": {
          const result = game.makeMove(playerColor, message.from, message.to);
          if (result.gameOver) {
            this.broadcastGameOver(room, result.gameOver.winner, result.gameOver.winType, result.gameOver.pointsAwarded);
          } else {
            this.broadcastStateUpdate(room, `${playerColor}_moved`);
          }
          return;
        }

        case "undo_turn": {
          game.undoTurn(playerColor);
          this.broadcastStateUpdate(room, `${playerColor}_undid_turn`);
          return;
        }

        case "end_turn": {
          game.endTurn(playerColor);
          this.broadcastStateUpdate(room, `${playerColor}_ended_turn`);
          return;
        }

        case "offer_double": {
          const { newValue } = game.offerDouble(playerColor);
          this.broadcast(room, {
            type: "double_offered",
            by: playerColor,
            newValue,
          });
          this.broadcastStateUpdate(room, `${playerColor}_offered_double`);
          return;
        }

        case "respond_double": {
          const result = game.respondDouble(playerColor, message.accept);
          if (result.gameOver) {
            this.broadcastGameOver(room, result.gameOver.winner, result.gameOver.winType, result.gameOver.pointsAwarded);
          } else {
            this.broadcastStateUpdate(room, `${playerColor}_accepted_double`);
          }
          return;
        }

        case "resign": {
          const result = game.resign(playerColor);
          this.broadcastGameOver(room, result.winner, result.winType, result.pointsAwarded);
          return;
        }

        case "rematch": {
          if (game.turnPhase !== "game_over") {
            throw new RuleError("GAME_IN_PROGRESS", "Cannot request a rematch before the game ends.");
          }
          room.rematchVotes.add(playerColor);
          if (room.rematchVotes.size === 2) {
            // Swap colors for the rematch and start a fresh game
            const prevWhite = room.white;
            const prevBlack = room.black;
            room.white = { socket: prevBlack.socket, name: prevBlack.name, color: "white" };
            room.black = { socket: prevWhite.socket, name: prevWhite.name, color: "black" };
            room.game = new BackgammonGame();
            room.rematchVotes.clear();
            this.broadcastMatchStarted(room);
          } else {
            this.broadcastStateUpdate(room, `${playerColor}_requested_rematch`);
          }
          return;
        }
      }
    } catch (err) {
      if (err instanceof RuleError) {
        this.sendError(socket, err.code, err.message);
      } else {
        this.sendError(socket, "INTERNAL_ERROR", "An unexpected error occurred.");
      }
    }
  }

  private leaveCurrentRoomOrQueue(socket: WebSocket): void {
    const queueIdx = this.waitingQueue.findIndex((p) => p.socket === socket);
    if (queueIdx !== -1) {
      this.waitingQueue.splice(queueIdx, 1);
    }

    const existingRoomCode = this.socketToRoom.get(socket);
    if (existingRoomCode) {
      this.handleDisconnect(socket);
    }
  }

  private pruneClosedWaitingPlayers(): void {
    for (let i = this.waitingQueue.length - 1; i >= 0; i--) {
      if (this.waitingQueue[i].socket.readyState !== WebSocket.OPEN) {
        this.waitingQueue.splice(i, 1);
      }
    }
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = "";
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error("Unable to generate unique room code");
  }

  private broadcastMatchStarted(room: Room): void {
    if (!room.black || !room.game) return;
    const state = room.game.serialize();

    this.send(room.white.socket, {
      type: "match_started",
      roomCode: room.code,
      playerColor: "white",
      opponentName: room.black.name,
      state,
    });

    this.send(room.black.socket, {
      type: "match_started",
      roomCode: room.code,
      playerColor: "black",
      opponentName: room.white.name,
      state,
    });
  }

  private broadcastStateUpdate(room: Room, lastEvent?: string): void {
    if (!room.game) return;
    this.broadcast(room, {
      type: "state_update",
      state: room.game.serialize(),
      ...(lastEvent ? { lastEvent } : {}),
    });
  }

  private broadcastGameOver(
    room: Room,
    winner: PlayerColor,
    winType: "normal" | "gammon" | "backgammon",
    pointsAwarded: number,
  ): void {
    if (!room.game) return;
    this.broadcast(room, {
      type: "game_over",
      winner,
      winType,
      pointsAwarded,
      state: room.game.serialize(),
    });
  }

  private broadcast(room: Room, message: ServerMessage): void {
    this.send(room.white.socket, message);
    if (room.black) {
      this.send(room.black.socket, message);
    }
  }

  private sendError(socket: WebSocket, code: string, message: string): void {
    this.send(socket, { type: "error", code, message });
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }
}
