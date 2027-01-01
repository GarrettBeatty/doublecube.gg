import { find } from "./screen";
import { SITE } from "./settings";
import { showEmptyBoard } from "./online/match";

/** The menu by itself, for the website's link to the settings. Closing it leads back there, to the profile or the home page. */
export function start(): void {
  showEmptyBoard("Your opponent");
  // During a match the menu only offers the themes there are.
  find("flipping").hidden = find("edit-theme").hidden = false;
  const menu = find<HTMLDialogElement>("options");
  menu.querySelector("h2")!.textContent = "Settings";
  find("menu").addEventListener("click", () => menu.showModal());
  menu.querySelector("[value=close]")!.addEventListener("click", () => location.assign(`${SITE}${document.referrer === `${location.origin}/profile` ? "/profile" : "/"}`));
  menu.showModal();
}
