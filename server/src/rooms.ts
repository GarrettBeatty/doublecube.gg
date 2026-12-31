import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { Match } from "./match.js";
import { ClientMessage, MatchLength, Move, PlayerColor, ServerMessage } from "./protocol.js";
import { BackgammonGame, GameOverResult, RuleError } from "./rules.js";

interface PlayerSlot {
  /** Null while the player is disconnected and their seat is being held. */
  socket: WebSocket | null;
  /** Secret that proves a returning connection owns this seat. */
  token: string;
  name: string;
  color: PlayerColor;
  /** Set while the seat is being held. */
  hold: { timer: NodeJS.Timeout; expiresAt: number } | null;
}

interface WaitingPlayer {
  socket: WebSocket;
  name: string;
  matchLength: MatchLength;
}

interface Room {
  code: string;
  white: PlayerSlot;
  black: PlayerSlot | null;
  match: Match;
  game: BackgammonGame | null;
  /** How the current game ended, kept for players who were disconnected when it did. */
  result: GameOverResult | null;
  /** Players ready to continue: to the next game, or to a new match once this one is over. */
  continueVotes: Set<PlayerColor>;
}

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const DEFAULT_SEAT_HOLD_MS = 90_000;

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly socketToRoom = new Map<WebSocket, string>();
  private readonly waitingQueue: WaitingPlayer[] = [];

  constructor(private readonly seatHoldMs = DEFAULT_SEAT_HOLD_MS) {}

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
        this.handleQuickMatch(socket, message.playerName, message.matchLength);
        return;

      case "create_room":
        this.handleCreateRoom(socket, message.playerName, message.matchLength);
        return;

      case "join_room":
        this.handleJoinRoom(socket, message.roomCode, message.playerName);
        return;

      case "rejoin_match":
        this.handleRejoin(socket, message.roomCode, message.seatToken);
        return;

      case "leave_match":
        this.leaveCurrentRoomOrQueue(socket);
        return;

      case "roll_dice":
      case "make_move":
      case "undo_turn":
      case "end_turn":
      case "offer_double":
      case "respond_double":
      case "resign":
      case "next_game":
      case "rematch":
        this.handleGameAction(socket, message);
        return;
    }
  }

  /** Called when a connection drops. The player's seat is held for a while so they can come back. */
  public handleDisconnect(socket: WebSocket): void {
    this.removeFromQueue(socket);

    const room = this.detachFromRoom(socket);
    const slot = room && this.findSlot(room, (s) => s.socket === socket);
    if (!room || !slot) return;

    const timer = setTimeout(() => this.closeRoom(room), this.seatHoldMs);
    timer.unref();
    slot.socket = null;
    slot.hold = { timer, expiresAt: Date.now() + this.seatHoldMs };
    this.announceHeldSeat(room, slot);
  }

  private handleRejoin(socket: WebSocket, roomCode: string, seatToken: string): void {
    const room = this.rooms.get(roomCode);
    const slot = room && this.findSlot(room, (s) => s.token === seatToken);
    if (!room || !slot) {
      this.sendError(socket, "REJOIN_FAILED", "That match has ended.");
      return;
    }

    if (slot.socket !== socket) {
      this.leaveCurrentRoomOrQueue(socket);

      // The old connection may still look alive here, or belong to another window.
      const previous = slot.socket;
      if (previous) {
        this.socketToRoom.delete(previous);
        this.sendError(previous, "SEAT_TAKEN_OVER", "This match was opened somewhere else.");
        previous.close();
      }
      slot.socket = socket;
      this.socketToRoom.set(socket, room.code);
    }

    const wasHeld = slot.hold !== null;
    this.releaseHold(slot);

    const opponent = this.opponentOf(room, slot);
    if (!opponent || !room.game) {
      this.sendRoomCreated(room);
      return;
    }

    this.send(socket, {
      type: "match_resumed",
      roomCode: room.code,
      seatToken: slot.token,
      playerColor: slot.color,
      opponentName: opponent.name,
      state: room.game.serialize(),
      match: room.match.serialize(),
    });
    if (room.result) this.sendGameOver(room, slot, room.result);
    this.announceHeldSeat(room, opponent);
    if (wasHeld) this.send(opponent.socket, { type: "opponent_reconnected" });
  }

  private handleQuickMatch(socket: WebSocket, playerName: string, matchLength: MatchLength): void {
    this.leaveCurrentRoomOrQueue(socket);
    this.pruneClosedWaitingPlayers();

    const opponentIdx = this.waitingQueue.findIndex((p) => p.matchLength === matchLength);
    if (opponentIdx === -1) {
      this.waitingQueue.push({ socket, name: playerName, matchLength });
      return;
    }
    const [opponent] = this.waitingQueue.splice(opponentIdx, 1);

    const code = this.generateRoomCode();
    const match = new Match(matchLength);
    const room: Room = {
      code,
      white: this.createSlot(opponent.socket, opponent.name, "white"),
      black: this.createSlot(socket, playerName, "black"),
      match,
      game: this.createGame(match),
      result: null,
      continueVotes: new Set(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(opponent.socket, code);
    this.socketToRoom.set(socket, code);

    this.broadcastMatchStarted(room);
  }

  private handleCreateRoom(socket: WebSocket, playerName: string, matchLength: MatchLength): void {
    this.leaveCurrentRoomOrQueue(socket);

    const code = this.generateRoomCode();
    const room: Room = {
      code,
      white: this.createSlot(socket, playerName, "white"),
      black: null,
      match: new Match(matchLength),
      game: null,
      result: null,
      continueVotes: new Set(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socket, code);

    this.sendRoomCreated(room);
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

    room.black = this.createSlot(socket, playerName, "black");
    room.game = this.createGame(room.match);
    room.continueVotes.clear();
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
          | "next_game"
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
            this.finishGame(room, result.gameOver);
          } else {
            this.broadcastStateUpdate(room, `${playerColor}_moved`, { from: message.from, to: message.to });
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
            this.finishGame(room, result.gameOver);
          } else {
            this.broadcastStateUpdate(room, `${playerColor}_accepted_double`);
          }
          return;
        }

        case "resign": {
          const result = game.resign(playerColor);
          this.finishGame(room, result);
          return;
        }

        case "next_game": {
          if (game.turnPhase !== "game_over") {
            throw new RuleError("GAME_IN_PROGRESS", "Cannot start the next game before this one ends.");
          }
          if (room.match.isOver) {
            throw new RuleError("MATCH_OVER", "The match is over. Request a rematch instead.");
          }
          room.continueVotes.add(playerColor);
          if (room.continueVotes.size === 2) {
            room.match.startNextGame();
            this.startGame(room);
          } else {
            this.broadcastStateUpdate(room, `${playerColor}_ready_for_next_game`);
          }
          return;
        }

        case "rematch": {
          if (!room.match.isOver) {
            throw new RuleError("MATCH_IN_PROGRESS", "Cannot request a rematch before the match ends.");
          }
          room.continueVotes.add(playerColor);
          if (room.continueVotes.size === 2) {
            // Swap colors for the rematch and start a fresh match
            [room.white, room.black] = [room.black, room.white];
            room.white.color = "white";
            room.black.color = "black";
            room.match = new Match(room.match.length);
            this.startGame(room);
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

  private createGame(match: Match): BackgammonGame {
    return new BackgammonGame(undefined, false, match.isCubeInPlay);
  }

  private startGame(room: Room): void {
    room.game = this.createGame(room.match);
    room.result = null;
    room.continueVotes.clear();
    this.broadcastMatchStarted(room);
  }

  private finishGame(room: Room, result: GameOverResult): void {
    room.match.recordResult(result);
    room.result = result;
    room.continueVotes.clear();
    for (const slot of this.slotsOf(room)) this.sendGameOver(room, slot, result);
  }

  private leaveCurrentRoomOrQueue(socket: WebSocket): void {
    this.removeFromQueue(socket);
    const room = this.detachFromRoom(socket);
    if (room) this.closeRoom(room);
  }

  private removeFromQueue(socket: WebSocket): void {
    const queueIdx = this.waitingQueue.findIndex((p) => p.socket === socket);
    if (queueIdx !== -1) {
      this.waitingQueue.splice(queueIdx, 1);
    }
  }

  private detachFromRoom(socket: WebSocket): Room | undefined {
    const roomCode = this.socketToRoom.get(socket);
    this.socketToRoom.delete(socket);
    return roomCode ? this.rooms.get(roomCode) : undefined;
  }

  /** Ends the match and tells whoever is still connected that their opponent is gone. */
  private closeRoom(room: Room): void {
    this.rooms.delete(room.code);
    for (const slot of this.slotsOf(room)) {
      this.releaseHold(slot);
      if (slot.socket && this.socketToRoom.delete(slot.socket)) {
        this.send(slot.socket, { type: "opponent_disconnected" });
      }
    }
  }

  private createSlot(socket: WebSocket, name: string, color: PlayerColor): PlayerSlot {
    return { socket, token: randomUUID(), name, color, hold: null };
  }

  private slotsOf(room: Room): PlayerSlot[] {
    return room.black ? [room.white, room.black] : [room.white];
  }

  private findSlot(room: Room, matches: (slot: PlayerSlot) => boolean): PlayerSlot | undefined {
    return this.slotsOf(room).find(matches);
  }

  private opponentOf(room: Room, slot: PlayerSlot): PlayerSlot | null {
    return slot === room.white ? room.black : room.white;
  }

  private releaseHold(slot: PlayerSlot): void {
    if (slot.hold) clearTimeout(slot.hold.timer);
    slot.hold = null;
  }

  /** Lets the opponent of a disconnected player know how long the seat will be held. */
  private announceHeldSeat(room: Room, slot: PlayerSlot): void {
    const opponent = this.opponentOf(room, slot);
    if (!slot.hold || !opponent) return;
    const secondsLeft = Math.max(1, Math.ceil((slot.hold.expiresAt - Date.now()) / 1000));
    this.send(opponent.socket, { type: "opponent_connection_lost", secondsLeft });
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

  private sendRoomCreated(room: Room): void {
    this.send(room.white.socket, {
      type: "room_created",
      roomCode: room.code,
      seatToken: room.white.token,
      playerColor: "white",
    });
  }

  private broadcastMatchStarted(room: Room): void {
    if (!room.black || !room.game) return;
    const state = room.game.serialize();
    const match = room.match.serialize();

    for (const [slot, opponent] of [
      [room.white, room.black],
      [room.black, room.white],
    ]) {
      this.send(slot.socket, {
        type: "match_started",
        roomCode: room.code,
        seatToken: slot.token,
        playerColor: slot.color,
        opponentName: opponent.name,
        state,
        match,
      });
      this.announceHeldSeat(room, opponent);
    }
  }

  private broadcastStateUpdate(room: Room, lastEvent?: string, move?: Move): void {
    if (!room.game) return;
    this.broadcast(room, {
      type: "state_update",
      state: room.game.serialize(),
      ...(lastEvent ? { lastEvent } : {}),
      ...(move ? { move } : {}),
    });
  }

  private sendGameOver(room: Room, slot: PlayerSlot, result: GameOverResult): void {
    if (!room.game) return;
    this.send(slot.socket, {
      type: "game_over",
      winner: result.winner,
      winType: result.winType,
      pointsAwarded: result.pointsAwarded,
      state: room.game.serialize(),
      match: room.match.serialize(),
    });
  }

  private broadcast(room: Room, message: ServerMessage): void {
    for (const slot of this.slotsOf(room)) this.send(slot.socket, message);
  }

  private sendError(socket: WebSocket, code: string, message: string): void {
    this.send(socket, { type: "error", code, message });
  }

  private send(socket: WebSocket | null, message: ServerMessage): void {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }
}
