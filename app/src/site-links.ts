import { Capacitor } from "@capacitor/core";

/** The website's links in the header. The phone apps have their own ways around, and narrow windows no room (style.css). */
export function setUpSiteLinks(): void {
  if (Capacitor.isNativePlatform()) return document.querySelectorAll("header .site").forEach((link) => link.remove());
  // What the website's link to the player's account said last (site/landing/player.js)
  let text = "";
  try { text = localStorage.getItem("doublecube.account") ?? ""; } catch { /* Storage can be switched off. */ }
  const account = document.getElementById("account") as HTMLAnchorElement;
  account.hidden = !text;
  account.textContent = text;
  account.href = text === "Sign in" ? "/sign-in" : "/profile";
}
