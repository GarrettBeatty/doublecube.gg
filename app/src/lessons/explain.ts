import { BLACK_BAR, BLACK_OFF, WHITE_BAR, WHITE_OFF } from "../../../server/src/protocol";
import type { BackgammonGame } from "../../../server/src/rules";

/**
 * Puts into words why a move isn't legal. The rules have already refused it by the time this is asked, so nothing here
 * decides what may be played.
 */
export function whyNot(game: BackgammonGame, from: number, to: number): string {
  const isWhite = game.turn === "white";
  const [bar, off] = isWhite ? [WHITE_BAR, WHITE_OFF] : [BLACK_BAR, BLACK_OFF];
  const own = (point: number) => (isWhite ? game.points[point] : -game.points[point]);
  const { remainingDice } = game;

  if ((isWhite ? game.whiteBar : game.blackBar) > 0 && from !== bar) return "Your checker on the bar has to enter first.";
  if (from === to) return "That checker can't move with these dice.";
  const isAllHome = game.points.every((_, point) => own(point) <= 0 || (isWhite ? point >= 18 : point <= 5));
  if (to === off && !isAllHome) return "You can only take checkers off once all of them are home.";
  if (to !== off && own(to) < -1) return "That point is blocked. You can't land on two or more of the other player's checkers.";

  const distance = isWhite ? to - from : from - to;
  if (distance < 0) return "That's backwards. Your checkers move toward the 1-point.";

  const dice = describe(remainingDice);
  if (to === off) return `You have ${dice} to play, and that doesn't take this checker off.`;
  if (remainingDice.includes(distance)) return "You have to use both dice when you can, and that move would waste one.";
  if (canAddUpTo(remainingDice, distance)) return "Every stop on the way has to be open too, and here one is blocked.";
  return `That's ${distance} away, and you have ${dice} to play.`;
}

function describe(dice: number[]): string {
  if (dice.length === 1) return `a ${dice[0]}`;
  return dice[0] === dice[1] ? `${dice.length} moves of ${dice[0]}` : `a ${dice[0]} and a ${dice[1]}`;
}

function canAddUpTo(dice: number[], distance: number): boolean {
  if (dice.length < 2) return false;
  return dice[0] === dice[1] ? distance % dice[0] === 0 && distance <= dice[0] * dice.length : dice[0] + dice[1] === distance;
}
