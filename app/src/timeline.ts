import type { Move, PlayerColor } from "../../server/src/protocol";
import { EventType, type GameEvent, type GameRecord } from "../../server/src/record";
import { createInitialPoints } from "../../server/src/rules";
import { afterMoves } from "../../server/src/engine/analyst";
import type { Position } from "../../server/src/engine/cells";
import type { PlayedMove } from "./paths";

/** One thing that happened in a finished game, and where everything stood then. */
export interface Stop {
  position: Position;
  dice: number[];
  /** Missing at the start. */
  event?: GameEvent;
  /** The other player's turn before this one, for its dotted lines. */
  lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null;
}

const colorOf = (player: number): PlayerColor => (player === 0 ? "white" : "black");

/** Lays a recorded game out as steps to walk through in either direction. Ending a turn isn't a step of its own. */
export function timelineOf(record: GameRecord): Stop[] {
  let position: Position = {
    points: createInitialPoints(), whiteBar: 0, blackBar: 0, whiteOff: 0, blackOff: 0,
    turn: colorOf(record.events[0]?.player ?? 0), remainingDice: [], doublingCube: 1, cubeOwner: "none",
  };
  let dice: number[] = [];
  let moves: PlayedMove[] = [];
  let lastTurn: Stop["lastTurn"] = null;
  const stops: Stop[] = [{ position, dice, lastTurn }];
  for (const event of record.events) {
    const player = colorOf(event.player);
    switch (event.type) {
      case EventType.roll:
        dice = [event.a, event.b];
        position = { ...position, turn: player, remainingDice: event.a === event.b ? [event.a, event.a, event.a, event.a] : [...dice] };
        break;
      case EventType.move: {
        const move: Move = { from: event.a, to: event.b };
        const hits = position.points[move.to] === (player === "white" ? -1 : 1);
        const left = [...position.remainingDice];
        left.splice(left.indexOf(event.die), 1);
        position = { ...afterMoves(position, [move]), remainingDice: left };
        moves = [...moves, { ...move, hits }];
        break;
      }
      case EventType.endTurn:
        lastTurn = { player, moves };
        moves = [];
        position = { ...position, turn: player === "white" ? "black" : "white", remainingDice: [] };
        continue;
      case EventType.take:
        position = { ...position, doublingCube: position.doublingCube * 2, cubeOwner: player };
        break;
    }
    stops.push({ position, dice, event, lastTurn: moves.length > 0 ? null : lastTurn });
  }
  return stops;
}
