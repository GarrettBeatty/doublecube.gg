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

interface Snapshot {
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

/** Standalone analysis & practice board: play both sides, pick dice, edit positions, and import/share XGIDs. */
export function start(request: URLSearchParams): void {
  const fromUrl = decodeXgid(location.hash || request.get("xgid") || "");
  const initial = fromUrl ?? initialDecoded(5);

  let match: SavedMatch = { ...initial.match };
  let game: BackgammonGame = gameFromPosition(initial, match);
  let moves: PlayedMove[] = [];
  let lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null = null;
  let history: Snapshot[] = [];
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
  let selectedPlay = 0;
  let testVerdict: { loss: number; best: Move[]; played: Move[] } | null = null;
  let testHintShown = false;
  let hasGnubg = false;
  let gnubgLoading = false;
  let gnubgError = "";
  let gnubgResult: GnubgResult | null = null;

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
  // Gameplay & rolling
  // ------------------------------------------------------------------

  function pushHistory(): void {
    history.push({ game: game.save(), match: { ...match }, lastTurn: lastTurn ? { player: lastTurn.player, moves: [...lastTurn.moves] } : null });
    if (history.length > 60) history.shift();
  }

  function playSteps(steps: Move[]): void {
    const player = game.turn;
    for (const { from, to } of steps) {
      const hits = !isOff(to) && game.points[to] === (player === "white" ? -1 : 1);
      const { gameOver } = game.makeMove(player, from, to);
      moves.push({ from, to, hits });
      (hits ? feel.hit : isOff(to) ? feel.off : feel.move)();
      if (gameOver) {
        // In analysis mode, keep the final board visible and allow undo/reset.
        break;
      }
    }
    testVerdict = null;
    render();
  }

  function rollRandom(): void {
    const rollDie = () => Math.floor(Math.random() * 6) + 1;
    applyRoll(rollDie(), rollDie());
  }

  function applyRoll(d1: number, d2: number): void {
    if (mode === "edit") return;
    pushHistory();
    // If already mid-turn (re-picking dice), reset to the turn's starting position first.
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
    selectedPlay = 0;
    turnStartGame = BackgammonGame.restore(game.save());
    feel.roll();
    render(true);
    void analyzePosition();
  }

  function endTurn(): void {
    if (game.turnPhase !== "move") return;
    pushHistory();
    lastTurn = { player: game.turn, moves: [...moves] };
    moves = [];
    if (game.getLegalMoves().length === 0) {
      game.endTurn(game.turn);
    } else {
      // Allow advancing turn even if player didn't move (e.g. exploring opponent roll)
      const s = game.save().state;
      game = gameFromPosition({ ...s, turn: opponentOf(s.turn), dice: [] }, match);
    }
    turnStartGame = null;
    rankedPlays = [];
    testVerdict = null;
    testHintShown = false;
    selectedPlay = 0;
    feel.turn();
    render();
    void analyzePosition();
  }

  function undo(): void {
    if (testVerdict) {
      // Restore turnStartGame so user can try again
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
    const prev = history.pop();
    if (!prev) return;
    game = BackgammonGame.restore(prev.game);
    match = { ...prev.match };
    lastTurn = prev.lastTurn;
    moves = [];
    turnStartGame = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
    testVerdict = null;
    testHintShown = false;
    selectedPlay = 0;
    feel.click();
    render();
    void analyzePosition();
  }

  function playRanked(index: number): void {
    const entry = rankedPlays[index];
    if (!entry || !turnStartGame) return;
    game = BackgammonGame.restore(turnStartGame.save());
    moves = [];
    playSteps(entry.moves);
  }

  // ------------------------------------------------------------------
  // Engine analysis
  // ------------------------------------------------------------------

  async function analyzePosition(): Promise<void> {
    if (mode === "edit") return;
    const id = ++evalId;
    isThinking = true;
    evalError = "";
    gnubgResult = null;
    gnubgError = "";
    gnubgLoading = false;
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
        selectedPlay = 0;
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

  async function checkTestMove(): Promise<void> {
    if (!turnStartGame || game.getLegalMoves().length > 0) return;
    const id = ++evalId;
    isThinking = true;
    evalError = "";
    gnubgResult = null;
    gnubgError = "";
    gnubgLoading = false;
    renderSidePanel();
    try {
      const played = [...moves];
      const result = await think("play", turnStartGame, match, { played });
      if (id !== evalId) return;
      testVerdict = { loss: result.loss, best: result.best, played };
      // Show board from turnStart so red/green comparison arrows align cleanly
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
    pushHistory();
    match = { ...editDraft.match };
    game = gameFromPosition(editDraft, match);
    moves = [];
    lastTurn = null;
    turnStartGame = null;
    rankedPlays = [];
    preRollEval = null;
    testVerdict = null;
    testHintShown = false;
    editDraft = null;
    mode = "live";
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
    pushHistory();
    match = { ...decoded.match };
    game = gameFromPosition(decoded, match);
    moves = [];
    lastTurn = null;
    turnStartGame = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
    rankedPlays = [];
    preRollEval = null;
    testVerdict = null;
    testHintShown = false;
    editDraft = null;
    if (mode === "edit") mode = "live";
    xgidDialog.close();
    render();
    void analyzePosition();
  });
  find("xgid-close").addEventListener("click", () => xgidDialog.close());

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------

  function render(isNewRoll = false): void {
    const displayGame = mode === "edit" && editDraft ? gameFromPosition(editDraft, editDraft.match) : game;
    const displayMatch = mode === "edit" && editDraft ? editDraft.match : match;
    const now = displayGame.serialize();
    board.show(now);
    board.showDice(now.dice, now.remainingDice, now.turn, isNewRoll);
    const movable = mode === "edit" || testVerdict ? [] : now.legalMoves.map((m) => placeOf(m.from, "from"));
    board.markMovable(movable);

    // Trails
    if (mode === "edit") {
      board.showTrail(now.turn, []);
    } else if (testVerdict && turnStartGame) {
      const bestSteps = withHits(turnStartGame, testVerdict.best).map(asStep);
      const playedSteps = withHits(turnStartGame, testVerdict.played).map(asStep);
      const isBest = verdictOf({ loss: testVerdict.loss }) === "best";
      board.compare(turnStartGame.turn, bestSteps, isBest ? null : playedSteps);
    } else if (mode === "live" && game.turnPhase === "move" && turnStartGame && moves.length === 0 && rankedPlays[selectedPlay]) {
      const preview = withHits(turnStartGame, rankedPlays[selectedPlay].moves).map(asStep);
      board.showTrail(turnStartGame.turn, preview, true);
    } else if (moves.length > 0) {
      board.showTrail(game.turn, moves.map(asStep));
    } else if (lastTurn) {
      board.showTrail(lastTurn.player, lastTurn.moves.map(asStep));
    } else {
      board.showTrail(now.turn, []);
    }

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
    const canUndo = moves.length > 0 || history.length > 0 || testVerdict !== null;

    if (mode === "test" && game.turnPhase === "move") {
      row.append(
        btn("Undo", "quiet", undo, !canUndo),
        btn("Hint", "quiet", () => { testHintShown = true; renderSidePanel(); }, testHintShown || Boolean(testVerdict) || !rankedPlays.length),
        btn("Pick dice", "quiet", () => { dicePopover.hidden = !dicePopover.hidden; }),
        testVerdict
          ? btn("Next roll", "go", () => {
              // Play the best or user move and advance turn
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

    row.append(
      btn("Undo", "quiet", undo, !canUndo),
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
      return;
    }

    if (game.turnPhase === "roll") {
      card.append(...buildCubeCard());
    } else if (mode === "test") {
      card.append(...buildTestCard());
    } else {
      card.append(...buildRankedCard());
    }
    panelEl.append(card);
    if (hasGnubg && mode === "live") panelEl.append(buildGnubgCard());
  }

  async function askGnubg(): Promise<void> {
    const id = evalId;
    const src = game.turnPhase === "move" && turnStartGame ? turnStartGame.save().state : game.save().state;
    const xgid = encodeXgid(src, match);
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

  function buildGnubgCard(): HTMLElement {
    const card = el("section", "analyze-card");
    const head = el("div", "analyze-head", el("h2", "", "GNU Backgammon (2-ply)"), el("span", "", gnubgLoading ? "Waking container..." : ""));
    card.append(head);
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
    } else if (!gnubgLoading) {
      card.append(btn("Ask GNU Backgammon", "quiet", () => void askGnubg()));
    }
    return card;
  }

  function currentChances(): Chances | null {
    if (game.turnPhase === "roll") return preRollEval?.chances ?? null;
    if (rankedPlays.length > 0) return rankedPlays[selectedPlay]?.chances ?? rankedPlays[0].chances;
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
        ? `${turnName} is too good to double (${percent(chances.winGammon)} gammon chance) — play on.`
        : advice.shouldDouble
          ? `${turnName} should double; ${opponentOf(game.turn) === "white" ? "White" : "Black"} should ${advice.shouldTake ? "take" : "drop"}.`
          : `Not a double yet (${percent(chances.win)} to win).`;
    return [head, rows, el("p", "analyze-note", note)];
  }

  function buildRankedCard(): Node[] {
    const turnName = (turnStartGame?.turn ?? game.turn) === "white" ? "White" : "Black";
    const diceText = game.dice.join("-");
    const head = el("div", "analyze-head", el("h2", "", `Top moves for ${turnName} (${diceText})`), el("span", "", isThinking ? "Thinking..." : "Tap to preview"));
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
      const row = el("button", `play-row ${i === selectedPlay ? "selected" : ""}`) as HTMLButtonElement;
      row.append(
        el("span", `play-rank ${i === 0 ? "top" : ""}`, String(i + 1)),
        el("b", "play-notation", notation),
        el("span", "play-stats", el("em", i === 0 ? "top" : "", diffText), el("small", "", `${percent(entry.chances.win)} win`)),
      );
      row.addEventListener("click", () => {
        if (selectedPlay === i && moves.length === 0) {
          playRanked(i);
        } else {
          selectedPlay = i;
          if (turnStartGame) {
            game = BackgammonGame.restore(turnStartGame.save());
            moves = [];
          }
          render();
        }
      });
      item.append(row);
      list.append(item);
    });
    const tip = el("p", "analyze-note", moves.length > 0 ? "Tap End turn to continue, or Undo to try another line." : "Tap a move to preview its arrows; tap again to play it.");
    return [head, list, tip];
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
    return [head, choices, el("p", "analyze-note", "Tap Undo to try again, or Next roll to continue.")];
  }

  function buildEditPanel(d: DecodedXgid): HTMLElement {
    const card = el("section", "analyze-card");
    card.append(
      el("h2", "", "Position setup"),
      el("p", "analyze-note", "Tap any point or the bar to place checkers (right-click or Shift-click to remove). Remaining checkers are borne off."),
    );

    const grid = el("div", "edit-grid");

    // Turn
    const turnSel = selectField("To play", [
      { value: "white", label: "White" },
      { value: "black", label: "Black" },
    ], d.turn, (val) => { d.turn = val as PlayerColor; render(); });

    // Cube value
    const cubeSel = selectField("Cube", [1, 2, 4, 8, 16, 32, 64].map((v) => ({ value: String(v), label: v === 1 ? "Centered (1)" : String(v) })), String(d.doublingCube), (val) => {
      d.doublingCube = Number(val);
      if (d.doublingCube === 1) d.cubeOwner = "none";
      else if (d.cubeOwner === "none") d.cubeOwner = "white";
      render();
    });

    // Cube owner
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

    // Match length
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
