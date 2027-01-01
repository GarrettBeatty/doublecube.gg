import { find } from "./screen";
import { SITE } from "./settings";
import { showEmptyBoard } from "./online/match";

/** The menu by itself, for the website's link to the settings. Closing it leads back there. */
export function start(): void {
  showEmptyBoard("Your opponent");
  find("flipping").hidden = false;
  const menu = find<HTMLDialogElement>("options");
  menu.querySelector("h2")!.textContent = "Settings";
  find("menu").addEventListener("click", () => menu.showModal());
  menu.querySelector("[value=close]")!.addEventListener("click", () => location.assign(`${SITE}/`));
  menu.showModal();
}
