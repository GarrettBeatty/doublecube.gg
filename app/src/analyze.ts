import type { Chances } from "../../server/src/engine/chances";
import type { CubeAdvice } from "../../server/src/engine/cube";
import type { SavedMatch } from "../../server/src/match";
import { MATCH_LENGTHS, type CubeOwner, type MatchLength, type Move, type PlayerColor } from "../../server/src/protocol";
import { BackgammonGame, canDouble, createInitialPoints, opponentOf, type SavedGame } from "../../server/src/rules";
import { Board, indexOf, placeOf, type Place } from "./board";
import { describePlay } from "./engine/notation";
import { verdictOf, type Verdict } from "./engine/review";
import { think } from "./engine/think";
import { decodeXgid, encodeXgid, gameFromPosition, initialDecoded, type DecodedXgid } from "./engine/xgid";
import { feel } from "./feel";
import { isOff, pathsFrom, quickMove, swapDice, targetsFrom, undoLast, withHits, type PlayedMove } from "./paths";
import { asStep, find, percent, share, showPlayers } from "./screen";

interface RankedEntry {
  moves: Move[];
  chances: Chances;
  score: number;
}

interface GnubgPlay {
  rank: number;
  ply: number;
  notation: string;
  equity: number;
  diff: number;
  chances?: Chances;
}

type GnubgResult =
  | { engine: "gnubg"; plies: number; kind: "play"; plays: GnubgPlay[] }
  | { engine: "gnubg"; plies: number; kind: "cube"; action: string; rows: { label: string; equity: number; diff: number }[]; chances?: Chances };

/** One position in the analysis move tree, supporting back/forward and branching lines. */
interface MoveNode {
  id: number;
  parent: MoveNode | null;
  children: MoveNode[];
  activeChild: number;
  label: string;
  player: PlayerColor | null;
  dice: number[];
  game: SavedGame;
  match: SavedMatch;
  lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null;
}

type Mode = "live" | "test" | "edit";
type EditTool = "white" | "black" | "remove";

const ROLLS: [number, number][] = [];
for (let a = 6; a >= 1; a--) for (let b = a; b >= 1; b--) ROLLS.push([a, b]);

const SIGNS: Record<Verdict, string> = { best: "\u2713", fine: "\u2713", mistake: "?", blunder: "??" };
const VERDICT_LABEL: Record<Verdict, string> = { best: "Best move", fine: "Good move", mistake: "Mistake", blunder: "Blunder" };
const GNUBG_DEBOUNCE_MS = 350;

/** Standalone analysis & practice board: play both sides, pick dice, explore branches, edit positions, and import/share XGIDs. */
export function start(request: URLSearchParams): void {
  const fromUrl = decodeXgid(location.hash || request.get("xgid") || "");
  const initial = fromUrl ?? initialDecoded(5);

  let nextNodeId = 1;
  let match: SavedMatch = { ...initial.match };
  let game: BackgammonGame = gameFromPosition(initial, match);
  let moves: PlayedMove[] = [];
  let lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null = null;

  function makeNode(
    parent: MoveNode | null,
    label: string,
    player: PlayerColor | null,
    dice: number[],
    savedGame: SavedGame,
    savedMatch: SavedMatch,
    turn: { player: PlayerColor; moves: PlayedMove[] } | null,
  ): MoveNode {
    return {
      id: nextNodeId++,
      parent,
      children: [],
      activeChild: 0,
      label,
      player,
      dice: [...dice],
      game: structuredClone(savedGame),
      match: { ...savedMatch },
      lastTurn: turn ? { player: turn.player, moves: [...turn.moves] } : null,
    };
  }

  let root: MoveNode = makeNode(
    null,
    initial.dice.length === 2 ? `Start (${initial.dice.join("-")})` : "Start",
    initial.dice.length === 2 ? initial.turn : null,
    initial.dice,
    game.save(),
    match,
    null,
  );
  let current: MoveNode = root;

  let mode: Mode = "live";
  let editTool: EditTool = "white";
  let editDraft: DecodedXgid | null = null;

  // Analysis state for the current position / roll
  let evalId = 0;
  let isThinking = false;
  let evalError = "";
  let preRollEval: { chances: Chances; advice: CubeAdvice } | null = null;
  let rankedPlays: RankedEntry[] = [];
  let turnStartGame: BackgammonGame | null = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
  let hoveredPlay: number | null = null;
  let testVerdict: { loss: number; best: Move[]; played: Move[] } | null = null;
  let testHintShown = false;

  // Sticky GNU Backgammon (2-ply) state + client XGID cache
  let hasGnubg = false;
  let gnubgEnabled = false;
  let gnubgLoading = false;
  let gnubgError = "";
  let gnubgResult: GnubgResult | null = null;
  let gnubgTimer = 0;
  const gnubgCache = new Map<string, GnubgResult>();

  void fetch("/api/presence")
    .then((r) => (r.ok ? r.json() : null))
    .then((info: { hasGnubg?: boolean } | null) => {
      if (info?.hasGnubg) {
        hasGnubg = true;
        renderSidePanel();
      }
    })
    .catch(() => {});

  // Configure shared page chrome for Analysis mode
  for (const id of ["playing", "match", "flipping", "automatic", "resign", "news", "replay", "lesson", "chances", "coach", "moves"]) {
    find(id).hidden = true;
  }
  document.body.classList.add("analyzing");
  document.title = "Analysis board - DoubleCube";
  find("side").hidden = false;

  const controlsEl = find("analyze-controls");
  const panelEl = find("analyze-panel");
  const shareHeaderBtn = find<HTMLButtonElement>("share-position");
  const xgidDialog = find<HTMLDialogElement>("xgid-dialog");
  controlsEl.hidden = false;
  panelEl.hidden = false;
  shareHeaderBtn.hidden = false;

  // Dice picker popover inside #table
  const dicePopover = el("div", "dice-popover");
  dicePopover.hidden = true;
  const diceHeader = el("div", "dice-popover-head", el("span", "", "Pick dice roll"));
  const closeDiceBtn = el("button", "quiet", "\u00d7") as HTMLButtonElement;
  closeDiceBtn.setAttribute("aria-label", "Close dice picker");
  closeDiceBtn.addEventListener("click", () => { dicePopover.hidden = true; });
  diceHeader.append(closeDiceBtn);
  const diceGrid = el("div", "dice-grid");
  for (const [a, b] of ROLLS) {
    const btn = el("button", "quiet", `${a}-${b}`) as HTMLButtonElement;
    btn.addEventListener("click", () => {
      dicePopover.hidden = true;
      applyRoll(a, b);
    });
    diceGrid.append(btn);
  }
  dicePopover.append(diceHeader, diceGrid);
  find("table").append(dicePopover);

  const board = new Board(find("board"), find("table"), {
    pickUp(place) {
      if (mode === "edit" || testVerdict) return [];
      const targets = targetsFrom(game, place);
      if (targets.length > 0) feel.pickUp();
      return targets;
    },
    drop(from, to) {
      const steps = pathsFrom(game, indexOf(from, game.turn)).get(indexOf(to, game.turn));
      if (steps) playSteps(steps);
    },
    quickMove(from) {
      const move = quickMove(game, indexOf(from, game.turn));
      if (move) playSteps([move]);
    },
    tapDice() {
      if (mode === "edit") return;
      if (game.turnPhase === "roll") rollRandom();
      else if (swapDice(game)) { feel.click(); render(); }
    },
    tapCube() {
      if (mode === "edit") return;
      if (game.turnPhase === "roll" && canDouble(game)) {
        openEdit();
      }
    },
    clickPlace(place, remove) {
      if (mode !== "edit" || !editDraft) return false;
      editPlace(place, remove || editTool === "remove");
      return true;
    },
  });

  // ------------------------------------------------------------------
  // Move tree navigation & branching
  // ------------------------------------------------------------------

  function appendBranch(
    label: string,
    player: PlayerColor | null,
    dice: number[],
    savedGame: SavedGame,
    savedMatch: SavedMatch,
    turn: { player: PlayerColor; moves: PlayedMove[] } | null,
  ): void {
    // Reuse an identical existing child instead of creating a duplicate branch.
    const existing = current.children.findIndex(
      (child) => child.label === label && child.player === player && child.dice.join("-") === dice.join("-"),
    );
    if (existing >= 0) {
      current.activeChild = existing;
      current = current.children[existing];
      return;
    }
    const child = makeNode(current, label, player, dice, savedGame, savedMatch, turn);
    current.children.push(child);
    current.activeChild = current.children.length - 1;
    current = child;
  }

  function jumpTo(node: MoveNode): void {
    // Update activeChild pointers along the path from root to node so Forward follows this line.
    let child: MoveNode | null = node;
    let parent = node.parent;
    while (parent && child) {
      const idx = parent.children.indexOf(child);
      if (idx >= 0) parent.activeChild = idx;
      child = parent;
      parent = parent.parent;
    }
    current = node;
    game = BackgammonGame.restore(node.game);
    match = { ...node.match };
    lastTurn = node.lastTurn ? { player: node.lastTurn.player, moves: [...node.lastTurn.moves] } : null;
    moves = [];
    turnStartGame = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
    hoveredPlay = null;
    testVerdict = null;
    testHintShown = false;
    rankedPlays = [];
    preRollEval = null;
    feel.click();
    render();
    void analyzePosition();
  }

  function resetTree(label: string, player: PlayerColor | null, dice: number[]): void {
    root = makeNode(null, label, player, dice, game.save(), match, null);
    current = root;
  }

  /** Returns the active line from root down through each node's activeChild. */
  function activeLine(): MoveNode[] {
    const line: MoveNode[] = [];
    let cursor: MoveNode | null = root;
    while (cursor) {
      line.push(cursor);
      cursor = cursor.children[cursor.activeChild] ?? null;
    }
    return line;
  }

  // ------------------------------------------------------------------
  // Gameplay & rolling
  // ------------------------------------------------------------------

  function playSteps(steps: Move[]): void {
    const player = game.turn;
    for (const { from, to } of steps) {
      const hits = !isOff(to) && game.points[to] === (player === "white" ? -1 : 1);
      const { gameOver } = game.makeMove(player, from, to);
      moves.push({ from, to, hits });
      (hits ? feel.hit : isOff(to) ? feel.off : feel.move)();
      if (gameOver) break;
    }
    hoveredPlay = null;
    testVerdict = null;
    render();
  }

  function rollRandom(): void {
    const rollDie = () => Math.floor(Math.random() * 6) + 1;
    applyRoll(rollDie(), rollDie());
  }

  function applyRoll(d1: number, d2: number): void {
    if (mode === "edit") return;
    // If re-picking dice on an already-rolled node, branch from its parent so both rolls stay in the tree.
    if (turnStartGame && current.parent && current.dice.length === 2) {
      current = current.parent;
    }
    const base = turnStartGame ? turnStartGame.save().state : game.save().state;
    const pos: Omit<DecodedXgid, "match"> = {
      points: [...base.points],
      whiteBar: base.whiteBar,
      blackBar: base.blackBar,
      whiteOff: base.whiteOff,
      blackOff: base.blackOff,
      turn: base.turn,
      dice: [d1, d2],
      doublingCube: base.doublingCube,
      cubeOwner: base.cubeOwner,
    };
    game = gameFromPosition(pos, match);
    moves = [];
    testVerdict = null;
    testHintShown = false;
    hoveredPlay = null;
    turnStartGame = BackgammonGame.restore(game.save());
    appendBranch(`Rolled ${d1}-${d2}`, base.turn, [d1, d2], game.save(), match, lastTurn);
    feel.roll();
    render(true);
    void analyzePosition();
  }

  function endTurn(): void {
    if (game.turnPhase !== "move") return;
    const mover = game.turn;
    const rolled = [...game.dice];
    const played = [...moves];
    const notation = describePlay(played, mover) || "No move";
    lastTurn = { player: mover, moves: played };
    moves = [];
    if (game.getLegalMoves().length === 0) {
      game.endTurn(mover);
    } else {
      const s = game.save().state;
      game = gameFromPosition({ ...s, turn: opponentOf(s.turn), dice: [] }, match);
    }
    turnStartGame = null;
    rankedPlays = [];
    testVerdict = null;
    testHintShown = false;
    hoveredPlay = null;
    appendBranch(notation, mover, rolled, game.save(), match, lastTurn);
    feel.turn();
    render();
    void analyzePosition();
  }

  function undo(): void {
    if (testVerdict) {
      if (turnStartGame) game = BackgammonGame.restore(turnStartGame.save());
      moves = [];
      testVerdict = null;
      feel.click();
      render();
      return;
    }
    if (moves.length > 0) {
      undoLast(game, moves);
      moves.pop();
      feel.click();
      render();
      return;
    }
    if (current.parent) jumpTo(current.parent);
  }

  function stepForward(): void {
    const next = current.children[current.activeChild];
    if (next) jumpTo(next);
  }

  function playRanked(index: number): void {
    const entry = rankedPlays[index];
    if (!entry || !turnStartGame) return;
    game = BackgammonGame.restore(turnStartGame.save());
    moves = [];
    playSteps(entry.moves);
  }

  // ------------------------------------------------------------------
  // Engine analysis (on-device + sticky optional GNU Backgammon)
  // ------------------------------------------------------------------

  function currentXgid(): string {
    const src = game.turnPhase === "move" && turnStartGame ? turnStartGame.save().state : game.save().state;
    return encodeXgid(src, match);
  }

  async function analyzePosition(): Promise<void> {
    if (mode === "edit") return;
    const id = ++evalId;
    isThinking = true;
    evalError = "";
    clearTimeout(gnubgTimer);
    gnubgError = "";

    // Sticky GNU Backgammon: hit client cache immediately, or debounce a fresh request
    const xgid = currentXgid();
    if (hasGnubg && gnubgEnabled && mode === "live") {
      const cached = gnubgCache.get(xgid);
      if (cached) {
        gnubgResult = cached;
        gnubgLoading = false;
      } else {
        gnubgResult = null;
        gnubgLoading = true;
        gnubgTimer = window.setTimeout(() => void askGnubg(id, xgid), GNUBG_DEBOUNCE_MS);
      }
    } else {
      gnubgResult = gnubgCache.get(xgid) ?? null;
      gnubgLoading = false;
    }

    renderSidePanel();
    try {
      if (game.turnPhase === "roll") {
        rankedPlays = [];
        const result = await think("position", game, match);
        if (id !== evalId) return;
        preRollEval = result;
      } else if (game.turnPhase === "move" && turnStartGame) {
        const list = await think("rankPlays", turnStartGame, match);
        if (id !== evalId) return;
        rankedPlays = list;
        hoveredPlay = null;
      }
      isThinking = false;
      render();
    } catch (error) {
      console.error(error);
      if (id !== evalId) return;
      isThinking = false;
      evalError = "Engine analysis failed. Try again.";
      renderSidePanel();
    }
  }

  async function askGnubg(id = evalId, xgid = currentXgid()): Promise<void> {
    const cached = gnubgCache.get(xgid);
    if (cached) {
      gnubgResult = cached;
      gnubgLoading = false;
      gnubgError = "";
      renderSidePanel();
      return;
    }
    gnubgLoading = true;
    gnubgError = "";
    renderSidePanel();
    try {
      const response = await fetch("/api/analyze/gnubg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xgid, plies: 2 }),
      });
      const raw = await response.text();
      let data: (GnubgResult & { message?: string; error?: string }) | null = null;
      try {
        data = JSON.parse(raw) as GnubgResult & { message?: string; error?: string };
      } catch {
        // Non-JSON upstream error
      }
      if (id !== evalId) return;
      if (!response.ok || !data) throw new Error(data?.message ?? data?.error ?? "GNU Backgammon didn't answer. Please try again.");
      gnubgCache.set(xgid, data);
      if (gnubgCache.size > 100) gnubgCache.delete(gnubgCache.keys().next().value!);
      gnubgResult = data;
    } catch (error) {
      if (id !== evalId) return;
      gnubgError = error instanceof Error ? error.message : "GNU Backgammon didn't answer.";
    } finally {
      if (id === evalId) {
        gnubgLoading = false;
        renderSidePanel();
      }
    }
  }

  async function checkTestMove(): Promise<void> {
    if (!turnStartGame || game.getLegalMoves().length > 0) return;
    const id = ++evalId;
    isThinking = true;
    evalError = "";
    renderSidePanel();
    try {
      const played = [...moves];
      const result = await think("play", turnStartGame, match, { played });
      if (id !== evalId) return;
      testVerdict = { loss: result.loss, best: result.best, played };
      game = BackgammonGame.restore(turnStartGame.save());
      moves = [];
      isThinking = false;
      const v = verdictOf({ loss: result.loss });
      if (v === "best" || v === "fine") feel.win();
      else feel.turn();
      render();
    } catch (error) {
      console.error(error);
      if (id !== evalId) return;
      isThinking = false;
      evalError = "Checking didn't work. Try again.";
      renderSidePanel();
    }
  }

  // ------------------------------------------------------------------
  // Edit board mode
  // ------------------------------------------------------------------

  function openEdit(): void {
    dicePopover.hidden = true;
    const s = game.save().state;
    editDraft = {
      points: [...s.points],
      whiteBar: s.whiteBar,
      blackBar: s.blackBar,
      whiteOff: s.whiteOff,
      blackOff: s.blackOff,
      turn: s.turn,
      dice: [],
      doublingCube: s.doublingCube,
      cubeOwner: s.cubeOwner,
      match: { ...match },
    };
    mode = "edit";
    render();
  }

  function recomputeOff(d: DecodedXgid): void {
    let w = d.whiteBar;
    let b = d.blackBar;
    for (const v of d.points) {
      if (v > 0) w += v;
      else if (v < 0) b += -v;
    }
    d.whiteOff = Math.max(0, 15 - w);
    d.blackOff = Math.max(0, 15 - b);
  }

  function editPlace(place: Place, isRemove: boolean): void {
    if (!editDraft) return;
    const d = editDraft;
    if (place === "off") return;
    if (place === "bar") {
      if (isRemove) {
        if (editTool === "black" && d.blackBar > 0) d.blackBar--;
        else if (d.whiteBar > 0) d.whiteBar--;
        else if (d.blackBar > 0) d.blackBar--;
      } else if (editTool === "white" && d.whiteOff > 0) {
        d.whiteBar++;
      } else if (editTool === "black" && d.blackOff > 0) {
        d.blackBar++;
      }
      recomputeOff(d);
      feel.click();
      render();
      return;
    }

    const cur = d.points[place];
    if (isRemove) {
      if (cur !== 0) d.points[place] = cur - Math.sign(cur);
    } else {
      const sign = editTool === "white" ? 1 : -1;
      const available = sign === 1 ? d.whiteOff : d.blackOff;
      if (cur !== 0 && Math.sign(cur) !== sign) {
        d.points[place] = cur - Math.sign(cur);
      } else if (available > 0) {
        d.points[place] = cur + sign;
      }
    }
    recomputeOff(d);
    feel.click();
    render();
  }

  function finishEdit(): void {
    if (!editDraft || editDraft.whiteOff === 15 || editDraft.blackOff === 15) return;
    match = { ...editDraft.match };
    game = gameFromPosition(editDraft, match);
    moves = [];
    lastTurn = null;
    turnStartGame = null;
    rankedPlays = [];
    preRollEval = null;
    testVerdict = null;
    testHintShown = false;
    hoveredPlay = null;
    editDraft = null;
    mode = "live";
    resetTree("Edited position", null, []);
    render();
    void analyzePosition();
  }

  // ------------------------------------------------------------------
  // XGID Share / Import Dialog
  // ------------------------------------------------------------------

  function openXgidDialog(): void {
    const src = mode === "edit" && editDraft ? editDraft : game.save().state;
    const activeMatch = mode === "edit" && editDraft ? editDraft.match : match;
    const xgid = encodeXgid(src, activeMatch);
    const link = `${location.origin}/board?mode=analyze#xgid=${encodeURIComponent(xgid.replace(/^XGID=/, ""))}`;

    const out = find<HTMLInputElement>("xgid-out");
    const linkOut = find<HTMLInputElement>("xgid-link");
    const pasteIn = find<HTMLInputElement>("xgid-in");
    const status = find("xgid-status");
    out.value = xgid;
    linkOut.value = link;
    pasteIn.value = "";
    status.textContent = "";
    status.className = "xgid-status";
    xgidDialog.showModal();
  }

  shareHeaderBtn.addEventListener("click", openXgidDialog);
  find("xgid-copy").addEventListener("click", async () => {
    const msg = await share("", find<HTMLInputElement>("xgid-out").value, true);
    find("xgid-status").textContent = msg ? `${msg} XGID.` : "";
  });
  find("xgid-copy-link").addEventListener("click", async () => {
    const msg = await share("Analyze this backgammon position: ", find<HTMLInputElement>("xgid-link").value, true);
    find("xgid-status").textContent = msg ? `${msg} link.` : "";
  });
  find<HTMLFormElement>("xgid-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const raw = find<HTMLInputElement>("xgid-in").value;
    const decoded = decodeXgid(raw);
    const status = find("xgid-status");
    if (!decoded) {
      status.textContent = "Couldn't read that XGID or link. Check the format and try again.";
      status.className = "xgid-status problem";
      return;
    }
    match = { ...decoded.match };
    game = gameFromPosition(decoded, match);
    moves = [];
    lastTurn = null;
    turnStartGame = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
    rankedPlays = [];
    preRollEval = null;
    testVerdict = null;
    testHintShown = false;
    hoveredPlay = null;
    editDraft = null;
    if (mode === "edit") mode = "live";
    resetTree(decoded.dice.length === 2 ? `Loaded (${decoded.dice.join("-")})` : "Loaded position", decoded.dice.length === 2 ? decoded.turn : null, decoded.dice);
    xgidDialog.close();
    render();
    void analyzePosition();
  });
  find("xgid-close").addEventListener("click", () => xgidDialog.close());

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------

  function drawCurrentTrail(): void {
    if (mode === "edit") {
      board.showTrail(game.turn, []);
      return;
    }
    if (testVerdict && turnStartGame) {
      const bestSteps = withHits(turnStartGame, testVerdict.best).map(asStep);
      const playedSteps = withHits(turnStartGame, testVerdict.played).map(asStep);
      const isBest = verdictOf({ loss: testVerdict.loss }) === "best";
      board.compare(turnStartGame.turn, bestSteps, isBest ? null : playedSteps);
      return;
    }
    if (mode === "live" && game.turnPhase === "move" && turnStartGame && hoveredPlay !== null && rankedPlays[hoveredPlay]) {
      const preview = withHits(turnStartGame, rankedPlays[hoveredPlay].moves).map(asStep);
      board.showTrail(turnStartGame.turn, preview, true);
      return;
    }
    if (moves.length > 0) {
      board.showTrail(game.turn, moves.map(asStep));
      return;
    }
    if (mode === "live" && game.turnPhase === "move" && turnStartGame && rankedPlays[0]) {
      const preview = withHits(turnStartGame, rankedPlays[0].moves).map(asStep);
      board.showTrail(turnStartGame.turn, preview, true);
      return;
    }
    if (lastTurn) {
      board.showTrail(lastTurn.player, lastTurn.moves.map(asStep));
      return;
    }
    board.showTrail(game.turn, []);
  }

  function render(isNewRoll = false): void {
    const displayGame = mode === "edit" && editDraft ? gameFromPosition(editDraft, editDraft.match) : game;
    const displayMatch = mode === "edit" && editDraft ? editDraft.match : match;
    const now = displayGame.serialize();
    board.show(now);
    board.showDice(now.dice, now.remainingDice, now.turn, isNewRoll);
    const movable = mode === "edit" || testVerdict ? [] : now.legalMoves.map((m) => placeOf(m.from, "from"));
    board.markMovable(movable);
    drawCurrentTrail();
    showPlayers(now, displayMatch, { white: "White", black: "Black" }, mode !== "edit");
    renderControls();
    renderSidePanel();
  }

  function renderControls(): void {
    controlsEl.replaceChildren();
    if (mode === "edit" && editDraft) {
      const wOn = 15 - editDraft.whiteOff;
      const bOn = 15 - editDraft.blackOff;
      const canFinish = wOn > 0 && bOn > 0;
      const row = el("div", "buttons");
      row.append(
        btn(`White (${wOn}/15)`, editTool === "white" ? "quiet active" : "quiet", () => { editTool = "white"; renderControls(); }),
        btn(`Black (${bOn}/15)`, editTool === "black" ? "quiet active" : "quiet", () => { editTool = "black"; renderControls(); }),
        btn("Remove", editTool === "remove" ? "quiet active" : "quiet", () => { editTool = "remove"; renderControls(); }),
        btn("Start", "quiet", () => {
          editDraft!.points = createInitialPoints();
          editDraft!.whiteBar = editDraft!.blackBar = 0;
          recomputeOff(editDraft!);
          render();
        }),
        btn("Clear", "quiet", () => {
          editDraft!.points = new Array<number>(24).fill(0);
          editDraft!.whiteBar = editDraft!.blackBar = 0;
          recomputeOff(editDraft!);
          render();
        }),
        btn("Done", "go", finishEdit, !canFinish),
      );
      controlsEl.append(row);
      return;
    }

    const row = el("div", "buttons");
    const canBack = moves.length > 0 || current.parent !== null || testVerdict !== null;
    const canForward = moves.length === 0 && !testVerdict && current.children.length > 0;

    if (mode === "test" && game.turnPhase === "move") {
      row.append(
        btn("\u25c0", "quiet arrow", undo, !canBack),
        btn("Hint", "quiet", () => { testHintShown = true; renderSidePanel(); }, testHintShown || Boolean(testVerdict) || !rankedPlays.length),
        btn("Pick dice", "quiet", () => { dicePopover.hidden = !dicePopover.hidden; }),
        testVerdict
          ? btn("Next roll", "go", () => {
              if (turnStartGame) {
                game = BackgammonGame.restore(turnStartGame.save());
                for (const m of testVerdict!.played) game.makeMove(game.turn, m.from, m.to);
                moves = withHits(turnStartGame, testVerdict!.played);
              }
              endTurn();
            })
          : btn("Check move", "go", () => void checkTestMove(), game.getLegalMoves().length > 0 || isThinking),
      );
      controlsEl.append(row);
      return;
    }

    const backBtn = btn("\u25c0\uFE0E", "quiet arrow", undo, !canBack);
    backBtn.setAttribute("aria-label", "Step back");
    const fwdBtn = btn("\u25b6\uFE0E", "quiet arrow", stepForward, !canForward);
    fwdBtn.setAttribute("aria-label", "Step forward");
    row.append(
      backBtn,
      fwdBtn,
      btn("Pick dice", "quiet", () => { dicePopover.hidden = !dicePopover.hidden; }),
      btn("Edit board", "quiet", openEdit),
      game.turnPhase === "roll"
        ? btn("Roll dice", "go", rollRandom)
        : btn(game.getLegalMoves().length === 0 ? "End turn" : "Next turn", "go", endTurn),
    );
    controlsEl.append(row);
  }

  function renderSidePanel(): void {
    panelEl.replaceChildren();

    if (mode === "edit" && editDraft) {
      panelEl.append(buildEditPanel(editDraft));
      return;
    }

    // Top summary card: Live / Test toggle + Match score chip + Win bar
    const topCard = el("section", "analyze-card");
    const bar = el("div", "analyze-bar");
    const seg = el("div", "analyze-seg",
      btn("Live hints", mode === "live" ? "on" : "", () => { mode = "live"; testVerdict = null; render(); }),
      btn("Test myself", mode === "test" ? "on" : "", () => { mode = "test"; testVerdict = null; testHintShown = false; render(); }),
    );
    const scoreText = `${match.whiteScore}\u2013${match.blackScore} to ${match.length}${match.isCrawfordGame ? " \u00b7 Cr" : ""} \u00b7 Cube ${game.doublingCube}`;
    const scoreBtn = btn(scoreText, "score-chip", openEdit);
    bar.append(seg, scoreBtn);
    topCard.append(bar);

    const chances = currentChances();
    if (chances) {
      const turn = turnStartGame?.turn ?? game.turn;
      const whiteWin = turn === "white" ? chances.win : 1 - chances.win;
      const whiteGammon = turn === "white" ? chances.winGammon : chances.loseGammon;
      const blackGammon = turn === "white" ? chances.loseGammon : chances.winGammon;
      const winLine = el("div", "win-meta",
        el("span", "", `White ${percent(whiteWin)}`, el("small", "", ` (${Math.round(whiteGammon * 100)}% G)`)),
        el("span", "", `Black ${percent(1 - whiteWin)}`, el("small", "", ` (${Math.round(blackGammon * 100)}% G)`)),
      );
      const meter = el("div", "win-meter");
      const fill = el("div", "win-fill");
      fill.style.width = `${Math.max(2, Math.min(98, whiteWin * 100)).toFixed(1)}%`;
      meter.append(fill);
      topCard.append(winLine, meter);
    }
    panelEl.append(topCard);

    // Main analysis card
    const card = el("section", "analyze-card");
    if (evalError) {
      card.append(el("p", "analyze-note", evalError), btn("Try again", "quiet", () => void analyzePosition()));
      panelEl.append(card);
    } else if (game.turnPhase === "roll") {
      card.append(...buildCubeCard());
      panelEl.append(card);
    } else if (mode === "test") {
      card.append(...buildTestCard());
      panelEl.append(card);
    } else {
      card.append(...buildRankedCard());
      panelEl.append(card);
    }

    if (hasGnubg && mode === "live") panelEl.append(buildGnubgCard());

    const line = activeLine();
    if (line.length > 1 || root.children.length > 0) {
      panelEl.append(buildMovesCard(line));
    }
  }

  function currentChances(): Chances | null {
    if (game.turnPhase === "roll") return preRollEval?.chances ?? null;
    const idx = hoveredPlay ?? 0;
    if (rankedPlays.length > 0) return rankedPlays[idx]?.chances ?? rankedPlays[0].chances;
    return preRollEval?.chances ?? null;
  }

  function buildCubeCard(): Node[] {
    const turnName = game.turn === "white" ? "White" : "Black";
    const head = el("div", "analyze-head", el("h2", "", `${turnName} to roll`), el("span", "", isThinking ? "Thinking..." : ""));
    if (!preRollEval) return [head, el("p", "analyze-note", isThinking ? "Evaluating position..." : "Roll or pick dice to see top moves.")];

    const { advice, chances } = preRollEval;
    const mayDouble = canDouble(game);
    const badgeText = !mayDouble ? "Cube unavailable"
      : advice.isTooGood ? "Too good to double"
      : !advice.shouldDouble ? "No double"
      : advice.shouldTake ? "Double \u00b7 Take"
      : "Double \u00b7 Drop";
    const badgeClass = !mayDouble ? "badge-muted" : advice.shouldDouble ? "badge-best" : "badge-muted";
    const badge = el("span", `analyze-badge ${badgeClass}`, badgeText);
    head.lastChild!.replaceWith(badge);

    const rows = el("div", "cube-rows");
    const bestVal = mayDouble ? Math.max(advice.noDouble, Math.min(advice.doubleTake, advice.doubleDrop)) : advice.noDouble;
    const addRow = (label: string, value: number, isBest: boolean) => {
      const diff = value - bestVal;
      const diffText = isBest ? "" : ` (${diff >= 0 ? "+" : ""}${(diff * 100).toFixed(1)}%)`;
      rows.append(el("div", `cube-row ${isBest ? "best" : ""}`, el("span", "", label), el("b", "", `${(value * 100).toFixed(1)}%${diffText}`)));
    };
    addRow("No double", advice.noDouble, !mayDouble || !advice.shouldDouble);
    if (mayDouble) {
      addRow("Double / Take", advice.doubleTake, advice.shouldDouble && advice.shouldTake);
      addRow("Double / Drop", advice.doubleDrop, advice.shouldDouble && !advice.shouldTake);
    }

    const note = !mayDouble
      ? `${turnName} has a ${percent(chances.win)} chance to win this game.`
      : advice.isTooGood
        ? `${turnName} is too good to double (${percent(chances.winGammon)} gammon chance) \u2014 play on.`
        : advice.shouldDouble
          ? `${turnName} should double; ${opponentOf(game.turn) === "white" ? "White" : "Black"} should ${advice.shouldTake ? "take" : "drop"}.`
          : `Not a double yet (${percent(chances.win)} to win).`;
    return [head, rows, el("p", "analyze-note", note)];
  }

  function buildRankedCard(): Node[] {
    const turnName = (turnStartGame?.turn ?? game.turn) === "white" ? "White" : "Black";
    const diceText = game.dice.join("-");
    const head = el("div", "analyze-head", el("h2", "", `Top moves for ${turnName} (${diceText})`), el("span", "", isThinking ? "Thinking..." : "Click to play"));
    if (isThinking && rankedPlays.length === 0) return [head, el("p", "analyze-note", "Analyzing legal plays...")];
    if (rankedPlays.length === 0) return [head, el("p", "analyze-note", "No legal moves.")];

    const bestScore = rankedPlays[0].score;
    const list = el("ol", "play-list");
    rankedPlays.forEach((entry, i) => {
      const steps = turnStartGame ? withHits(turnStartGame, entry.moves) : [];
      const notation = describePlay(steps, turnStartGame?.turn ?? game.turn) || "No move";
      const diff = entry.score - bestScore;
      const diffText = i === 0 ? "Best" : `\u2212${Math.abs(diff).toFixed(3)}`;
      const item = el("li", "");
      const row = el("button", `play-row ${i === 0 ? "selected" : ""}`) as HTMLButtonElement;
      row.append(
        el("span", `play-rank ${i === 0 ? "top" : ""}`, String(i + 1)),
        el("b", "play-notation", notation),
        el("span", "play-stats", el("em", i === 0 ? "top" : "", diffText), el("small", "", `${percent(entry.chances.win)} win`)),
      );
      const preview = () => {
        hoveredPlay = i;
        drawCurrentTrail();
      };
      const clearPreview = () => {
        if (hoveredPlay !== i) return;
        hoveredPlay = null;
        drawCurrentTrail();
      };
      row.addEventListener("mouseenter", preview);
      row.addEventListener("focus", preview);
      row.addEventListener("mouseleave", clearPreview);
      row.addEventListener("blur", clearPreview);
      row.addEventListener("click", () => playRanked(i));
      item.append(row);
      list.append(item);
    });
    const tip = el("p", "analyze-note", moves.length > 0 ? "Tap End turn to record this move, or click another play." : "Hover a move to preview arrows; click to play it.");
    return [head, list, tip];
  }

  function buildGnubgCard(): HTMLElement {
    const card = el("section", "analyze-card");
    const statusOrToggle = gnubgEnabled
      ? btn(gnubgLoading ? "Thinking..." : "Turn off", "gnubg-toggle", () => {
          gnubgEnabled = false;
          clearTimeout(gnubgTimer);
          gnubgLoading = false;
          renderSidePanel();
        })
      : el("span", "", gnubgLoading ? "Waking container..." : "");
    card.append(el("div", "analyze-head", el("h2", "", "GNU Backgammon (2-ply)"), statusOrToggle));

    if (gnubgError) card.append(el("p", "analyze-note", gnubgError));
    if (gnubgResult?.kind === "play") {
      const list = el("ol", "play-list");
      for (const play of gnubgResult.plays) {
        const diffText = play.rank === 1 ? `${play.equity >= 0 ? "+" : ""}${play.equity.toFixed(3)}` : `${play.diff.toFixed(3)}`;
        const row = el("div", `play-row ${play.rank === 1 ? "selected" : ""}`,
          el("span", `play-rank ${play.rank === 1 ? "top" : ""}`, String(play.rank)),
          el("b", "play-notation", play.notation),
          el("span", "play-stats",
            el("em", play.rank === 1 ? "top" : "", diffText),
            el("small", "", play.chances ? `${percent(play.chances.win)} win` : `${play.ply}-ply`),
          ),
        );
        list.append(el("li", "", row));
      }
      card.append(list);
    } else if (gnubgResult?.kind === "cube") {
      const rows = el("div", "cube-rows");
      gnubgResult.rows.forEach((row, i) => {
        const diffText = i === 0 ? "" : ` (${row.diff >= 0 ? "+" : ""}${row.diff.toFixed(3)})`;
        rows.append(el("div", `cube-row ${i === 0 ? "best" : ""}`, el("span", "", row.label), el("b", "", `${row.equity >= 0 ? "+" : ""}${row.equity.toFixed(3)}${diffText}`)));
      });
      card.append(el("p", "analyze-note hint-line", gnubgResult.action), rows);
    } else if (!gnubgEnabled && !gnubgLoading) {
      card.append(btn("Ask GNU Backgammon", "quiet", () => {
        gnubgEnabled = true;
        void askGnubg();
      }));
    } else if (gnubgLoading) {
      card.append(el("p", "analyze-note", "Analyzing with GNU Backgammon..."));
    }
    return card;
  }

  function buildMovesCard(line: MoveNode[]): HTMLElement {
    const card = el("section", "analyze-card");
    card.append(el("div", "analyze-head", el("h2", "", "Moves"), el("span", "", "Click to jump or branch")));
    const list = el("ol", "move-tree");
    line.forEach((node, idx) => {
      const li = el("li", "");
      const row = el("button", "move-item") as HTMLButtonElement;
      if (node === current) row.setAttribute("aria-current", "step");
      const side = node.player === "white" ? "W" : node.player === "black" ? "B" : "";
      const dice = node.dice.length === 2 ? node.dice.join("-") : "";
      row.append(
        el("span", "move-num", idx === 0 ? "" : `${idx}.`),
        el("span", `move-side ${node.player ?? ""}`, side),
        el("span", "move-dice", dice),
        el("b", "move-label", node.label),
      );
      row.addEventListener("click", () => jumpTo(node));
      li.append(row);

      // Show compact branch switcher pills whenever this node has multiple continuations
      if (node.children.length > 1) {
        const pills = el("div", "branch-pills");
        node.children.forEach((child, ci) => {
          const pill = btn(ci === 0 ? `Main: ${child.label}` : `Line ${ci + 1}: ${child.label}`, ci === node.activeChild ? "branch-pill on" : "branch-pill", () => {
            node.activeChild = ci;
            jumpTo(child);
          });
          pills.append(pill);
        });
        li.append(pills);
      }
      list.append(li);
    });
    card.append(list);
    return card;
  }

  function buildTestCard(): Node[] {
    const turnName = (turnStartGame?.turn ?? game.turn) === "white" ? "White" : "Black";
    const diceText = game.dice.join("-");
    if (!testVerdict) {
      const head = el("div", "analyze-head", el("h2", "", `${turnName} to play ${diceText}`), el("span", "", "Rankings hidden"));
      const nodes: Node[] = [head, el("p", "analyze-note", "Play your move on the board, then tap Check move to see how it compares to the engine's best.")];
      if (testHintShown && rankedPlays[0] && turnStartGame) {
        const bestNotation = describePlay(withHits(turnStartGame, rankedPlays[0].moves), turnStartGame.turn);
        nodes.push(el("p", "analyze-note hint-line", `Hint: best move is ${bestNotation}.`));
      }
      return nodes;
    }

    const v = verdictOf({ loss: testVerdict.loss });
    const sign = el("i", `sign ${v}`, SIGNS[v]);
    const head = el("div", "analyze-head", el("div", "verdict-title", sign, el("h2", "", VERDICT_LABEL[v])), el("span", "", testVerdict.loss < 0.005 ? "0.000" : `\u2212${testVerdict.loss.toFixed(3)}`));
    const bestText = turnStartGame ? describePlay(withHits(turnStartGame, testVerdict.best), turnStartGame.turn) : "";
    const playedText = turnStartGame ? describePlay(withHits(turnStartGame, testVerdict.played), turnStartGame.turn) : "";
    const isGood = v === "best" || playedText === bestText;
    const choices = el("div", "choices",
      el("div", `choice ${isGood ? "good" : "bad"}`, el("small", "", "You played"), el("b", "", playedText || "No move")),
      ...(isGood ? [] : [el("div", "choice good", el("small", "", "Best move"), el("b", "", bestText || "No move"))]),
    );
    return [head, choices, el("p", "analyze-note", "Tap back to try again, or Next roll to continue.")];
  }

  function buildEditPanel(d: DecodedXgid): HTMLElement {
    const card = el("section", "analyze-card");
    card.append(
      el("h2", "", "Position setup"),
      el("p", "analyze-note", "Tap any point or the bar to place checkers (right-click or Shift-click to remove). Remaining checkers are borne off."),
    );

    const grid = el("div", "edit-grid");

    const turnSel = selectField("To play", [
      { value: "white", label: "White" },
      { value: "black", label: "Black" },
    ], d.turn, (val) => { d.turn = val as PlayerColor; render(); });

    const cubeSel = selectField("Cube", [1, 2, 4, 8, 16, 32, 64].map((v) => ({ value: String(v), label: v === 1 ? "Centered (1)" : String(v) })), String(d.doublingCube), (val) => {
      d.doublingCube = Number(val);
      if (d.doublingCube === 1) d.cubeOwner = "none";
      else if (d.cubeOwner === "none") d.cubeOwner = "white";
      render();
    });

    const ownerSel = selectField("Cube owner", [
      { value: "none", label: "Centered" },
      { value: "white", label: "White" },
      { value: "black", label: "Black" },
    ], d.cubeOwner, (val) => {
      d.cubeOwner = val as CubeOwner;
      if (d.cubeOwner === "none") d.doublingCube = 1;
      else if (d.doublingCube === 1) d.doublingCube = 2;
      render();
    });

    const lenSel = selectField("Match to", MATCH_LENGTHS.map((l) => ({ value: String(l), label: `${l} ${l === 1 ? "point" : "points"}` })), String(d.match.length), (val) => {
      const length = Number(val) as MatchLength;
      d.match.length = length;
      d.match.whiteScore = Math.min(d.match.whiteScore, length - 1);
      d.match.blackScore = Math.min(d.match.blackScore, length - 1);
      if (length === 1) d.match.isCrawfordGame = false;
      render();
    });

    const whiteScoreSel = selectField("White score", Array.from({ length: d.match.length }, (_, i) => ({ value: String(i), label: String(i) })), String(d.match.whiteScore), (val) => {
      d.match.whiteScore = Number(val);
      render();
    });

    const blackScoreSel = selectField("Black score", Array.from({ length: d.match.length }, (_, i) => ({ value: String(i), label: String(i) })), String(d.match.blackScore), (val) => {
      d.match.blackScore = Number(val);
      render();
    });

    grid.append(turnSel, lenSel, whiteScoreSel, blackScoreSel, cubeSel, ownerSel);
    card.append(grid);

    const crawfordAllowed = d.match.length > 1 && (d.match.length - d.match.whiteScore === 1 || d.match.length - d.match.blackScore === 1);
    const crawfordLabel = el("label", "switch");
    const crawfordInput = document.createElement("input");
    crawfordInput.type = "checkbox";
    crawfordInput.checked = d.match.isCrawfordGame && crawfordAllowed;
    crawfordInput.disabled = !crawfordAllowed;
    crawfordInput.addEventListener("change", () => { d.match.isCrawfordGame = crawfordInput.checked; render(); });
    crawfordLabel.append(crawfordInput, "Crawford game (no cube)");
    card.append(crawfordLabel);

    card.append(btn("Load or copy XGID...", "quiet", openXgidDialog));
    return card;
  }

  // Menu & keyboard shortcuts
  find("menu").addEventListener("click", () => find<HTMLDialogElement>("options").showModal());
  addEventListener("keydown", (event) => {
    if (document.querySelector("dialog[open]")) return;
    if (event.key === "Escape" && !dicePopover.hidden) { dicePopover.hidden = true; return; }
    if (event.key === "ArrowLeft" && mode !== "edit") undo();
    else if (event.key === "ArrowRight" && mode !== "edit") stepForward();
    else if (event.key === " " && mode !== "edit" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      if (game.turnPhase === "roll") rollRandom();
      else if (mode === "live") endTurn();
    }
  });

  render();
  void analyzePosition();
}

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function btn(label: string, className: string, act: () => void, disabled = false): HTMLButtonElement {
  const button = el("button", className, label) as HTMLButtonElement;
  button.type = "button";
  button.disabled = disabled;
  button.addEventListener("click", act);
  return button;
}

function selectField(label: string, options: { value: string; label: string }[], value: string, onChange: (val: string) => void): HTMLElement {
  const wrap = el("label", "edit-field", el("span", "", label));
  const select = document.createElement("select");
  for (const opt of options) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === value) o.selected = true;
    select.append(o);
  }
  select.addEventListener("change", () => onChange(select.value));
  wrap.append(select);
  return wrap;
}
