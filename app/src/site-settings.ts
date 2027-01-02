import { importFromUnity } from "./import";
import look from "./site-settings.css?inline";
import { showThemesOn } from "./themes";

// The website's settings, on top of whichever page the player is on (site/landing/player.js loads this). The choices and
// what they do are the game's own. Its code looks for these elements by the same IDs as in the game's menu.
const MARKUP = `
  <dialog id="options" aria-labelledby="options-title">
    <h2 id="options-title">Settings</h2>
    <label>Sound <input type="range" id="volume" min="0" max="100"></label>
    <label>Theme <select id="theme"></select></label>
    ${preview()}
    <button id="edit-theme"></button>
    <label><input type="checkbox" id="auto-roll"> Roll for me when I can't double</label>
    <label><input type="checkbox" id="auto-move"> Play forced moves for me</label>
    <label><input type="checkbox" id="flip"> Turn the board on Black's turn when two share a screen</label>
    <label id="sharing" hidden><input type="checkbox" id="share"> Send anonymous statistics (games, device, rough location)</label>
    <button class="main" value="close">Done</button>
  </dialog>
  <dialog id="editor" aria-label="Your theme">
    <form method="dialog">
      ${preview()}
      <label>Name <input id="theme-name" autocomplete="off"></label>
      <div id="colors"></div>
      <p id="theme-problem" role="status"></p>
      <div class="buttons">
        <button class="main">Save</button>
        <button type="button" id="cancel-theme">Cancel</button>
        <button type="button" id="delete-theme">Delete</button>
      </div>
    </form>
  </dialog>
  <dialog id="question"><h2></h2><p></p><div class="buttons"></div></dialog>`;

let opening: Promise<HTMLDialogElement> | null = null;

export async function openSettings(): Promise<void> {
  const menu = await (opening ??= setUp());
  if (!menu.open) menu.showModal();
}

async function setUp(): Promise<HTMLDialogElement> {
  const all = Object.assign(document.createElement("div"), { id: "settings", innerHTML: MARKUP });
  const style = Object.assign(document.createElement("style"), { textContent: look });
  document.head.append(style);
  document.body.append(all);
  const menu = all.querySelector<HTMLDialogElement>("#options")!;
  // The website keeps its own colors, and only the small boards show the theme.
  showThemesOn([...all.querySelectorAll<SVGElement>(".preview")]);
  // What was chosen in the Unity game counts, also for someone who hasn't opened the new one yet.
  await importFromUnity();
  // Not at the top, because this code looks for the elements as soon as it's loaded.
  const { setUpChoices } = await import("./settings");
  setUpChoices(() => menu.showModal());
  return menu;
}

/** The start of a game in the theme's colors, with every color that can be chosen. */
function preview(): string {
  const x = (point: number) => { const column = point > 12 ? point - 13 : 12 - point; return 16 + 20 * column + (column > 5 ? 12 : 0); };
  const points = Array.from({ length: 24 }, (_, i) => i + 1)
    .map((point) => `<path fill="var(--${point % 2 === 0 ? "dark" : "light"}-points)" d="M${x(point) - 9} ${point > 12 ? "6h18l-9 46z" : "124h18l-9-46z"}"/>`);
  const start: [string, [number, number][]][] = [["light", [[24, 2], [13, 5], [8, 3], [6, 5]]], ["dark", [[1, 2], [12, 5], [17, 3], [19, 5]]]];
  const checkers = start.flatMap(([side, places]) => places.flatMap(([point, count]) =>
    Array.from({ length: count }, (_, i) => `<circle cx="${x(point)}" cy="${point > 12 ? 13 + 10.5 * i : 117 - 10.5 * i}" r="6" fill="var(--${side})" stroke="var(--accent)" stroke-width="${point === 6 && i === 4 ? 2 : 0.4}"/>`)));
  return `<svg class="preview" viewBox="0 0 290 130" role="img" aria-label="A board in these colors">
      <path fill="var(--frame)" d="M0 0h290v130H0z"/><path fill="var(--board)" d="M6 6h120v118H6zM138 6h120v118H138z"/><path fill="var(--table)" d="M264 6h20v118h-20z"/>
      ${points.join("")}${checkers.join("")}
    </svg>`;
}
