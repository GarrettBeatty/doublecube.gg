import { readFileSync } from "node:fs";
import type { SavedMatch } from "../../server/src/match";
import { afterMoves, Analyst } from "../../server/src/engine/analyst";
import { toCells, type Position } from "../../server/src/engine/cells";
import { Brain } from "../../server/src/engine/network";

export interface Case {
  state: Position;
  match: SavedMatch;
  plays: { moves: [number, number][]; chances: number[]; score: number }[][];
  positions: { chances: number[]; advice: number[] }[];
  levels: { moves: [number, number][]; offers: boolean; takes: boolean; accepts: boolean[] }[];
}

/** What the engine in C# decides in the same positions, written by `engine-trainer/run.sh cases`. */
export const cases: Case[] = JSON.parse(readFileSync(new URL("engine-cases.json", import.meta.url), "utf8"));

export function newAnalyst(): Analyst {
  const file = readFileSync(new URL("../../server/data/brain.bin", import.meta.url));
  return new Analyst(new Brain(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer));
}

/** The position that moves lead to, to compare plays whose moves come in another order. */
export function after(state: Position, moves: [number, number][]): string {
  return toCells(afterMoves(state, moves.map(([from, to]) => ({ from, to }))), state.turn).join();
}
