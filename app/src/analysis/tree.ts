import type { SavedMatch } from "../../../server/src/match";
import type { PlayerColor } from "../../../server/src/protocol";
import { EventType } from "../../../server/src/record";
import type { SavedGame } from "../../../server/src/rules";
import { placeOf } from "../board";
import { matchOf } from "../engine/review";
import { gameFromPosition, type DecodedXgid } from "../engine/xgid";
import type { LocalRecord } from "../history";
import { isOff, type PlayedMove } from "../paths";
import type { Stop } from "../timeline";

/** One node in the unified analysis tree (either a finished-game stop or an explored variation). */
export interface MoveNode {
  id: number;
  parent: MoveNode | null;
  children: MoveNode[];
  activeChild: number;
  /** Non-null for nodes on the original finished game's main trunk; null for explored branches. */
  stopIndex: number | null;
  label: string;
  player: PlayerColor | null;
  dice: number[];
  game: SavedGame;
  match: SavedMatch;
  lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null;
}

/**
 * Pure move tree for the Analysis Board.
 * A finished game is simply the main trunk (nodes with stopIndex != null); any alternate move or roll
 * appends a child variation right under the node where it diverged.
 */
export class AnalysisTree {
  private nextId = 1;
  public root: MoveNode;
  public current: MoveNode;
  /** Fast lookup from finished-game stopIndex -> main-trunk MoveNode. */
  public readonly mainNodes: MoveNode[] = [];

  constructor(
    label: string,
    player: PlayerColor | null,
    dice: number[],
    savedGame: SavedGame,
    savedMatch: SavedMatch,
    lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null = null,
    stopIndex: number | null = null,
  ) {
    this.root = this.makeNode(null, label, player, dice, savedGame, savedMatch, lastTurn, stopIndex);
    this.current = this.root;
    if (stopIndex !== null) this.mainNodes[stopIndex] = this.root;
  }

  public static fromPosition(initial: DecodedXgid): AnalysisTree {
    const game = gameFromPosition(initial, initial.match);
    const label = initial.dice.length === 2 ? `Start (${initial.dice.join("-")})` : "Start";
    return new AnalysisTree(label, initial.dice.length === 2 ? initial.turn : null, initial.dice, game.save(), initial.match);
  }

  public static fromStops(stops: Stop[], record: LocalRecord): AnalysisTree {
    const match = matchOf(record);
    const stopToSaved = (stop: Stop): SavedGame => {
      const dice = stop.position.remainingDice.length > 0 ? [...stop.dice] : [];
      return gameFromPosition(
        {
          points: [...stop.position.points],
          whiteBar: stop.position.whiteBar,
          blackBar: stop.position.blackBar,
          whiteOff: stop.position.whiteOff,
          blackOff: stop.position.blackOff,
          turn: stop.position.turn,
          dice,
          doublingCube: stop.position.doublingCube,
          cubeOwner: stop.position.cubeOwner,
        },
        match,
      ).save();
    };

    const first = stops[0];
    const tree = new AnalysisTree("Start", null, first.dice, stopToSaved(first), match, null, 0);
    for (let i = 1; i < stops.length; i++) {
      const stop = stops[i];
      const ev = stop.event;
      const player: PlayerColor | null = ev ? (ev.player === 0 ? "white" : "black") : null;
      const label = labelForStop(stop, i === stops.length - 1);
      const dice = ev?.type === EventType.roll ? [ev.a, ev.b] : [];
      const turn = stop.lastTurn ? { player: stop.lastTurn.player, moves: [...stop.lastTurn.moves] } : null;
      tree.append(label, player, dice, stopToSaved(stop), match, turn, i);
    }
    tree.jumpTo(tree.root);
    return tree;
  }

  /** Whether current is on a variation outside the finished game's main trunk (or standalone analysis). */
  public get isOnMainGame(): boolean {
    return this.mainNodes.length > 0 && this.current.stopIndex !== null;
  }

  /** Appends a child under current (or reuses an identical existing child) and moves current to it. */
  public append(
    label: string,
    player: PlayerColor | null,
    dice: number[],
    savedGame: SavedGame,
    savedMatch: SavedMatch,
    lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null,
    stopIndex: number | null = null,
  ): MoveNode {
    const existing = this.current.children.findIndex(
      (child) => child.label === label && child.player === player && child.dice.join("-") === dice.join("-") && child.stopIndex === stopIndex,
    );
    if (existing >= 0) {
      this.current.activeChild = existing;
      this.current = this.current.children[existing];
      return this.current;
    }
    const child = this.makeNode(this.current, label, player, dice, savedGame, savedMatch, lastTurn, stopIndex);
    this.current.children.push(child);
    this.current.activeChild = this.current.children.length - 1;
    this.current = child;
    if (stopIndex !== null) this.mainNodes[stopIndex] = child;
    return child;
  }

  /** Moves current to any node in the tree and updates activeChild pointers along the path from root. */
  public jumpTo(node: MoveNode): void {
    let child: MoveNode | null = node;
    let parent = node.parent;
    while (parent && child) {
      const idx = parent.children.indexOf(child);
      if (idx >= 0) parent.activeChild = idx;
      child = parent;
      parent = parent.parent;
    }
    this.current = node;
  }

  /** Jumps to a specific stop on the finished game's main trunk, if present. */
  public jumpToStop(stopIndex: number): MoveNode | null {
    const node = this.mainNodes[Math.max(0, Math.min(this.mainNodes.length - 1, stopIndex))];
    if (!node) return null;
    this.jumpTo(node);
    return node;
  }

  public stepBack(): MoveNode | null {
    if (!this.current.parent) return null;
    this.jumpTo(this.current.parent);
    return this.current;
  }

  public stepForward(): MoveNode | null {
    const next = this.current.children[this.current.activeChild];
    if (!next) return null;
    this.jumpTo(next);
    return next;
  }

  /** Replaces the entire tree with a single new root (used after Edit board or loading an XGID). */
  public reset(label: string, player: PlayerColor | null, dice: number[], savedGame: SavedGame, savedMatch: SavedMatch): void {
    this.mainNodes.length = 0;
    this.root = this.makeNode(null, label, player, dice, savedGame, savedMatch, null, null);
    this.current = this.root;
  }

  /** Returns the active line from root down through each node's activeChild. */
  public activeLine(): MoveNode[] {
    const line: MoveNode[] = [];
    let cursor: MoveNode | null = this.root;
    while (cursor) {
      line.push(cursor);
      cursor = cursor.children[cursor.activeChild] ?? null;
    }
    return line;
  }

  /** Finds the nearest main-trunk ancestor of the current branch node (for "Back to game"). */
  public nearestMainAncestor(): MoveNode | null {
    let cursor: MoveNode | null = this.current;
    while (cursor) {
      if (cursor.stopIndex !== null) return cursor;
      cursor = cursor.parent;
    }
    return this.mainNodes[0] ?? null;
  }

  private makeNode(
    parent: MoveNode | null,
    label: string,
    player: PlayerColor | null,
    dice: number[],
    savedGame: SavedGame,
    savedMatch: SavedMatch,
    lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null,
    stopIndex: number | null,
  ): MoveNode {
    return {
      id: this.nextId++,
      parent,
      children: [],
      activeChild: 0,
      stopIndex,
      label,
      player,
      dice: [...dice],
      game: structuredClone(savedGame),
      match: { ...savedMatch },
      lastTurn: lastTurn ? { player: lastTurn.player, moves: [...lastTurn.moves] } : null,
    };
  }
}

function labelForStop(stop: Stop, isLast: boolean): string {
  const { event, position } = stop;
  if (!event) return "Start";
  if (isLast && event.type === EventType.drop) return "Dropped";
  if (isLast && event.type === EventType.resign) return "Resigned";
  const color: PlayerColor = event.player === 0 ? "white" : "black";
  const num = (p: number) => (placeOf(p, "from") === "bar" ? "bar" : color === "white" ? 24 - p : p + 1);
  switch (event.type) {
    case EventType.roll:
      return `Rolled ${event.a}-${event.b}`;
    case EventType.move:
      return `${num(event.a)}/${isOff(event.b) ? "off" : num(event.b)}`;
    case EventType.double:
      return `Doubles to ${position.doublingCube * 2}`;
    case EventType.take:
      return "Takes";
    default:
      return "End";
  }
}
