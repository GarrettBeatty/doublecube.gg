import type { Chances } from "../../server/src/engine/chances";
import type { CubeAdvice } from "../../server/src/engine/cube";
import type { SavedMatch } from "../../server/src/match";
import { MATCH_LENGTHS, type CubeOwner, type MatchLength, type Move, type PlayerColor } from "../../server/src/protocol";
import { EventType, type GameRecord } from "../../server/src/record";
import { BackgammonGame, canDouble, createInitialPoints, opponentOf, type SavedGame } from "../../server/src/rules";
import { Board, indexOf, placeOf, type Place } from "./board";
import { describePlay, resolveNotation } from "./engine/notation";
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
import { describeTrend } from "./review-words";
import { ask, asStep, find, percent, points, share, showPlayers } from "./screen";
import { SITE } from "./settings";
import { timelineOf, type Stop } from "./timeline";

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

/** One position in an interactive analysis line, supporting back/forward and branching. */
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

interface GameContext {
  record: LocalRecord;
  stops: Stop[];
  viewer: PlayerColor | null;
  leave: () => void;
  startsReview: boolean;
}

type Mode = "live" | "test" | "edit";
type EditTool = "white" | "black" | "remove";

const ROLLS: [number, number][] = [];
for (let a = 6; a >= 1; a--) for (let b = a; b >= 1; b--) ROLLS.push([a, b]);

const PAUSES: Partial<Record<number, number>> = { [EventType.roll]: 1250, [EventType.double]: 1800, [EventType.take]: 1800 };
const MOVE_PAUSE = 800;
const TREND_BARS = 12;
const GNUBG_DEBOUNCE_MS = 350;

const SIGNS: Record<Verdict, string> = { best: "\u2713", fine: "\u2713", mistake: "?", blunder: "??" };
const VERDICT_LABEL: Record<Verdict, string> = { best: "Best move", fine: "Good move", mistake: "Mistake", blunder: "Blunder" };

// ------------------------------------------------------------------
// Entry points (unified for both ?mode=analyze and ?mode=replay / /j/CODE/N)
// ------------------------------------------------------------------

/** Opens the unified Analysis Board: either standalone (?mode=analyze) or loaded with a finished game (?mode=replay). */
export async function start(request: URLSearchParams): Promise<void> {
  if (request.get("mode") !== "replay") {
    const shortId = /^\/a\/([A-Za-z0-9_-]{18})/.exec(location.pathname)?.[1];
    const fromUrl = (shortId ? decodeCompact(shortId) : null) ?? decodeXgid(location.hash || request.get("xgid") || "");
    openBoard(fromUrl ?? initialDecoded(5), null);
    return;
  }
  const online = request.get("online");
  if (online) return startOwn(online, request);
  const leave = () => (request.get("from") === "game" ? location.replace(location.pathname) : location.assign(`${SITE}/games`));
  const record = finishedGames().find(({ finishedAt }) => String(finishedAt) === request.get("game"));
  if (!record) return ask("This game isn't here any more", "Only the last 50 games stay on this device.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  openGame(record, leave, request.has("review"), record.whiteName === "You" ? "white" : null);
}

/** An online game from before games had links. */
async function startOwn(id: string, request: URLSearchParams): Promise<void> {
  try {
    const { record, color } = await server.ownGame(id);
    startShared(record, color, "", request);
  } catch (error) {
    ask("This game didn't open", error instanceof ServerProblem ? error.message : "Something went wrong.", [{ label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  }
}

/** Opens a shared online game (/j/CODE/N) in the unified Analysis Board. */
export function startShared(record: GameRecord, color: PlayerColor | null, code: string, request: URLSearchParams): void {
  const own = color && { [color === "white" ? "whiteName" : "blackName"]: "You" };
  const leave = () => location.assign(color ? `${SITE}/games` : matchAddress(code));
  openGame({ ...record, ...own }, leave, request.has("review"), color);
  if (!record.dice) return;
  const button = find("check-dice");
  button.hidden = false;
  button.addEventListener("click", () => { find<HTMLDialogElement>("options").close(); checkDice(record); });
}

function openGame(record: LocalRecord, leave: () => void, startsReview: boolean, viewer: PlayerColor | null): void {
  const stops = timelineOf(record);
  const first = stops[0];
  const initial: DecodedXgid = {
    points: [...first.position.points],
    whiteBar: first.position.whiteBar,
    blackBar: first.position.blackBar,
    whiteOff: first.position.whiteOff,
    blackOff: first.position.blackOff,
    turn: first.position.turn,
    dice: first.position.remainingDice.length > 0 ? [...first.dice] : [],
    doublingCube: first.position.doublingCube,
    cubeOwner: first.position.cubeOwner,
    match: matchOf(record),
  };
  openBoard(initial, { record, stops, viewer, leave, startsReview });
}

// ------------------------------------------------------------------
// Unified Analysis Board (standalone + finished game review & branching)
// ------------------------------------------------------------------

function openBoard(initial: DecodedXgid, gameCtx: GameContext | null): void {
  let nextNodeId = 1;
  let match: SavedMatch = { ...initial.match };
  let game: BackgammonGame = gameFromPosition(initial, match);
  let moves: PlayedMove[] = [];
  let lastTurn: { player: PlayerColor; moves: PlayedMove[] } | null = null;

  // Finished-game replay state (only active when gameCtx !== null and !isBranching)
  let at = 0;
  let timer = 0;
  let practice: Practice | null = null;
  let exercises: Decision[] = [];
  let panel: ReviewPanel | null = null;
  let isBranching = gameCtx === null;
  let branchedFromStop = 0;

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

  // Engine analysis state
  let evalId = 0;
  let isThinking = false;
  let evalError = "";
  let preRollEval: { chances: Chances; advice: CubeAdvice } | null = null;
  let rankedPlays: RankedEntry[] = [];
  let turnStartGame: BackgammonGame | null = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
  let hoveredPlay: number | null = null;
  let testVerdict: { loss: number; best: Move[]; played: Move[] } | null = null;
  let testHintShown = false;

  // Sticky GNU Backgammon (2-ply) toggle + client XGID cache
  let hasGnubg = false;
  let useGnubg = false;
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
  controlsEl.hidden = !isBranching;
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
    const btnEl = el("button", "quiet", `${a}-${b}`) as HTMLButtonElement;
    btnEl.addEventListener("click", () => {
      dicePopover.hidden = true;
      ensureBranching();
      applyRoll(a, b);
    });
    diceGrid.append(btnEl);
  }
  dicePopover.append(diceHeader, diceGrid);
  find("table").append(dicePopover);

  const board = new Board(find("board"), find("table"), {
    pickUp(place) {
      if (practice) return practice.events.pickUp(place);
      if (mode === "edit" || testVerdict) return [];
      const activeGame = currentPlayableGame();
      if (!activeGame) return [];
      const targets = targetsFrom(activeGame, place);
      if (targets.length > 0) feel.pickUp();
      return targets;
    },
    drop(from, to) {
      if (practice) return practice.events.drop(from, to);
      ensureBranching();
      const steps = pathsFrom(game, indexOf(from, game.turn)).get(indexOf(to, game.turn));
      if (steps) playSteps(steps);
    },
    quickMove(from) {
      if (practice) return practice.events.quickMove(from);
      ensureBranching();
      const move = quickMove(game, indexOf(from, game.turn));
      if (move) playSteps([move]);
    },
    tapDice() {
      if (practice) return practice.events.tapDice();
      if (mode === "edit") return;
      ensureBranching();
      if (game.turnPhase === "roll") rollRandom();
      else if (swapDice(game)) { feel.click(); render(); }
    },
    tapCube() {
      if (practice || mode === "edit") return;
      if (isBranching && game.turnPhase === "roll" && canDouble(game)) openEdit();
    },
    clickPlace(place, remove) {
      if (mode !== "edit" || !editDraft) return false;
      editPlace(place, remove || editTool === "remove");
      return true;
    },
  });

  if (gameCtx) board.flip(gameCtx.viewer === "black");

  // ------------------------------------------------------------------
  // Syncing between finished game stops and interactive branching
  // ------------------------------------------------------------------

  function stopToGame(stop: Stop, ctx: GameContext): BackgammonGame {
    const dice = stop.position.remainingDice.length > 0 ? [...stop.dice] : [];
    const pos: Omit<DecodedXgid, "match"> = {
      points: [...stop.position.points],
      whiteBar: stop.position.whiteBar,
      blackBar: stop.position.blackBar,
      whiteOff: stop.position.whiteOff,
      blackOff: stop.position.blackOff,
      turn: stop.position.turn,
      dice,
      doublingCube: stop.position.doublingCube,
      cubeOwner: stop.position.cubeOwner,
    };
    return gameFromPosition(pos, matchOf(ctx.record));
  }

  function currentPlayableGame(): BackgammonGame | null {
    if (isBranching) return game;
    if (!gameCtx || timer > 0 || at === gameCtx.stops.length - 1) return null;
    const stop = gameCtx.stops[at];
    return stop.position.remainingDice.length > 0 ? stopToGame(stop, gameCtx) : null;
  }

  /** Seamlessly branches off the current finished-game stop into interactive analysis. */
  function ensureBranching(): void {
    if (isBranching || !gameCtx) return;
    stopPlaying();
    isBranching = true;
    branchedFromStop = at;
    const stop = gameCtx.stops[at];
    match = matchOf(gameCtx.record);
    game = stopToGame(stop, gameCtx);
    moves = [];
    lastTurn = stop.lastTurn ? { player: stop.lastTurn.player, moves: [...stop.lastTurn.moves] } : null;
    turnStartGame = game.turnPhase === "move" ? BackgammonGame.restore(game.save()) : null;
    const dice = stop.position.remainingDice.length > 0 ? stop.dice : [];
    resetTree(dice.length === 2 ? `From game (${dice.join("-")})` : "From game", dice.length === 2 ? stop.position.turn : null, dice);
    find("replay").hidden = true;
    controlsEl.hidden = false;
  }

  function returnToGame(targetStop = branchedFromStop): void {
    if (!gameCtx) return;
    isBranching = false;
    mode = "live";
    editDraft = null;
    dicePopover.hidden = true;
    hoveredPlay = null;
    testVerdict = null;
    testHintShown = false;
    controlsEl.hidden = true;
    find("replay").hidden = false;
    goTo(targetStop);
  }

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
    root = makeNode(null, label, player, dice, game.save(), match, lastTurn);
    current = root;
  }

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
  // Gameplay & rolling (interactive analysis / branch)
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

  function activePlays(targetGame: BackgammonGame): { moves: Move[]; notation: string; diffText: string; winChance?: number }[] {
    if (useGnubg) {
      if (gnubgResult?.kind !== "play") return [];
      return gnubgResult.plays.map((p) => ({
        moves: resolveNotation(p.notation, targetGame) ?? [],
        notation: p.notation,
        diffText: p.rank === 1 ? `${p.equity >= 0 ? "+" : ""}${p.equity.toFixed(3)}` : p.diff.toFixed(3),
        winChance: p.chances?.win,
      }));
    }
    if (rankedPlays.length === 0) return [];
    const bestScore = rankedPlays[0].score;
    return rankedPlays.map((entry, i) => ({
      moves: entry.moves,
      notation: describePlay(withHits(targetGame, entry.moves), targetGame.turn) || "No move",
      diffText: i === 0 ? "Best" : `\u2212${Math.abs(entry.score - bestScore).toFixed(3)}`,
      winChance: entry.chances.win,
    }));
  }

  function playMoves(steps: Move[]): void {
    if (!isBranching) ensureBranching();
    if (!turnStartGame) return;
    game = BackgammonGame.restore(turnStartGame.save());
    moves = [];
    playSteps(steps);
  }

  // ------------------------------------------------------------------
  // Engine analysis (on-device + sticky optional GNU Backgammon)
  // ------------------------------------------------------------------

  function activeAnalysisTarget(): { game: BackgammonGame; match: SavedMatch } | null {
    if (mode === "edit" || practice) return null;
    if (isBranching) {
      const g = game.turnPhase === "move" && turnStartGame ? turnStartGame : game;
      return { game: g, match };
    }
    if (!gameCtx || timer > 0 || at === gameCtx.stops.length - 1) return null;
    return { game: stopToGame(gameCtx.stops[at], gameCtx), match: matchOf(gameCtx.record) };
  }

  function currentXgid(): string {
    if (mode === "edit" && editDraft) return encodeXgid(editDraft, editDraft.match);
    const target = activeAnalysisTarget();
    if (target) return encodeXgid(target.game.save().state, target.match);
    if (gameCtx) {
      const stop = gameCtx.stops[at];
      return encodeXgid({ ...stop.position, dice: stop.position.remainingDice.length > 0 ? stop.dice : [] }, matchOf(gameCtx.record));
    }
    return encodeXgid(game.save().state, match);
  }

  async function analyzePosition(): Promise<void> {
    const target = activeAnalysisTarget();
    const id = ++evalId;
    clearTimeout(gnubgTimer);
    gnubgError = "";

    if (!target) {
      isThinking = false;
      rankedPlays = [];
      preRollEval = null;
      gnubgResult = null;
      gnubgLoading = false;
      renderSidePanel();
      return;
    }

    const xgid = encodeXgid(target.game.save().state, target.match);
    if (hasGnubg && useGnubg && mode === "live") {
      const cached = gnubgCache.get(xgid);
      if (cached) {
        gnubgResult = cached;
        gnubgLoading = false;
      } else {
        gnubgResult = null;
        gnubgLoading = true;
        gnubgTimer = window.setTimeout(() => void askGnubg(id, xgid), GNUBG_DEBOUNCE_MS);
      }
      isThinking = false;
      renderSidePanel();
      return;
    }

    isThinking = true;
    evalError = "";
    gnubgResult = gnubgCache.get(xgid) ?? null;
    gnubgLoading = false;
    renderSidePanel();
    try {
      if (target.game.turnPhase === "roll") {
        rankedPlays = [];
        const result = await think("position", target.game, target.match);
        if (id !== evalId) return;
        preRollEval = result;
      } else {
        const list = await think("rankPlays", target.game, target.match);
        if (id !== evalId) return;
        rankedPlays = list;
        hoveredPlay = null;
      }
      isThinking = false;
      if (isBranching) render();
      else renderSidePanel();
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
      hoveredPlay = null;
    } catch (error) {
      if (id !== evalId) return;
      gnubgError = error instanceof Error ? error.message : "GNU Backgammon didn't answer.";
    } finally {
      if (id === evalId) {
        gnubgLoading = false;
        if (isBranching) render();
        else renderSidePanel();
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
    ensureBranching();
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
    const xgid = currentXgid();
    const target = mode === "edit" && editDraft ? { pos: editDraft, m: editDraft.match } : (() => {
      const active = activeAnalysisTarget();
      if (active) return { pos: active.game.save().state, m: active.match };
      if (gameCtx) {
        const stop = gameCtx.stops[at];
        return { pos: { ...stop.position, dice: stop.position.remainingDice.length > 0 ? stop.dice : [] }, m: matchOf(gameCtx.record) };
      }
      return { pos: game.save().state, m: match };
    })();
    const link = `${location.origin}/a/${encodeCompact(target.pos, target.m)}`;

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
    ensureBranching();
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
  // Finished-game replay playback & review
  // ------------------------------------------------------------------

  const runBtn = find<HTMLButtonElement>("run");
  const summaryBtn = find<HTMLButtonElement>("summary");

  function stopPlaying(): void {
    clearTimeout(timer);
    timer = 0;
  }

  function showGameStop(isForward = false): void {
    if (!gameCtx || !panel) return;
    const { record, stops } = gameCtx;
    const nameOf = (color: PlayerColor) => (color === "white" ? record.whiteName : record.blackName);
    const stop = stops[at];
    const { event } = stop;
    const isOver = at === stops.length - 1;
    const { turn, remainingDice } = stop.position;
    const playable = currentPlayableGame();

    board.show({ ...stop.position, dice: stop.dice, turnPhase: "move", pendingDouble: false, cubeEnabled: record.cubeEnabled, legalMoves: playable?.getLegalMoves() ?? [] });
    board.showDice(stop.dice, remainingDice, turn, isForward && event?.type === EventType.roll);
    board.markMovable(playable ? playable.getLegalMoves().map((m) => placeOf(m.from, "from")) : []);
    board.showTrail(stop.lastTurn?.player ?? turn, stop.lastTurn?.moves.map(asStep) ?? []);

    const whiteWon = isOver && record.winner === 0;
    const blackWon = isOver && record.winner === 1;
    showPlayers(stop.position, {
      length: record.matchLength as MatchLength,
      whiteScore: Math.min(record.matchLength, record.whiteScore + (whiteWon ? record.points : 0)),
      blackScore: Math.min(record.matchLength, record.blackScore + (blackWon ? record.points : 0)),
    }, { white: record.whiteName, black: record.blackName }, !isOver);

    const decision = panel.show(at, isOver ? describeResult(record) : describeStop(stop, nameOf), timer > 0);
    if (decision?.kind === "play") board.compare(decision.player, decision.best.map(asStep), verdictOf(decision) === "best" ? null : decision.played.map(asStep));

    runBtn.textContent = timer ? "Pause" : isOver ? "Replay" : "Play";
    find<HTMLButtonElement>("back").disabled = at === 0;
    find<HTMLButtonElement>("on").disabled = isOver;
    if (isForward && event) {
      if (event.type === EventType.roll) feel.roll();
      else if (event.type === EventType.move) (isOff(event.b) ? feel.off : stops[at - 1].position.points[event.b] === (event.player === 0 ? -1 : 1) ? feel.hit : feel.move)();
    }
    void analyzePosition();
  }

  function goTo(stopIndex: number, isForward = false): void {
    if (!gameCtx) return;
    if (isBranching) return returnToGame(stopIndex);
    at = Math.max(0, Math.min(gameCtx.stops.length - 1, stopIndex));
    showGameStop(isForward);
  }

  function playOn(): void {
    if (!gameCtx) return;
    timer = 0;
    if (at === gameCtx.stops.length - 1) return showGameStop();
    const isLast = at + 1 === gameCtx.stops.length - 1;
    if (!isLast) timer = window.setTimeout(playOn, PAUSES[gameCtx.stops[at + 1].event!.type] ?? MOVE_PAUSE);
    goTo(at + 1, true);
  }

  function togglePlayback(): void {
    if (!gameCtx) return;
    if (timer) {
      stopPlaying();
      return showGameStop();
    }
    if (at === gameCtx.stops.length - 1) at = 0;
    timer = window.setTimeout(playOn, MOVE_PAUSE);
    showGameStop();
  }

  function startPractice(): void {
    if (!gameCtx || !panel) return;
    const { record, stops } = gameCtx;
    const nameOf = (color: PlayerColor) => (color === "white" ? record.whiteName : record.blackName);
    stopPlaying();
    panelEl.hidden = true;
    practice = practise(exercises, {
      board, nameOf, match: matchOf(record),
      positionAt: (stop) => stops[stop].position,
      say: (...words) => panel!.practise(...words),
      showPlayers: (position) => showPlayers(position, { length: record.matchLength as MatchLength, whiteScore: record.whiteScore, blackScore: record.blackScore }, { white: record.whiteName, black: record.blackName }, true),
      onEnd() { practice = null; panelEl.hidden = false; goTo(stops.length - 1); },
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
      if (!isBranching && !practice) showGameStop();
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
    panel = new ReviewPanel(gameCtx.record, gameCtx.stops, gameCtx.viewer, nameOf, (stop) => { stopPlaying(); goTo(stop); }, startPractice);
    summaryBtn.addEventListener("click", () => { stopPlaying(); goTo(gameCtx.stops.length - 1); });
    runBtn.addEventListener("click", togglePlayback);
    const step = (by: number) => { stopPlaying(); goTo(at + by, by > 0); };
    find("back").addEventListener("click", () => step(-1));
    find("on").addEventListener("click", () => step(1));
    find("leave").addEventListener("click", gameCtx.leave);
  }

  // ------------------------------------------------------------------
  // Rendering (interactive analysis / branch + live panel)
  // ------------------------------------------------------------------

  function drawCurrentTrail(): void {
    if (mode === "edit") {
      board.showTrail(game.turn, []);
      return;
    }
    const target = activeAnalysisTarget();
    if (isBranching && testVerdict && turnStartGame) {
      const bestSteps = withHits(turnStartGame, testVerdict.best).map(asStep);
      const playedSteps = withHits(turnStartGame, testVerdict.played).map(asStep);
      const isBest = verdictOf({ loss: testVerdict.loss }) === "best";
      board.compare(turnStartGame.turn, bestSteps, isBest ? null : playedSteps);
      return;
    }
    if (mode === "live" && target && target.game.turnPhase === "move") {
      const list = activePlays(target.game);
      if (hoveredPlay !== null && list[hoveredPlay]) {
        const preview = withHits(target.game, list[hoveredPlay].moves).map(asStep);
        board.showTrail(target.game.turn, preview, true);
        return;
      }
    }
    if (!isBranching) {
      if (gameCtx) {
        const stop = gameCtx.stops[at];
        board.showTrail(stop.lastTurn?.player ?? stop.position.turn, stop.lastTurn?.moves.map(asStep) ?? []);
      }
      return;
    }
    if (moves.length > 0) {
      board.showTrail(game.turn, moves.map(asStep));
      return;
    }
    if (mode === "live" && game.turnPhase === "move" && turnStartGame) {
      const first = activePlays(turnStartGame)[0];
      if (first) {
        board.showTrail(turnStartGame.turn, withHits(turnStartGame, first.moves).map(asStep), true);
        return;
      }
    }
    if (lastTurn) {
      board.showTrail(lastTurn.player, lastTurn.moves.map(asStep));
      return;
    }
    board.showTrail(game.turn, []);
  }

  function render(isNewRoll = false): void {
    if (!isBranching) {
      showGameStop();
      return;
    }
    const displayGame = mode === "edit" && editDraft ? gameFromPosition(editDraft, editDraft.match) : game;
    const displayMatch = mode === "edit" && editDraft ? editDraft.match : match;
    const now = displayGame.serialize();
    board.show(now);
    board.showDice(now.dice, now.remainingDice, now.turn, isNewRoll);
    const movable = mode === "edit" || testVerdict ? [] : now.legalMoves.map((m) => placeOf(m.from, "from"));
    board.markMovable(movable);
    drawCurrentTrail();
    const names = gameCtx ? { white: gameCtx.record.whiteName, black: gameCtx.record.blackName } : { white: "White", black: "Black" };
    showPlayers(now, displayMatch, names, mode !== "edit");
    renderControls();
    renderSidePanel();
  }

  function renderControls(): void {
    controlsEl.replaceChildren();
    if (!isBranching) return;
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
        btn("\u25c0\uFE0E", "quiet arrow", undo, !canBack),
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
    if (practice) return;

    if (mode === "edit" && editDraft) {
      panelEl.append(buildEditPanel(editDraft));
      return;
    }

    // Banner when exploring a branch off a finished game
    if (gameCtx && isBranching) {
      const banner = el("section", "analyze-card branch-banner");
      banner.append(
        el("div", "analyze-head",
          el("h2", "", "Exploring a branch"),
          btn("Back to game", "quiet", () => returnToGame()),
        ),
      );
      panelEl.append(banner);
    }

    const target = activeAnalysisTarget();

    // Standalone / branching header card: Live/Test toggle + score chip + win bar
    if (isBranching) {
      const topCard = el("section", "analyze-card");
      const bar = el("div", "analyze-bar");
      const seg = el("div", "analyze-seg",
        btn("Live hints", mode === "live" ? "on" : "", () => { mode = "live"; testVerdict = null; render(); }),
        btn("Test myself", mode === "test" ? "on" : "", () => { mode = "test"; testVerdict = null; testHintShown = false; render(); }),
      );
      const scoreText = `${match.whiteScore}\u2013${match.blackScore} to ${match.length}${match.isCrawfordGame ? " \u00b7 Cr" : ""} \u00b7 Cube ${game.doublingCube}`;
      bar.append(seg, btn(scoreText, "score-chip", openEdit));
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
    }

    // Main unified engine card (DoubleCube or GNU Backgammon via toggle)
    if (target) {
      const card = el("section", "analyze-card");
      if (hasGnubg && mode === "live") {
        const engineSeg = el("div", "analyze-seg engine-seg",
          btn("DoubleCube", !useGnubg ? "on" : "", () => {
            if (!useGnubg) return;
            useGnubg = false;
            hoveredPlay = null;
            clearTimeout(gnubgTimer);
            gnubgLoading = false;
            void analyzePosition();
          }),
          btn("GNU Backgammon", useGnubg ? "on" : "", () => {
            if (useGnubg) return;
            useGnubg = true;
            hoveredPlay = null;
            void analyzePosition();
          }),
        );
        card.append(el("div", "analyze-bar", el("span", "engine-label", "Engine"), engineSeg));
      }

      if (useGnubg && mode === "live") {
        card.append(...buildGnubgContent(target.game));
      } else if (evalError) {
        card.append(el("p", "analyze-note", evalError), btn("Try again", "quiet", () => void analyzePosition()));
      } else if (target.game.turnPhase === "roll") {
        card.append(...buildCubeCard(target.game));
      } else if (isBranching && mode === "test") {
        card.append(...buildTestCard());
      } else {
        card.append(...buildRankedCard(target.game));
      }
      if (!isBranching) {
        card.append(el("div", "analyze-tools",
          btn("Pick dice", "quiet", () => { dicePopover.hidden = !dicePopover.hidden; }),
          btn("Edit board", "quiet", openEdit),
        ));
      }
      panelEl.append(card);
    }

    if (isBranching) {
      const line = activeLine();
      if (line.length > 1 || root.children.length > 0) panelEl.append(buildMovesCard(line));
    }
  }

  function currentChances(): Chances | null {
    if (useGnubg && gnubgResult) {
      if (gnubgResult.kind === "cube") return gnubgResult.chances ?? null;
      const idx = hoveredPlay ?? 0;
      return gnubgResult.plays[idx]?.chances ?? gnubgResult.plays[0]?.chances ?? null;
    }
    if (game.turnPhase === "roll") return preRollEval?.chances ?? null;
    const idx = hoveredPlay ?? 0;
    if (rankedPlays.length > 0) return rankedPlays[idx]?.chances ?? rankedPlays[0].chances;
    return preRollEval?.chances ?? null;
  }

  function buildCubeCard(targetGame: BackgammonGame): Node[] {
    const turnName = targetGame.turn === "white" ? "White" : "Black";
    const head = el("div", "analyze-head", el("h2", "", `${turnName} to roll`), el("span", "", isThinking ? "Thinking..." : ""));
    if (!preRollEval) return [head, el("p", "analyze-note", isThinking ? "Evaluating position..." : "Roll or pick dice to see top moves.")];

    const { advice, chances } = preRollEval;
    const mayDouble = canDouble(targetGame);
    const badgeText = !mayDouble ? "Cube unavailable"
      : advice.isTooGood ? "Too good to double"
      : !advice.shouldDouble ? "No double"
      : advice.shouldTake ? "Double \u00b7 Take"
      : "Double \u00b7 Drop";
    const badgeClass = !mayDouble ? "badge-muted" : advice.shouldDouble ? "badge-best" : "badge-muted";
    head.lastChild!.replaceWith(el("span", `analyze-badge ${badgeClass}`, badgeText));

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
          ? `${turnName} should double; ${opponentOf(targetGame.turn) === "white" ? "White" : "Black"} should ${advice.shouldTake ? "take" : "drop"}.`
          : `Not a double yet (${percent(chances.win)} to win).`;
    return [head, rows, el("p", "analyze-note", note)];
  }

  function buildPlayList(targetGame: BackgammonGame, entries: { moves: Move[]; notation: string; diffText: string; winChance?: number }[]): HTMLElement {
    const list = el("ol", "play-list");
    entries.forEach((entry, i) => {
      const row = el("button", `play-row ${i === 0 ? "selected" : ""}`) as HTMLButtonElement;
      row.append(
        el("span", `play-rank ${i === 0 ? "top" : ""}`, String(i + 1)),
        el("b", "play-notation", entry.notation),
        el("span", "play-stats",
          el("em", i === 0 ? "top" : "", entry.diffText),
          el("small", "", entry.winChance !== undefined ? `${percent(entry.winChance)} win` : ""),
        ),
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
      row.addEventListener("click", () => {
        if (entry.moves.length > 0) playMoves(entry.moves);
      });
      list.append(el("li", "", row));
    });
    return list;
  }

  function buildRankedCard(targetGame: BackgammonGame): Node[] {
    const turnName = targetGame.turn === "white" ? "White" : "Black";
    const diceText = targetGame.dice.join("-");
    const head = el("div", "analyze-head", el("h2", "", `Top moves for ${turnName} (${diceText})`), el("span", "", isThinking ? "Thinking..." : isBranching ? "Click to play" : "Click to branch"));
    if (isThinking && rankedPlays.length === 0) return [head, el("p", "analyze-note", "Analyzing legal plays...")];
    const entries = activePlays(targetGame);
    if (entries.length === 0) return [head, el("p", "analyze-note", "No legal moves.")];
    const tip = el("p", "analyze-note", moves.length > 0 ? "Tap End turn to record this move, or click another play." : "Hover a move to preview arrows; click to play it.");
    return [head, buildPlayList(targetGame, entries), tip];
  }

  function buildGnubgContent(targetGame: BackgammonGame): Node[] {
    const turnName = targetGame.turn === "white" ? "White" : "Black";
    const isRoll = targetGame.turnPhase === "roll";
    const title = isRoll ? `${turnName} to roll` : `Top moves for ${turnName} (${targetGame.dice.join("-")})`;
    const head = el("div", "analyze-head", el("h2", "", title), el("span", "", gnubgLoading ? "Analyzing..." : isRoll ? "2-ply" : isBranching ? "Click to play" : "Click to branch"));

    if (gnubgError) return [head, el("p", "analyze-note", gnubgError), btn("Try again", "quiet", () => void askGnubg())];
    if (gnubgLoading && !gnubgResult) return [head, el("p", "analyze-note", "Asking GNU Backgammon (2-ply)...")];

    if (gnubgResult?.kind === "play") {
      const entries = activePlays(targetGame);
      if (entries.length === 0) return [head, el("p", "analyze-note", "No legal moves.")];
      const tip = el("p", "analyze-note", moves.length > 0 ? "Tap End turn to record this move, or click another play." : "Hover a move to preview arrows; click to play it.");
      return [head, buildPlayList(targetGame, entries), tip];
    }

    if (gnubgResult?.kind === "cube") {
      head.lastChild!.replaceWith(el("span", "analyze-badge badge-best", gnubgResult.action));
      const rows = el("div", "cube-rows");
      gnubgResult.rows.forEach((row, i) => {
        const diffText = i === 0 ? "" : ` (${row.diff >= 0 ? "+" : ""}${row.diff.toFixed(3)})`;
        rows.append(el("div", `cube-row ${i === 0 ? "best" : ""}`, el("span", "", row.label), el("b", "", `${row.equity >= 0 ? "+" : ""}${row.equity.toFixed(3)}${diffText}`)));
      });
      const note = gnubgResult.chances ? `${turnName} has a ${percent(gnubgResult.chances.win)} chance to win (2-ply GNU Backgammon).` : "2-ply GNU Backgammon cube evaluation.";
      return [head, rows, el("p", "analyze-note", note)];
    }

    return [head, el("p", "analyze-note", "Waiting for GNU Backgammon...")];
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
    const turnSel = selectField("To play", [{ value: "white", label: "White" }, { value: "black", label: "Black" }], d.turn, (val) => { d.turn = val as PlayerColor; render(); });
    const cubeSel = selectField("Cube", [1, 2, 4, 8, 16, 32, 64].map((v) => ({ value: String(v), label: v === 1 ? "Centered (1)" : String(v) })), String(d.doublingCube), (val) => {
      d.doublingCube = Number(val);
      if (d.doublingCube === 1) d.cubeOwner = "none";
      else if (d.cubeOwner === "none") d.cubeOwner = "white";
      render();
    });
    const ownerSel = selectField("Cube owner", [{ value: "none", label: "Centered" }, { value: "white", label: "White" }, { value: "black", label: "Black" }], d.cubeOwner, (val) => {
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
    const whiteScoreSel = selectField("White score", Array.from({ length: d.match.length }, (_, i) => ({ value: String(i), label: String(i) })), String(d.match.whiteScore), (val) => { d.match.whiteScore = Number(val); render(); });
    const blackScoreSel = selectField("Black score", Array.from({ length: d.match.length }, (_, i) => ({ value: String(i), label: String(i) })), String(d.match.blackScore), (val) => { d.match.blackScore = Number(val); render(); });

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
      if (gameCtx && isBranching) return returnToGame();
      if (gameCtx) return gameCtx.leave();
    }
    const isOnLine = event.target === find("position");
    if (!isBranching && gameCtx) {
      if (!isOnLine && event.key === "ArrowLeft") { stopPlaying(); goTo(at - 1); }
      else if (!isOnLine && event.key === "ArrowRight") { stopPlaying(); goTo(at + 1, true); }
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
    if (gameCtx.startsReview) goTo(gameCtx.stops.length - 1);
    else togglePlayback();
    void runFullReview();
  } else {
    render();
    void analyzePosition();
  }
}

// ------------------------------------------------------------------
// Helpers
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
