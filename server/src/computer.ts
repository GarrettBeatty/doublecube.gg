import { Analyst } from "./engine/analyst.js";
import { Brain } from "./engine/network.js";
import { Opponent } from "./engine/opponent.js";

/** What a match needs to know about the computer that plays in it. */
export type ComputerPlayer = Pick<Opponent, "chooseMoves" | "offersDouble" | "takesDouble" | "acceptsResign">;

/** The name that the game and the website know it by, so it stays as it is. */
export const COMPUTER_NAME = "Computer";

/** Gives the computer at each level. The engine is only put together once someone plays against it. */
export function computers(loadBrain: () => ArrayBuffer): (level: number) => ComputerPlayer {
  let analyst: Analyst | null = null;
  return (level) => new Opponent(level, (analyst ??= new Analyst(new Brain(loadBrain()))));
}
