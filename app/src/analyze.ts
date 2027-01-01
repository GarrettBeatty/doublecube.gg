import type { Chances } from "../../server/src/engine/chances";
import type { SavedMatch } from "../../server/src/match";
import { MATCH_LENGTHS, type CubeOwner, type MatchLength, type Move, type PlayerColor } from "../../server/src/protocol";
import { EventType, type GameRecord } from "../../server/src/record";
import { BackgammonGame, canDouble, opponentOf } from "../../server/src/rules";
import { PositionEditor } from "./analysis/editor";
import { AnalysisEngine } from "./analysis/engine";
import { AnalysisTree, type MoveNode } from "./analysis/tree";
import { Board, indexOf, placeOf } from "./board";
import { describePlay } from "./engine/notation";
import { matchOf, verdictOf, type Decision, type Verdict } from "./engine/review";
import { skillOf, type SkillHistory } from "./engine/skill";
import { review as reviewGame, think } from "./engine/think";
import { decodeCompact, decodeXgid, encodeCompact, encodeXgid, gameFromPosition, initialDecoded, type DecodedXgid } from "./engine/xgid";
import { exercisesOf } from "./exercises";
import { feel } from "./feel";
import { finishedGames, saveSkill, type LocalRecord } from "./history";
import { checkDice } from "./online/check-dice";
import { matchAddress } from "./online/links";
import { server, ServerProblem } from "./online/server";
import { isOff, pathsFrom, quickMove, swapDice, targetsFrom, undoLast, withHits, type PlayedMove } from "./paths";
import { practise, type Practice } from "./practice";
import { ReviewPanel } from "./review-panel";
import { statistics } from "./statistics";
import { choicesOf, describeTrend } from "./review-words";
import { ask, asStep, find, percent, points, share, showPlayers } from "./screen";
import { SITE } from "./settings";
import { timelineOf, type Stop } from "./timeline";

interface GameContext {
  record: LocalRecord;
  stops: Stop[];
  viewer: PlayerColor | null;
  leave: () => void;
}

type Mode = "live" | "test" | "edit";

const ROLLS: [number, number][] = [];
for (let a = 6; a >= 1; a--) for (let b = a; b >= 1; b--) ROLLS.push([a, b]);

const PAUSES: Partial<Record<number, number>> = { [EventType.roll]: 1250, [EventType.double]: 1800, [EventType.take]: 1800 };
const MOVE_PAUSE = 800;
const TREND_BARS = 12;
/** How many of the best plays show beside a finished game before asking for more. */
const FEW_PLAYS = 3;

const SIGNS: Record<Verdict, string> = { best: "\u2713", fine: "\u2713", mistake: "?", blunder: "??" };
const VERDICT_LABEL: Record<Verdict, string> = { best: "Best move", fine: "Good move", mistake: "Mistake", blunder: "Blunder" };

// ------------------------------------------------------------------
// Entry points (unified for /a/<id>, ?mode=analyze, ?mode=replay, /j/CODE/N)
// ------------------------------------------------------------------

export async function start(request: URLSearchParams): Promise<void> {
  if (request.get("mode") !== "replay") {
    const shortId = /^\/a\/([A-Za-z0-9_-]{18})/.exec(location.pathname)?.[1];
    const fromUrl = (shortId ? decodeCompact(shortId) : null) ?? decodeXgid(location.hash || request.get("xgid") || "");
    openBoard(AnalysisTree.fromPosition(fromUrl ?? initialDecoded(5)), null);
    return;
  }
  const online = request.get("online");
  if (online) return startOwn(online);
  const leave = () => (request.get("from") === "game" ? location.replace(location.pathname) : location.assign(`${SITE}/games`));
  const record = finishedGames().find(({ finishedAt }) => String(finishedAt) === request.get("game"));
  if (!record) return ask("This game isn't here any more", "Only the last 50 games stay on this device.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  openGame(record, leave, record.whiteName === "You" ? "white" : record.blackName === "You" ? "black" : null);
}

async function startOwn(id: string): Promise<void> {
  try {
    const { record, color } = await server.ownGame(id);
    startShared(record, color, "");
  } catch (error) {
    ask("This game didn't open", error instanceof ServerProblem ? error.message : "Something went wrong.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  }
}

export function startShared(record: GameRecord, color: PlayerColor | null, code: string): void {
  const own = color && { [color === "white" ? "whiteName" : "blackName"]: "You" };
  const leave = () => location.assign(color ? `${SITE}/games` : matchAddress(code));
  openGame({ ...record, ...own }, leave, color);
  if (!record.dice) return;
  const button = find("check-dice");
  button.hidden = false;
  button.addEventListener("click", () => { find<HTMLDialogElement>("options").close(); checkDice(record); });
}

function openGame(record: LocalRecord, leave: () => void, viewer: PlayerColor | null): void {
  const stops = timelineOf(record);
  statistics.reviewOpened();
  openBoard(AnalysisTree.fromStops(stops, record), { record, stops, viewer, leave });
}

// ------------------------------------------------------------------
// Unified Analysis Board Controller
// ------------------------------------------------------------------

function openBoard(tree: AnalysisTree, gameCtx: GameContext | null): void {
  let game: BackgammonGame = BackgammonGame.restore(tree.current.game);
  let match: SavedMatch = { ...tree.current.match };
  let moves: PlayedMove[] = [];
  let turnStartGame: BackgammonGame | null = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;

  let mode: Mode = "live";
  let editor: PositionEditor | null = null;
  let hoveredPlay: number | null = null;
  let showsAllPlays = false;
  /** What the review says about the moment on the board. */
  let shown: Decision | undefined;
  let testVerdict: { loss: number; best: Move[]; played: Move[] } | null = null;
  let testHintShown = false;

  // Finished-game playback & review helpers
  let timer = 0;
  let practice: Practice | null = null;
  let exercises: Decision[] = [];
  let panel: ReviewPanel | null = null;
  const isFlipped = gameCtx?.viewer === "black";

  const engine = new AnalysisEngine(() => {
    hoveredPlay = null;
    updateEvalBar();
    if (!tree.isOnMainGame) drawCurrentTrail();
    renderSidePanel();
  });

  // Configure page chrome
  for (const id of ["playing", "match", "flipping", "automatic", "resign", "news", "lesson"]) {
    find(id).hidden = true;
  }
  document.body.classList.add(gameCtx ? "replaying" : "analyzing");
  if (!gameCtx) {
    for (const id of ["replay", "chances", "coach", "moves"]) find(id).hidden = true;
    document.title = "Analysis board - DoubleCube";
  } else {
    find("replay").hidden = false;
  }
  find("side").hidden = false;

  const controlsEl = find("analyze-controls");
  const panelEl = find("analyze-panel");
  const shareHeaderBtn = find<HTMLButtonElement>("share-position");
  const xgidDialog = find<HTMLDialogElement>("xgid-dialog");
  controlsEl.hidden = tree.isOnMainGame;
  panelEl.hidden = false;
  shareHeaderBtn.hidden = false;

  // Vertical Lichess-style Eval Bar inside #table
  const tableEl = find("table");
  tableEl.classList.add("has-eval");
  const evalBar = el("div", `eval-bar${isFlipped ? " flipped" : ""}`);
  evalBar.setAttribute("aria-hidden", "true");
  const evalFill = el("div", "eval-fill");
  const evalMark = el("i", "eval-mid");
  evalBar.append(evalFill, evalMark);
  tableEl.prepend(evalBar);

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
    const bEl = el("button", "quiet", `${a}-${b}`) as HTMLButtonElement;
    bEl.addEventListener("click", () => {
      dicePopover.hidden = true;
      stopPlaying();
      applyRoll(a, b);
    });
    diceGrid.append(bEl);
  }
  dicePopover.append(diceHeader, diceGrid);
  tableEl.append(dicePopover);

  const board = new Board(find("board"), tableEl, {
    pickUp(place) {
      if (practice) return practice.events.pickUp(place);
      if (mode === "edit" || testVerdict || timer > 0) return [];
      const targets = targetsFrom(game, place);
      if (targets.length > 0) feel.pickUp();
      return targets;
    },
    drop(from, to) {
      if (practice) return practice.events.drop(from, to);
      stopPlaying();
      const steps = pathsFrom(game, indexOf(from, game.turn)).get(indexOf(to, game.turn));
      if (steps) playSteps(steps);
    },
    quickMove(from) {
      if (practice) return practice.events.quickMove(from);
      stopPlaying();
      const move = quickMove(game, indexOf(from, game.turn));
      if (move) playSteps([move]);
    },
    tapDice() {
      if (practice) return practice.events.tapDice();
      if (mode === "edit") return;
      stopPlaying();
      if (game.turnPhase === "roll") rollRandom();
      else if (swapDice(game)) { feel.click(); render(); }
    },
    tapCube() {
      if (practice || mode === "edit") return;
      if (!tree.isOnMainGame && game.turnPhase === "roll" && canDouble(game)) openEdit();
    },
    clickPlace(place, remove) {
      if (mode !== "edit" || !editor) return false;
      if (editor.clickPlace(place, remove)) {
        feel.click();
        render();
      }
      return true;
    },
  });
  if (isFlipped) board.flip(true);

  // ------------------------------------------------------------------
  // Navigation & Live URL Sync
  // ------------------------------------------------------------------

  function syncFromTree(isNewRoll = false, isForward = false): void {
    const node = tree.current;
    game = BackgammonGame.restore(node.game);
    match = { ...node.match };
    moves = [];
    turnStartGame = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
    hoveredPlay = null;
    testVerdict = null;
    testHintShown = false;

    const onGame = tree.isOnMainGame;
    find("replay").hidden = !onGame;
    controlsEl.hidden = onGame;

    syncUrl();
    render(isNewRoll, isForward);
    engine.evaluate(activeAnalysisTarget());
  }

  /** Quietly keeps the address bar in sync: `/a/<id>` for standalone analysis, `#<stop>` for finished games. */
  function syncUrl(): void {
    if (mode === "edit") return;
    try {
      if (!gameCtx) {
        const id = encodeCompact(game.save().state, match);
        if (location.pathname !== `/a/${id}`) history.replaceState(null, "", `/a/${id}`);
      } else if (tree.current.stopIndex !== null) {
        const hash = tree.current.stopIndex > 0 ? `#${tree.current.stopIndex}` : "";
        if (location.hash !== hash) history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
      }
    } catch {
      // Ignore in restricted environments
    }
  }

  function jumpToNode(node: MoveNode, isForward = false): void {
    stopPlaying();
    mode = "live";
    editor = null;
    dicePopover.hidden = true;
    tree.jumpTo(node);
    syncFromTree(false, isForward);
  }

  function jumpToStop(stopIndex: number, isForward = false): void {
    if (!tree.jumpToStop(stopIndex)) return;
    mode = "live";
    editor = null;
    dicePopover.hidden = true;
    syncFromTree(false, isForward);
  }

  // ------------------------------------------------------------------
  // Gameplay & rolling (automatically appends inline variations to the tree)
  // ------------------------------------------------------------------

  function playSteps(steps: Move[]): void {
    // If playing a move directly from a main-game stop, switch controls to interactive branch mode.
    if (tree.isOnMainGame) {
      find("replay").hidden = true;
      controlsEl.hidden = false;
    }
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
    // Re-picking dice on an already-rolled variation branches from its parent.
    if (turnStartGame && !tree.isOnMainGame && tree.current.parent && tree.current.dice.length === 2) {
      tree.jumpTo(tree.current.parent);
    }
    const base = turnStartGame ? turnStartGame.save().state : game.save().state;
    const rolled = gameFromPosition(
      {
        points: [...base.points],
        whiteBar: base.whiteBar,
        blackBar: base.blackBar,
        whiteOff: base.whiteOff,
        blackOff: base.blackOff,
        turn: base.turn,
        dice: [d1, d2],
        doublingCube: base.doublingCube,
        cubeOwner: base.cubeOwner,
      },
      match,
    );
    tree.append(`Rolled ${d1}-${d2}`, base.turn, [d1, d2], rolled.save(), match, tree.current.lastTurn, null);
    feel.roll();
    syncFromTree(true);
  }

  function endTurn(): void {
    if (game.turnPhase !== "move") return;
    const mover = game.turn;
    const rolled = [...game.dice];
    const played = [...moves];
    const notation = describePlay(played, mover) || "No move";
    const turnRecord = { player: mover, moves: played };
    if (game.getLegalMoves().length === 0) {
      game.endTurn(mover);
    } else {
      const s = game.save().state;
      game = gameFromPosition({ ...s, turn: opponentOf(s.turn), dice: [] }, match);
    }
    tree.append(notation, mover, rolled, game.save(), match, turnRecord, null);
    feel.turn();
    syncFromTree();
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
    if (tree.stepBack()) {
      feel.click();
      syncFromTree();
    }
  }

  function stepForward(): void {
    if (tree.stepForward()) {
      feel.click();
      syncFromTree(false, true);
    }
  }

  function playMoves(steps: Move[]): void {
    stopPlaying();
    if (turnStartGame) game = BackgammonGame.restore(turnStartGame.save());
    moves = [];
    playSteps(steps);
  }

  // ------------------------------------------------------------------
  // Analysis Target & Test Myself
  // ------------------------------------------------------------------

  function activeAnalysisTarget(): { game: BackgammonGame; match: SavedMatch } | null {
    if (mode === "edit" || practice || timer > 0) return null;
    if (gameCtx && tree.current.stopIndex === gameCtx.stops.length - 1) return null;
    const g = game.turnPhase === "move" && turnStartGame ? turnStartGame : game;
    return { game: g, match };
  }

  async function checkTestMove(): Promise<void> {
    if (!turnStartGame || game.getLegalMoves().length > 0) return;
    try {
      const played = [...moves];
      const result = await think("play", turnStartGame, match, { played });
      testVerdict = { loss: result.loss, best: result.best, played };
      game = BackgammonGame.restore(turnStartGame.save());
      moves = [];
      const v = verdictOf({ loss: result.loss });
      if (v === "best" || v === "fine") feel.win();
      else feel.turn();
      render();
    } catch (error) {
      console.error(error);
    }
  }

  // ------------------------------------------------------------------
  // Position Editor
  // ------------------------------------------------------------------

  function openEdit(): void {
    stopPlaying();
    dicePopover.hidden = true;
    editor = new PositionEditor(game, match);
    mode = "edit";
    find("replay").hidden = true;
    controlsEl.hidden = false;
    engine.clear();
    render();
  }

  function finishEdit(): void {
    if (!editor || !editor.isValid) return;
    const d = editor.draft;
    match = { ...d.match };
    const nextGame = gameFromPosition(d, match);
    editor = null;
    mode = "live";
    if (gameCtx) {
      tree.append("Edited position", null, [], nextGame.save(), match, null, null);
    } else {
      tree.reset("Edited position", null, [], nextGame.save(), match);
    }
    syncFromTree();
  }

  // ------------------------------------------------------------------
  // Share / XGID Dialog
  // ------------------------------------------------------------------

  function currentPositionAndMatch(): { pos: Omit<DecodedXgid, "match">; m: SavedMatch } {
    if (mode === "edit" && editor) return { pos: editor.draft, m: editor.draft.match };
    const target = activeAnalysisTarget();
    if (target) return { pos: target.game.save().state, m: target.match };
    return { pos: game.save().state, m: match };
  }

  function openXgidDialog(): void {
    const { pos, m } = currentPositionAndMatch();
    const xgid = encodeXgid(pos, m);
    const link = `${location.origin}/a/${encodeCompact(pos, m)}`;

    find<HTMLInputElement>("xgid-out").value = xgid;
    find<HTMLInputElement>("xgid-link").value = link;
    find<HTMLInputElement>("xgid-in").value = "";
    const status = find("xgid-status");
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
    const decoded = decodeXgid(find<HTMLInputElement>("xgid-in").value);
    const status = find("xgid-status");
    if (!decoded) {
      status.textContent = "Couldn't read that XGID or link. Check the format and try again.";
      status.className = "xgid-status problem";
      return;
    }
    stopPlaying();
    editor = null;
    mode = "live";
    const loaded = gameFromPosition(decoded, decoded.match);
    const label = decoded.dice.length === 2 ? `Loaded (${decoded.dice.join("-")})` : "Loaded position";
    if (gameCtx) tree.append(label, decoded.dice.length === 2 ? decoded.turn : null, decoded.dice, loaded.save(), decoded.match, null, null);
    else tree.reset(label, decoded.dice.length === 2 ? decoded.turn : null, decoded.dice, loaded.save(), decoded.match);
    xgidDialog.close();
    syncFromTree();
  });
  find("xgid-close").addEventListener("click", () => xgidDialog.close());

  // ------------------------------------------------------------------
  // Finished-game playback & review wiring
  // ------------------------------------------------------------------

  const runBtn = find<HTMLButtonElement>("run");
  const summaryBtn = find<HTMLButtonElement>("summary");

  function stopPlaying(): void {
    clearTimeout(timer);
    timer = 0;
  }

  function playOn(): void {
    if (!gameCtx || tree.current.stopIndex === null) return;
    timer = 0;
    const at = tree.current.stopIndex;
    if (at === gameCtx.stops.length - 1) return render();
    const isLast = at + 1 === gameCtx.stops.length - 1;
    if (!isLast) timer = window.setTimeout(playOn, PAUSES[gameCtx.stops[at + 1].event!.type] ?? MOVE_PAUSE);
    jumpToStop(at + 1, true);
  }

  function togglePlayback(): void {
    if (!gameCtx) return;
    if (timer) {
      stopPlaying();
      render();
      engine.evaluate(activeAnalysisTarget());
      return;
    }
    if (tree.current.stopIndex === null || tree.current.stopIndex === gameCtx.stops.length - 1) tree.jumpToStop(0);
    timer = window.setTimeout(playOn, MOVE_PAUSE);
    syncFromTree();
  }

  function startPractice(): void {
    if (!gameCtx || !panel) return;
    const { record, stops } = gameCtx;
    const nameOf = (color: PlayerColor) => (color === "white" ? record.whiteName : record.blackName);
    stopPlaying();
    panelEl.hidden = true;
    evalBar.hidden = true;
    practice = practise(exercises, {
      board, nameOf, match: matchOf(record),
      positionAt: (stop) => stops[stop].position,
      say: (...words) => panel!.practise(...words),
      showPlayers: (position) => showPlayers(position, { length: record.matchLength as MatchLength, whiteScore: record.whiteScore, blackScore: record.blackScore }, { white: record.whiteName, black: record.blackName }, true),
      onEnd() { practice = null; panelEl.hidden = false; evalBar.hidden = false; jumpToStop(stops.length - 1); },
    });
  }

  async function runFullReview(): Promise<void> {
    if (!gameCtx || !panel) return;
    const { record, viewer } = gameCtx;
    panel.say("Reviewing...");
    try {
      const review = await reviewGame(record, viewer ? [viewer] : ["white", "black"], (done) => panel!.say(`Reviewing ${Math.floor(done * 100)}%`));
      const history = viewer && saveSkill(record.finishedAt, skillOf(review, viewer));
      exercises = exercisesOf(review);
      panel.fill(review, history ? showTrend(history) : []);
      summaryBtn.hidden = false;
      if (tree.isOnMainGame && !practice) render();
    } catch (error) {
      console.error(error);
      panel.say("The review didn't load");
      summaryBtn.hidden = false;
      summaryBtn.textContent = "Try again";
      summaryBtn.addEventListener("click", (event) => {
        event.stopImmediatePropagation();
        summaryBtn.hidden = true;
        summaryBtn.textContent = "Summary";
        void runFullReview();
      }, { once: true, capture: true });
    }
  }

  if (gameCtx) {
    const nameOf = (color: PlayerColor) => (color === "white" ? gameCtx.record.whiteName : gameCtx.record.blackName);
    panel = new ReviewPanel(gameCtx.record, gameCtx.stops, gameCtx.viewer, nameOf, (stop) => { stopPlaying(); jumpToStop(stop); }, startPractice);
    summaryBtn.addEventListener("click", () => { stopPlaying(); jumpToStop(gameCtx.stops.length - 1); });
    runBtn.addEventListener("click", togglePlayback);
    find("back").addEventListener("click", () => { stopPlaying(); jumpToStop((tree.current.stopIndex ?? 0) - 1); });
    find("on").addEventListener("click", () => { stopPlaying(); jumpToStop((tree.current.stopIndex ?? 0) + 1, true); });
    find("leave").addEventListener("click", gameCtx.leave);
  }

  // ------------------------------------------------------------------
  // Rendering (Board + Vertical Eval Bar + Controls + Side Panel)
  // ------------------------------------------------------------------

  function activeChances(): Chances | null {
    if (hoveredPlay !== null && engine.plays[hoveredPlay]?.chances) return engine.plays[hoveredPlay].chances!;
    return engine.chances;
  }

  function updateEvalBar(): void {
    const chances = activeChances();
    if (!chances || mode === "edit") return;
    const turn = (turnStartGame ?? game).turn;
    const whiteWin = turn === "white" ? chances.win : 1 - chances.win;
    evalFill.style.height = `${Math.max(3, Math.min(97, whiteWin * 100)).toFixed(1)}%`;
  }

  function drawCurrentTrail(): void {
    if (mode === "edit") {
      board.showTrail(game.turn, []);
      return;
    }
    const target = activeAnalysisTarget();
    if (testVerdict && turnStartGame) {
      const bestSteps = withHits(turnStartGame, testVerdict.best).map(asStep);
      const playedSteps = withHits(turnStartGame, testVerdict.played).map(asStep);
      board.compare(turnStartGame.turn, bestSteps, verdictOf({ loss: testVerdict.loss }) === "best" ? null : playedSteps);
      return;
    }
    if (mode === "live" && target && target.game.turnPhase === "move" && hoveredPlay !== null && engine.plays[hoveredPlay]) {
      board.showTrail(target.game.turn, withHits(target.game, engine.plays[hoveredPlay].moves).map(asStep), true);
      return;
    }
    if (moves.length > 0) {
      board.showTrail(game.turn, moves.map(asStep));
      return;
    }
    if (!tree.isOnMainGame && mode === "live" && game.turnPhase === "move" && turnStartGame && engine.plays[0]) {
      board.showTrail(turnStartGame.turn, withHits(turnStartGame, engine.plays[0].moves).map(asStep), true);
      return;
    }
    if (tree.current.lastTurn) {
      board.showTrail(tree.current.lastTurn.player, tree.current.lastTurn.moves.map(asStep));
      return;
    }
    board.showTrail(game.turn, []);
  }

  function render(isNewRoll = false, isForward = false): void {
    const displayGame = mode === "edit" && editor ? gameFromPosition(editor.draft, editor.draft.match) : game;
    const displayMatch = mode === "edit" && editor ? editor.draft.match : match;
    const now = displayGame.serialize();

    if (gameCtx && tree.isOnMainGame && moves.length === 0 && mode !== "edit" && panel) {
      const at = tree.current.stopIndex!;
      const stop = gameCtx.stops[at];
      const { record, stops } = gameCtx;
      const nameOf = (color: PlayerColor) => (color === "white" ? record.whiteName : record.blackName);
      const isOver = at === stops.length - 1;
      board.show({ ...stop.position, dice: stop.dice, turnPhase: "move", pendingDouble: false, cubeEnabled: record.cubeEnabled, legalMoves: timer > 0 ? [] : now.legalMoves });
      board.showDice(stop.dice, stop.position.remainingDice, stop.position.turn, isForward && stop.event?.type === EventType.roll);
      board.markMovable(timer > 0 || isOver ? [] : now.legalMoves.map((m) => placeOf(m.from, "from")));
      drawCurrentTrail();

      const whiteWon = isOver && record.winner === 0;
      const blackWon = isOver && record.winner === 1;
      showPlayers(stop.position, {
        length: record.matchLength as MatchLength,
        whiteScore: Math.min(record.matchLength, record.whiteScore + (whiteWon ? record.points : 0)),
        blackScore: Math.min(record.matchLength, record.blackScore + (blackWon ? record.points : 0)),
      }, { white: record.whiteName, black: record.blackName }, !isOver);

      const decision = shown = panel.show(at, isOver ? describeResult(record) : describeStop(stop, nameOf), timer > 0);
      if (decision?.kind === "play") board.compare(decision.player, decision.best.map(asStep), verdictOf(decision) === "best" ? null : decision.played.map(asStep));

      runBtn.textContent = timer ? "Pause" : isOver ? "Replay" : "Play";
      find<HTMLButtonElement>("back").disabled = at === 0;
      find<HTMLButtonElement>("on").disabled = isOver;
      if (isForward && stop.event) {
        if (stop.event.type === EventType.roll) feel.roll();
        else if (stop.event.type === EventType.move) (isOff(stop.event.b) ? feel.off : stops[at - 1].position.points[stop.event.b] === (stop.event.player === 0 ? -1 : 1) ? feel.hit : feel.move)();
      }
      updateEvalBar();
      renderSidePanel();
      return;
    }

    board.show(now);
    board.showDice(now.dice, now.remainingDice, now.turn, isNewRoll);
    board.markMovable(mode === "edit" || testVerdict ? [] : now.legalMoves.map((m) => placeOf(m.from, "from")));
    drawCurrentTrail();
    const names = gameCtx ? { white: gameCtx.record.whiteName, black: gameCtx.record.blackName } : { white: "White", black: "Black" };
    showPlayers(now, displayMatch, names, mode !== "edit");
    updateEvalBar();
    renderControls();
    renderSidePanel();
  }

  function renderControls(): void {
    controlsEl.replaceChildren();
    if (tree.isOnMainGame && moves.length === 0 && mode !== "edit") return;
    if (mode === "edit" && editor) {
      const ed = editor;
      const row = el("div", "buttons");
      row.append(
        btn(`White (${ed.whiteOnBoard}/15)`, ed.tool === "white" ? "quiet active" : "quiet", () => { ed.tool = "white"; renderControls(); }),
        btn(`Black (${ed.blackOnBoard}/15)`, ed.tool === "black" ? "quiet active" : "quiet", () => { ed.tool = "black"; renderControls(); }),
        btn("Remove", ed.tool === "remove" ? "quiet active" : "quiet", () => { ed.tool = "remove"; renderControls(); }),
        btn("Start", "quiet", () => { ed.resetStart(); render(); }),
        btn("Clear", "quiet", () => { ed.clear(); render(); }),
        btn("Done", "go", finishEdit, !ed.isValid),
      );
      controlsEl.append(row);
      return;
    }

    const row = el("div", "buttons");
    const canBack = moves.length > 0 || tree.current.parent !== null || testVerdict !== null;
    const canForward = moves.length === 0 && !testVerdict && tree.current.children.length > 0;

    if (mode === "test" && game.turnPhase === "move") {
      row.append(
        btn("\u25c0\uFE0E", "quiet arrow", undo, !canBack),
        btn("Hint", "quiet", () => { testHintShown = true; renderSidePanel(); }, testHintShown || Boolean(testVerdict) || engine.plays.length === 0),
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
          : btn("Check move", "go", () => void checkTestMove(), game.getLegalMoves().length > 0),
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
    if (practice) return;

    // At a moment of the game, the plays belong to what the review says about it. Anything else takes the review's place.
    const isReviewing = Boolean(gameCtx) && tree.isOnMainGame && moves.length === 0 && mode !== "edit";
    document.body.classList.toggle("branching", Boolean(gameCtx) && !isReviewing);
    if (isReviewing) find("coach").querySelector(".body")!.after(panelEl);
    else find("side").prepend(panelEl);

    if (mode === "edit" && editor) {
      panelEl.append(buildEditPanel(editor));
      return;
    }

    const onMainGame = tree.isOnMainGame && moves.length === 0;
    const target = activeAnalysisTarget();

    // Quick "Back to game" chip when on a variation off a finished game
    if (gameCtx && !onMainGame) {
      const ancestor = tree.nearestMainAncestor();
      const banner = el("section", "analyze-card branch-banner");
      banner.append(
        el("div", "analyze-head",
          el("h2", "", "Exploring a branch"),
          btn("Back to game", "quiet", () => { if (ancestor) jumpToNode(ancestor); }),
        ),
      );
      panelEl.append(banner);
    }

    // Header summary card (Live/Test toggle + score chip + win bar)
    if (!onMainGame) {
      const topCard = el("section", "analyze-card");
      const bar = el("div", "analyze-bar");
      const seg = el("div", "analyze-seg",
        btn("Live hints", mode === "live" ? "on" : "", () => { mode = "live"; testVerdict = null; render(); }),
        btn("Test myself", mode === "test" ? "on" : "", () => { mode = "test"; testVerdict = null; testHintShown = false; render(); }),
      );
      const scoreText = `${match.whiteScore}\u2013${match.blackScore} to ${match.length}${match.isCrawfordGame ? " \u00b7 Cr" : ""} \u00b7 Cube ${game.doublingCube}`;
      bar.append(seg, btn(scoreText, "score-chip", openEdit));
      topCard.append(bar);

      const chances = activeChances();
      if (chances) {
        const turn = (turnStartGame ?? game).turn;
        const whiteWin = turn === "white" ? chances.win : 1 - chances.win;
        const whiteGammon = turn === "white" ? chances.winGammon : chances.loseGammon;
        const blackGammon = turn === "white" ? chances.loseGammon : chances.winGammon;
        topCard.append(
          el("div", "win-meta",
            el("span", "", `White ${percent(whiteWin)}`, el("small", "", ` (${Math.round(whiteGammon * 100)}% G)`)),
            el("span", "", `Black ${percent(1 - whiteWin)}`, el("small", "", ` (${Math.round(blackGammon * 100)}% G)`)),
          ),
        );
      }
      panelEl.append(topCard);
    }

    // Unified Engine Card (DoubleCube | GNU Backgammon toggle)
    if (target) {
      const card = el("section", "analyze-card");
      if (engine.hasGnubg && mode === "live") {
        const engineSeg = el("div", "analyze-seg engine-seg",
          btn("DoubleCube", engine.provider === "doublecube" ? "on" : "", () => engine.setProvider("doublecube", target)),
          btn("GNU Backgammon", engine.provider === "gnubg" ? "on" : "", () => engine.setProvider("gnubg", target)),
        );
        card.append(el("div", "analyze-bar", el("span", "engine-label", "Engine"), engineSeg));
      }

      if (!onMainGame && mode === "test" && target.game.turnPhase === "move") {
        card.append(...buildTestCard());
      } else {
        card.append(...buildEngineContent(target.game, onMainGame, onMainGame ? shown : undefined));
      }

      if (onMainGame) {
        card.append(el("div", "analyze-tools",
          ...(engine.plays.length > FEW_PLAYS ? [btn(showsAllPlays ? "Fewer moves" : "More moves", "quiet", () => { showsAllPlays = !showsAllPlays; renderSidePanel(); })] : []),
          btn("Pick dice", "quiet", () => { dicePopover.hidden = !dicePopover.hidden; }),
          btn("Edit board", "quiet", openEdit),
        ));
      }
      panelEl.append(card);
    }

    // Unified Move Tree card (shown whenever there are moves in standalone mode or any explored variation!)
    const line = tree.activeLine();
    if (!gameCtx ? (line.length > 1 || tree.root.children.length > 0) : !onMainGame) {
      panelEl.append(buildMovesCard(line));
    }
  }

  /** The same play, however an engine writes it. */
  const playKey = (notation: string) => notation.split(/[\s,]+/).sort().join(" ");

  /** @param decision What the player did here, in a finished game. */
  function buildEngineContent(targetGame: BackgammonGame, onMainGame: boolean, decision?: Decision): Node[] {
    const turnName = targetGame.turn === "white" ? "White" : "Black";
    const isRoll = targetGame.turnPhase === "roll";
    const title = onMainGame && !isRoll ? "Best moves" : isRoll ? `${turnName} to roll` : `Top moves for ${turnName} (${targetGame.dice.join("-")})`;
    const status = engine.loading ? (engine.provider === "gnubg" ? "Asking GNUBG..." : "Thinking...") : isRoll || onMainGame ? "" : "Click to play";
    const head = el("div", "analyze-head", el("h2", "", title), el("span", "", status));

    if (engine.error) return [head, el("p", "analyze-note", engine.error), btn("Try again", "quiet", () => engine.evaluate(activeAnalysisTarget()))];
    if (engine.loading && engine.plays.length === 0 && !engine.cube) {
      return [head, el("p", "analyze-note", engine.provider === "gnubg" ? "Asking GNU Backgammon (2-ply)..." : "Analyzing position...")];
    }

    if (isRoll && engine.cube) {
      head.lastChild!.replaceWith(el("span", `analyze-badge ${engine.cube.badgeClass}`, engine.cube.action));
      const rows = el("div", "cube-rows");
      for (const r of engine.cube.rows) {
        rows.append(el("div", `cube-row ${r.isBest ? "best" : ""}`, el("span", "", r.label), el("b", "", r.text)));
      }
      return [head, rows, el("p", "analyze-note", engine.cube.note)];
    }

    if (engine.plays.length === 0) return [head, el("p", "analyze-note", isRoll ? "Roll or pick dice to see top moves." : "No legal moves.")];

    const list = el("ol", "play-list");
    const did = onMainGame && decision?.kind === "play" ? choicesOf(decision).did : null;
    const isTheirs = (notation: string) => did !== null && playKey(notation) === playKey(did);
    const played = decision?.player === gameCtx?.viewer ? "yours" : "played";
    engine.plays.forEach((entry, i) => {
      if (onMainGame && !showsAllPlays && i >= FEW_PLAYS && !isTheirs(entry.notation)) return;
      const row = el("button", `play-row ${i === 0 ? "selected" : isTheirs(entry.notation) ? `played ${verdictOf(decision!)}` : ""}`) as HTMLButtonElement;
      row.append(
        el("span", `play-rank ${i === 0 ? "top" : ""}`, String(i + 1)),
        el("b", "play-notation", entry.notation, ...(isTheirs(entry.notation) ? [el("small", "", ` ${played}`)] : [])),
        el("span", "play-stats",
          el("em", i === 0 ? "top" : "", entry.diffText),
          el("small", "", entry.chances ? `${percent(entry.chances.win)} win` : ""),
        ),
      );
      const preview = () => { hoveredPlay = i; drawCurrentTrail(); updateEvalBar(); };
      const clearPreview = () => { if (hoveredPlay !== i) return; hoveredPlay = null; drawCurrentTrail(); updateEvalBar(); };
      row.addEventListener("mouseenter", preview);
      row.addEventListener("focus", preview);
      row.addEventListener("mouseleave", clearPreview);
      row.addEventListener("blur", clearPreview);
      row.addEventListener("click", () => { if (entry.moves.length > 0) playMoves(entry.moves); });
      list.append(el("li", "", row));
    });
    if (did && !engine.loading && !engine.plays.some(({ notation }) => isTheirs(notation))) {
      list.append(el("li", "", el("div", `play-row played ${verdictOf(decision!)}`,
        el("span", "play-rank", "\u2013"), el("b", "play-notation", did, el("small", "", ` ${played}`)), el("span", "play-stats", el("em", "", `\u2212${decision!.loss.toFixed(3)}`)))));
    }
    const tip = el("p", "analyze-note", onMainGame ? "Click a move to try it on the board." : moves.length > 0 ? "Tap End turn to record this move, or click another play." : "Hover a move to preview arrows; click to play it.");
    return [head, list, tip];
  }

  function buildMovesCard(line: MoveNode[]): HTMLElement {
    const card = el("section", "analyze-card");
    card.append(el("div", "analyze-head", el("h2", "", "Moves"), el("span", "", "Click to jump or branch")));
    const list = el("ol", "move-tree");
    line.forEach((node, idx) => {
      const li = el("li", "");
      const row = el("button", "move-item") as HTMLButtonElement;
      if (node === tree.current) row.setAttribute("aria-current", "step");
      const side = node.player === "white" ? "W" : node.player === "black" ? "B" : "";
      const dice = node.dice.length === 2 ? node.dice.join("-") : "";
      row.append(
        el("span", "move-num", idx === 0 ? "" : `${idx}.`),
        el("span", `move-side ${node.player ?? ""}`, side),
        el("span", "move-dice", dice),
        el("b", "move-label", node.label),
      );
      row.addEventListener("click", () => jumpToNode(node));
      li.append(row);

      if (node.children.length > 1) {
        const pills = el("div", "branch-pills");
        node.children.forEach((child, ci) => {
          const pill = btn(ci === 0 ? `Main: ${child.label}` : `Line ${ci + 1}: ${child.label}`, ci === node.activeChild ? "branch-pill on" : "branch-pill", () => {
            node.activeChild = ci;
            jumpToNode(child);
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
      if (testHintShown && engine.plays[0]) nodes.push(el("p", "analyze-note hint-line", `Hint: best move is ${engine.plays[0].notation}.`));
      return nodes;
    }

    const v = verdictOf({ loss: testVerdict.loss });
    const head = el("div", "analyze-head", el("div", "verdict-title", el("i", `sign ${v}`, SIGNS[v]), el("h2", "", VERDICT_LABEL[v])), el("span", "", testVerdict.loss < 0.005 ? "0.000" : `\u2212${testVerdict.loss.toFixed(3)}`));
    const bestText = turnStartGame ? describePlay(withHits(turnStartGame, testVerdict.best), turnStartGame.turn) : "";
    const playedText = turnStartGame ? describePlay(withHits(turnStartGame, testVerdict.played), turnStartGame.turn) : "";
    const isGood = v === "best" || playedText === bestText;
    const choices = el("div", "choices",
      el("div", `choice ${isGood ? "good" : "bad"}`, el("small", "", "You played"), el("b", "", playedText || "No move")),
      ...(isGood ? [] : [el("div", "choice good", el("small", "", "Best move"), el("b", "", bestText || "No move"))]),
    );
    return [head, choices, el("p", "analyze-note", "Tap back to try again, or Next roll to continue.")];
  }

  function buildEditPanel(ed: PositionEditor): HTMLElement {
    const d = ed.draft;
    const card = el("section", "analyze-card");
    card.append(
      el("h2", "", "Position setup"),
      el("p", "analyze-note", "Tap any point or the bar to place checkers (right-click or Shift-click to remove). Remaining checkers are borne off."),
    );

    const grid = el("div", "edit-grid");
    grid.append(
      selectField("To play", [{ value: "white", label: "White" }, { value: "black", label: "Black" }], d.turn, (val) => { d.turn = val as PlayerColor; render(); }),
      selectField("Match to", MATCH_LENGTHS.map((l) => ({ value: String(l), label: `${l} ${l === 1 ? "point" : "points"}` })), String(d.match.length), (val) => {
        const length = Number(val) as MatchLength;
        d.match.length = length;
        d.match.whiteScore = Math.min(d.match.whiteScore, length - 1);
        d.match.blackScore = Math.min(d.match.blackScore, length - 1);
        if (length === 1) d.match.isCrawfordGame = false;
        render();
      }),
      selectField("White score", Array.from({ length: d.match.length }, (_, i) => ({ value: String(i), label: String(i) })), String(d.match.whiteScore), (val) => { d.match.whiteScore = Number(val); render(); }),
      selectField("Black score", Array.from({ length: d.match.length }, (_, i) => ({ value: String(i), label: String(i) })), String(d.match.blackScore), (val) => { d.match.blackScore = Number(val); render(); }),
      selectField("Cube", [1, 2, 4, 8, 16, 32, 64].map((v) => ({ value: String(v), label: v === 1 ? "Centered (1)" : String(v) })), String(d.doublingCube), (val) => {
        d.doublingCube = Number(val);
        if (d.doublingCube === 1) d.cubeOwner = "none";
        else if (d.cubeOwner === "none") d.cubeOwner = "white";
        render();
      }),
      selectField("Cube owner", [{ value: "none", label: "Centered" }, { value: "white", label: "White" }, { value: "black", label: "Black" }], d.cubeOwner, (val) => {
        d.cubeOwner = val as CubeOwner;
        if (d.cubeOwner === "none") d.doublingCube = 1;
        else if (d.doublingCube === 1) d.doublingCube = 2;
        render();
      }),
    );
    card.append(grid);

    const crawfordAllowed = d.match.length > 1 && (d.match.length - d.match.whiteScore === 1 || d.match.length - d.match.blackScore === 1);
    const crawfordLabel = el("label", "switch");
    const crawfordInput = document.createElement("input");
    crawfordInput.type = "checkbox";
    crawfordInput.checked = d.match.isCrawfordGame && crawfordAllowed;
    crawfordInput.disabled = !crawfordAllowed;
    crawfordInput.addEventListener("change", () => { d.match.isCrawfordGame = crawfordInput.checked; render(); });
    crawfordLabel.append(crawfordInput, "Crawford game (no cube)");
    card.append(crawfordLabel, btn("Load or copy XGID...", "quiet", openXgidDialog));
    return card;
  }

  // Menu & keyboard shortcuts
  find("menu").addEventListener("click", () => find<HTMLDialogElement>("options").showModal());
  addEventListener("keydown", (event) => {
    if (document.querySelector("dialog[open]")) return;
    if (practice) return practice.onKey(event);
    if (event.key === "Escape") {
      if (!dicePopover.hidden) { dicePopover.hidden = true; return; }
      if (gameCtx && !tree.isOnMainGame) { const a = tree.nearestMainAncestor(); if (a) return jumpToNode(a); }
      if (gameCtx) return gameCtx.leave();
    }
    const isOnLine = event.target === find("position");
    if (gameCtx && tree.isOnMainGame && moves.length === 0 && mode !== "edit") {
      if (!isOnLine && event.key === "ArrowLeft") { stopPlaying(); jumpToStop((tree.current.stopIndex ?? 0) - 1); }
      else if (!isOnLine && event.key === "ArrowRight") { stopPlaying(); jumpToStop((tree.current.stopIndex ?? 0) + 1, true); }
      else if (event.key === " " && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); togglePlayback(); }
      return;
    }
    if (event.key === "ArrowLeft" && mode !== "edit") undo();
    else if (event.key === "ArrowRight" && mode !== "edit") stepForward();
    else if (event.key === " " && mode !== "edit" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      if (game.turnPhase === "roll") rollRandom();
      else if (mode === "live") endTurn();
    }
  });

  // Boot!
  if (gameCtx) {
    const hashStop = /^#(\d+)$/.exec(location.hash);
    // At the end, where the summary is. From there, Replay plays the game from its start.
    jumpToStop(hashStop ? Number(hashStop[1]) : gameCtx.stops.length - 1);
    void runFullReview();
  } else {
    syncFromTree();
  }
}

// ------------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------------

function showTrend(history: SkillHistory): Node[] {
  const words = describeTrend(history);
  if (!words) return [];
  const trend = Object.assign(document.createElement("div"), { className: "trend" });
  const bars = history.count > 1 ? history.latestScores(TREND_BARS) : [];
  trend.append(Object.assign(document.createElement("span"), { textContent: words }), ...bars.map((score) => {
    const bar = document.createElement("i");
    bar.style.height = `${score * 0.32}px`;
    return bar;
  }));
  return [trend];
}

function describeStop({ event, position }: Stop, nameOf: (color: PlayerColor) => string): string {
  if (!event) return "The start of the game.";
  const color = event.player === 0 ? "white" : "black";
  const name = nameOf(color);
  const does = (verb: string) => `${name} ${name === "You" ? verb : `${verb}s`}`;
  const number = (place: number) => (placeOf(place, "from") === "bar" ? "bar" : color === "white" ? 24 - place : place + 1);
  switch (event.type) {
    case EventType.roll: return `${name} rolled ${event.a}-${event.b}.`;
    case EventType.move: return `${does("move")} ${number(event.a)}/${isOff(event.b) ? "off" : number(event.b)}.`;
    case EventType.double: return `${does("double")} to ${position.doublingCube * 2}.`;
    case EventType.take: return `${does("take")}.`;
    default: return "";
  }
}

function describeResult(record: LocalRecord): string {
  const last = record.events.at(-1)?.type;
  const how = last === EventType.drop ? " by a dropped double"
    : last === EventType.resign ? " by resignation"
    : record.winType === 2 ? " with a gammon"
    : record.winType === 3 ? " with a backgammon"
    : "";
  const name = record.winner === 0 ? record.whiteName : record.blackName;
  return `${name} ${name === "You" ? "win" : "wins"}${how}: ${points(record.points)}.`;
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
