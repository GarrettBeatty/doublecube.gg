// For the pages with a player's results: scores from reviewed games, and small boards.

/** The reviewed games in this browser, oldest first, written as in app/src/engine/skill.ts. */
const reviews = (storage.get("board.skill") ?? "").split(";").filter((game) => /^\d+:\d+:\d+$/.test(game)).map((game) => {
  const [finishedAt, decisions, loss] = game.split(":").map(Number);
  return { finishedAt, decisions, loss };
});

/** From 0 to 100 over some games together, or null without any. The same scale as the game's. */
function scoreOver(games) {
  const sum = (part) => games.reduce((total, game) => total + game[part], 0);
  return sum("decisions") ? Math.round(100 * Math.exp((-15 * sum("loss") * 0.0001) / sum("decisions"))) : null;
}

/** Fills in the boxes with numbers. One without a number stays away, and its list too when none are left. */
function showTiles(list, tiles) {
  list.replaceChildren(...tiles.filter(({ value }) => value).map(({ label, value, note }) => {
    const box = document.createElement("li");
    for (const [tag, content] of [["span", label], ["b", value], ["small", note]]) {
      if (content) box.append(content instanceof Node ? content : Object.assign(document.createElement(tag), { textContent: content }));
    }
    return box;
  }));
  list.hidden = list.children.length === 0;
}

/** A small drawing of a position, seen from one player's side, whose home is at the bottom right. */
function drawBoard({ points, whiteBar, blackBar }, color) {
  const isBlack = color === "black";
  const own = isBlack ? points.map((_, i) => -points[23 - i]) : points;
  const shape = (tag, properties, parent) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(properties)) element.setAttribute(name, value);
    parent?.append(element);
    return element;
  };
  const svg = shape("svg", { viewBox: "0 0 208 136", class: "small-board", "aria-hidden": "true" });
  shape("path", { d: "M0 0h208v136H0z", fill: "var(--frame)" }, svg);
  shape("path", { d: "M5 5h93v126H5zM110 5h93v126h-93z", fill: "var(--board)" }, svg);
  const mine = isBlack ? "dark" : "light";
  const theirs = isBlack ? "light" : "dark";
  const checker = (x, y, side) => shape("circle", { cx: x, cy: y, r: 5.7, fill: `var(--${side})`, stroke: "rgb(0 0 0 / .6)", "stroke-width": 0.8 }, svg);
  const places = own.map((count, i) => {
    // The player's checkers move from place 0, at the top right, to 23, at the bottom right.
    const isTop = i < 12;
    const column = isTop ? 11 - i : i - 12;
    const x = 12.75 + column * 15.5 + (column > 5 ? 12 : 0);
    shape("path", { d: `M${x - 7} ${isTop ? 5 : 131}h14L${x} ${isTop ? 54 : 82}z`, fill: `var(--${i % 2 ? "light" : "dark"}-points)` }, svg);
    return { x, isTop, count };
  });
  for (const { x, isTop, count } of places) {
    for (let level = 0; level < Math.min(5, Math.abs(count)); level++) checker(x, isTop ? 11.5 + level * 11.6 : 124.5 - level * 11.6, count > 0 ? mine : theirs);
  }
  const [myBar, theirBar] = isBlack ? [blackBar, whiteBar] : [whiteBar, blackBar];
  if (myBar) checker(104, 56, mine);
  if (theirBar) checker(104, 80, theirs);
  return svg;
}
