import { isProven } from "../../../server/src/dice";
import type { GameRecord } from "../../../server/src/record";
import { SITE } from "../settings";
import { ask } from "../screen";
import { findSeed } from "./dice-notes";
import { numbersOf, toFragment, toText } from "./dice-numbers";

/** Works out on this device whether the rolls of a finished online game were fixed before it began. */
export function checkDice({ events, dice }: GameRecord): void {
  const isFair = isProven(events, dice!);
  const numbers = numbersOf(events, dice!);
  // Without a note from before the game, this can't tell when the secret was fixed.
  const seed = findSeed(dice!.hash);
  const title = !isFair ? "These dice don't add up" : seed ? "The dice are fair" : "The dice match";
  const text = !isFair ? "The rolls of this game don't follow from the numbers that were fixed for it. Please copy them and tell us."
    : !seed ? "Every roll follows from the server's secret number. Only the players' own devices can also tell that it was fixed before the game."
    : `Every roll follows from a secret that the server fixed before the game. ${seed === dice!.whiteSeed || seed === dice!.blackSeed
      ? "Your device added a random number after that, so nobody could choose them."
      : "Your device's own random number didn't arrive in time to be added."}`;
  ask(title, text, [
    { label: "Close", act: () => {} },
    { label: "See every roll", act: () => location.assign(`${SITE}/check-dice#${toFragment(numbers)}`) },
    { label: "Copy the numbers", act: () => void navigator.clipboard.writeText(toText(numbers)) },
  ]);
}
