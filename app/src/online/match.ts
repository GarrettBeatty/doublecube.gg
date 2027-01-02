import { MATCH_LENGTHS } from "../../../server/src/protocol";
import type { MatchLoss, PlayerColor, SerializedMatchState, ServerMessage, WinType } from "../../../server/src/protocol";
import { BackgammonGame, canDouble, opponentOf } from "../../../server/src/rules";
import { Automatic } from "../automatic";
import { Board, indexOf, placeOf, type BoardEvents } from "../board";
import { celebrate } from "../confetti";
import { matchOf } from "../engine/review";
import { feel } from "../feel";
import { adviseOnDouble, hintFor } from "../hints";
import { HOUSE_RULES } from "../house-rules";
import { isOff, pathsFrom, quickMove, resignChoices, swapDice, targetsFrom } from "../paths";
import { ask, asStep, closeQuestion, find, points, share, showPlayers, wait, type Answer } from "../screen";
import { settings, SITE } from "../settings";
import { statistics } from "../statistics";
import { Chat } from "./chat";
import { formatTime, FREE_SECONDS, MatchClock } from "./clock";
import { MatchConnection } from "./connection";
import { seedFor } from "./dice-notes";
import { boardAddress, matchAddress } from "./links";
import { pauseBefore } from "./pace";
import { closeLobby, showOpenInvite } from "./lobby";
import { searchNotes } from "./search-notes";
import { linkTo, SERVER } from "./server";
import { ServerGame } from "./server-game";

const PASS_MS = 1700;
const RESULT_MS = 1100;
/** How long to wait for the server's answer to giving up. */
const ANSWER_MS = 2000;
/** Short interruptions aren't worth mentioning. */
const AWAY_MS = 6000;
const WIN_NAMES: Record<WinType, string> = { normal: "Single game", gammon: "Gammon", backgammon: "Backgammon" };
const FACTORS: Record<WinType, number> = { normal: 1, gammon: 2, backgammon: 3 };

const NOBODY_PLAYED = "Nobody played for a long time.";

const nothing = () => {};
/** What touching the board does, which is nothing before a match is open. */
let touch: BoardEvents = { pickUp: () => [], drop: nothing, quickMove: nothing, tapDice: nothing, tapCube: nothing };
const board = new Board(find("board"), find("table"), {
  pickUp: (place) => touch.pickUp(place),
  drop: (from, to) => touch.drop(from, to),
  quickMove: (from) => touch.quickMove(from),
  tapDice: () => touch.tapDice(),
  tapCube: () => touch.tapCube(),
});

/** The start of a game behind the questions that come before a match. */
export function showEmptyBoard(opponent: string): void {
  hideForOnline();
  const position = new BackgammonGame().serialize();
  board.show(position);
  showPlayers(position, null, { white: "You", black: opponent }, false);
}

const OFFLINE_ONLY = ["match", "flipping", "resign", "hint", "playing"];

function hideForOnline(): void {
  document.body.classList.add("at-table");
  for (const id of OFFLINE_ONLY) find(id).hidden = true;
}

/** When a match can't be played on the server after all. */
export function showForDevice(): void {
  for (const id of OFFLINE_ONLY) find(id).hidden = false;
}

/** Opens one match, to play in it, or to watch it without a token. @param level The computer's, if it is the opponent. */
export function openMatch(code: string, seatToken: string | null, level?: number): void {
  hideForOnline();
  const [main, undo, double, hint] = ["main", "undo", "double", "hint"].map((id) => find<HTMLButtonElement>(id));
  const menu = find<HTMLDialogElement>("options");

  let me: PlayerColor | null = null;
  let computerLevel = level ?? null;
  let isHinting = false;
  let names: Record<PlayerColor, string> = { white: "White", black: "Black" };
  let match: SerializedMatchState | null = null;
  let table = new ServerGame(null, () => false);
  let clock: MatchClock | null = null;
  let result: Extract<ServerMessage, { type: "game_over" }> | null = null;
  let lastNumber = 0;
  let moveCount = 0;
  let watchers = 0;

  let isOpponentHere = true;
  let awaySince = 0;
  let hasBothArrived = false;
  let hasLost = false;
  /** A stranger who was found for this match and isn't here yet. */
  let awaited: { name: string; until: number } | null = null;

  /** While something is shown that shouldn't be interrupted, and while the server is asked for something only it knows. */
  let isBusy = false;
  let isAsking = false;
  let isReady = false;
  let isOpponentReady = false;
  let hasEnded = false;
  let hasGivenUp = false;
  let news = "";
  let question = "";
  let wasShort = false;

  touch = {
    pickUp(place) {
      const targets = canAct() ? targetsFrom(table.game, place) : [];
      if (targets.length > 0) feel.pickUp();
      return targets;
    },
    drop(from, to) {
      const steps = canAct() && pathsFrom(table.game, indexOf(from, me!)).get(indexOf(to, me!));
      if (steps) play(steps);
    },
    quickMove(from) {
      const move = canAct() && quickMove(table.game, indexOf(from, me!));
      if (move) play([move]);
    },
    tapDice() {
      if (!canAct()) return;
      if (table.game.turnPhase === "roll") roll();
      else if (swapDice(table.game)) { feel.click(); show(); }
    },
    tapCube() { if (!double.disabled && !double.hidden) offerDouble(); },
  };

  const connection = new MatchConnection(`${SERVER.replace(/^http/, "ws")}/ws/match/${code}`, seatToken, {
    receive: (message) => { queue = queue.then(() => receive(message)).catch((error) => console.error(error)); },
    change(isConnected) {
      hasLost = !isConnected;
      isAsking = false;
      if (match) show();
      else if (!isConnected && !awaited && !computerLevel) showOpenInvite(code, "Connecting...", cancelInvite);
    },
    fail: (reason) => end("This match isn't open here", reason),
  });
  /** One message after the other, because some take a moment to show. */
  let queue = Promise.resolve();
  const chat = new Chat(code, seatToken ? (text) => connection.send({ type: "chat", text }) : null);

  const automatic = new Automatic({
    // A first turn that plays itself would start a match with someone who isn't there.
    game: () => (canAct() && clock?.startsWithin(performance.now()) == null ? table.game : null),
    moveCount: () => table.moves.length,
    isInterrupted: () => document.hidden || board.isHeld || document.querySelector("dialog[open]") !== null,
    act: (step) => (step === "roll" ? roll() : step === "done" ? goOn() : play([step])),
  });

  const nameOf = (color: PlayerColor) => (color === me ? "You" : names[color]);
  const does = (color: PlayerColor, verb: string) => `${nameOf(color)} ${color === me ? verb : `${verb}s`}`;
  const opponent = () => names[opponentOf(me ?? "white")];
  const isMatchOver = () => match !== null && Math.max(match.whiteScore, match.blackScore) >= match.length;
  const canAct = () => me !== null && connection.isConnected && !isBusy && !isAsking && !hasEnded && !result && table.isMyTurn && !table.resignOffer;
  /** Whether a player who goes away now could run out of time. */
  const isTimed = () => me !== null && clock !== null && hasBothArrived && !isMatchOver() && !hasEnded;

  // ------------------------------------------------------------------
  // What the player does
  // ------------------------------------------------------------------

  function play(steps: { from: number; to: number }[]): void {
    table.play(steps);
    moveCount += steps.length;
    const last = table.moves.at(-1);
    if (last) soundOf(last)();
    news = "";
    show();
  }

  const soundOf = ({ to, hits }: { to: number; hits: boolean }) => (hits ? feel.hit : isOff(to) ? feel.off : feel.move);

  /** For what only the server can answer. */
  function request(send: () => boolean): void {
    isAsking = send();
    refresh();
  }

  function roll(): void {
    request(() => connection.send({ type: "roll_dice" }));
  }

  function offerDouble(): void {
    feel.click();
    request(() => connection.send({ type: "offer_double" }));
  }

  function goOn(): void {
    if (table.resignOffer?.by === me) return request(() => connection.send({ type: "respond_resign", accept: false }));
    if (!canAct()) return;
    if (table.game.turnPhase === "roll") return roll();
    if (table.game.turnPhase !== "move" || table.game.getLegalMoves().length > 0) return;
    table.endTurn();
    news = "";
    feel.turn();
    show();
  }

  function askToResign(): void {
    const { game } = table;
    const score = me === "white" ? match!.blackScore : match!.whiteScore;
    const choices = resignChoices(game, me!, match!.length - score);
    const text = choices.length === 1
      ? `${opponent()} will score ${points(game.doublingCube)}.`
      : `${opponent()} can refuse if there's more to win by playing on. The biggest offer always ends the game.`;
    ask("Resign this game?", text, [
      ...choices.map((type) => ({
        label: choices.length === 1 ? "Resign" : `${WIN_NAMES[type]}: ${points(game.doublingCube * FACTORS[type])}`,
        isDanger: true,
        act: () => request(() => connection.send({ type: "resign", winType: type })),
      })),
      { label: "Cancel", act: () => {} },
    ]);
  }

  function askToGiveUp(): void {
    const isLoss = hasBothArrived && !isMatchOver();
    const effect = isLoss ? `You lose it, and ${opponent()} wins.`
      : isMatchOver() ? "It's already decided, so this only closes it."
      : clock?.startsWithin(performance.now()) != null ? "It hasn't really begun, so nobody loses."
      : `${opponent()} hasn't been here yet, so nobody loses.`;
    if (computerLevel) {
      return ask("Give up this match?", "It goes away for good, and doesn't count as a loss. To take a break, just leave the page. You can come back from My games.", [
        { label: "Give up", isDanger: true, act: () => { if (!giveUp()) ask("There's no connection right now", "Please try again in a moment.", [{ label: "OK", act: () => {} }]); } },
        { label: "Cancel", act: () => {} },
      ]);
    }
    ask("Give up this match?", effect + (isTimed() || awaited ? "" : " To take a break, just leave the page. Nothing is lost."), [
      { label: "Give up", isDanger: true, act: () => {
        // The opponent may have arrived while the question was open.
        if (isLoss !== (hasBothArrived && !isMatchOver())) return askToGiveUp();
        if (!(isMatchOver() ? leave() : giveUp())) ask("There's no connection right now", "Please try again in a moment.", [{ label: "OK", act: () => {} }]);
      } },
      { label: "Cancel", act: () => {} },
    ]);
  }

  /** Gives up the match. The board stays, and the server's answer brings up what can be done next. */
  function giveUp(): boolean {
    if (!connection.send({ type: "leave_match" })) return false;
    hasEnded = hasGivenUp = true;
    automatic.stop();
    // Should the connection break just now
    setTimeout(() => describeGivingUp(false), ANSWER_MS);
    return true;
  }

  function describeGivingUp(isLoss: boolean): void {
    if (!hasGivenUp) return;
    hasGivenUp = false;
    end("You gave up the match", isLoss ? `${opponent()} wins it.` : "");
  }

  /** Closes a match that is over, or an invite. */
  function leave(): boolean {
    if (!connection.send({ type: "leave_match" })) return false;
    hasEnded = true;
    // A moment for the message to get away
    setTimeout(() => location.assign(`${SITE}/`), 150);
    return true;
  }

  function cancelInvite(): void {
    ask("Cancel this invite?", "The link will stop working.", [
      // The friend may have joined while the question was open.
      { label: "Cancel it", isDanger: true, act: () => { if (!match && !leave()) cancelInvite(); } },
      { label: "Keep it", act: () => {} },
    ]);
  }

  // ------------------------------------------------------------------
  // What the server says
  // ------------------------------------------------------------------

  async function receive(message: ServerMessage): Promise<void> {
    if ("computerLevel" in message && message.computerLevel) computerLevel = message.computerLevel;
    if (computerLevel && !document.hidden) await wait(pauseBefore(message, opponentOf(me ?? "white"), table));
    if ("clock" in message && message.clock) {
      clock = new MatchClock(message.clock, performance.now());
      // Strangers can both be here without the match counting yet.
      if (clock.running) hasBothArrived = true;
    }
    if ("nextDiceHash" in message && message.nextDiceHash) connection.send({ type: "dice_seed", hash: message.nextDiceHash, seed: seedFor(message.nextDiceHash) });

    switch (message.type) {
      case "waiting":
        if (computerLevel) return refresh();
        awaited = message.opponentName ? { name: message.opponentName, until: performance.now() + (message.startMs ?? 0) } : null;
        if (message.opponentName) {
          names = { white: message.opponentName, black: message.opponentName };
          find("give-up").hidden = false;
          closeLobby();
        }
        else showOpenInvite(code, "Waiting for your friend to open the link...", cancelInvite);
        return refresh();

      case "match_started":
      case "match_resumed": {
        const isNew = message.type === "match_started";
        const isFirst = me === null;
        if (isFirst || me !== message.playerColor) table = new ServerGame(message.playerColor, (action) => connection.send(action));
        me = message.playerColor;
        names = { white: message.opponentName, black: message.opponentName };
        isOpponentHere = message.opponentIsHere;
        awaySince = performance.now();
        hasBothArrived ||= message.bothArrived ?? false;
        if (isNew && message.match.gameNumber === 1) {
          hasBothArrived = message.bothArrived ?? false;
          moveCount = 0;
          statistics.matchStarted(computerLevel ?? "online");
        }
        if (!computerLevel) chat.setOpponent(message.opponentName);
        begin(message.match, message.state, isNew, isNew ? describeStart(message.match) : isFirst ? "You're back in the match." : "");
        return;
      }

      case "watching":
        names = { white: message.whiteName, black: message.blackName };
        begin(message.match, message.state, message.isNewGame, message.isNewGame
          ? message.match.gameNumber === 1 ? "They're playing again!" : `Game ${message.match.gameNumber}.${message.match.isCrawfordGame ? " Crawford game, no doubling." : ""}`
          : `You're watching ${computerLevel ? `${names.white === "Computer" ? names.black : names.white} play the computer, level ${computerLevel}` : `${message.whiteName} play ${message.blackName}`}.`);
        return;

      case "state_update": {
        const [, color, action] = /^(white|black)_(\w+)$/.exec(message.lastEvent ?? "") ?? [];
        const actor = (color ?? table.game.turn) as PlayerColor;
        isAsking = false;
        if (!table.update(message.state, message.lastEvent, message.move)) return refresh();
        news = "";
        if (action === "moved") { moveCount++; if (table.moves.length > 0) soundOf(table.moves.at(-1)!)(); }
        else if (action === "ended_turn") feel.turn();
        else if (action === "rolled") {
          automatic.begin();
          feel.roll();
          if (computerLevel && actor !== me) news = `${nameOf(actor)} rolled ${message.state.dice.join("-")}.`;
        }
        else if (action === "rolled_no_moves") return showPass(actor, message.state.dice);
        else if (action === "offered_double") news = actor === me ? `You doubled. Waiting for ${opponent()}...` : me ? "" : `${does(actor, "double")} to ${message.state.doublingCube * 2}.`;
        else if (action === "accepted_double") news = `${does(actor, "take")}. The cube is now at ${message.state.doublingCube}.`;
        else if (action === "refused_resignation") news = actor === me ? "" : `${nameOf(actor)} refuses, and plays on to win more.`;
        else if (action === "withdrew_resignation") news = actor === me ? "" : `${nameOf(actor)} took the offer to resign back.`;
        else if ((action === "ready_for_next_game" || action === "requested_rematch") && actor !== me) {
          isOpponentReady = true;
          news = action === "requested_rematch" ? `${nameOf(actor)} wants a rematch.` : `${nameOf(actor)} is ready for the next game.`;
        }
        return show(action === "rolled");
      }

      case "game_over":
        return finish(message);

      case "opponent_presence": {
        const wasAway = !isOpponentHere && performance.now() - awaySince > AWAY_MS;
        isOpponentHere = message.isHere;
        awaySince = performance.now();
        if (clock?.startsWithin(performance.now()) == null) hasBothArrived ||= message.isHere;
        if (wasAway && message.isHere) news = `${opponent()} is here.`;
        return refresh();
      }

      case "watchers":
        watchers = message.count - (me ? 0 : 1);
        return refresh();

      case "chat":
        return chat.receive(message.by, nameOf(message.by), message.text, me !== null && message.by !== me);

      case "chat_history":
        return chat.restore(message.lines.map(({ by, text }) => ({ name: nameOf(by), text, isFromOpponent: by !== me })));

      case "match_closed":
        return describeClosing(message);

      case "error":
        isAsking = false;
        if (match && message.code !== "CHAT_TOO_FAST") { automatic.stop(); table.correct(); }
        news = message.message;
        if (match) show();
        return;
    }
  }

  function begin(newMatch: SerializedMatchState, state: Parameters<ServerGame["load"]>[0], isNewGame: boolean, words: string): void {
    match = newMatch;
    awaited = null;
    isAsking = false;
    if (isNewGame || state.turnPhase !== "game_over") { result = null; isReady = isOpponentReady = false; }
    closeLobby();
    find("playing").hidden = me === null;
    find("resign").hidden = find("give-up").hidden = me === null;
    find("share-watching").hidden = false;
    if (me && computerLevel) offerForComputer();
    board.flip(me === "black");
    table.load(state, isNewGame);
    if (isNewGame) automatic.begin();
    news = words;
    if (isNewGame) feel.roll();
    show(isNewGame);
  }

  /** What only makes sense against the computer. */
  function offerForComputer(): void {
    hint.hidden = false;
    const again = find("match");
    if (!again.hidden) return;
    again.hidden = false;
    again.querySelector("p")!.textContent = `New match against level ${computerLevel}, in points`;
    // The one on screen stays in the player's list.
    again.querySelector(".lengths")!.replaceChildren(...MATCH_LENGTHS.map((length) => {
      const button = Object.assign(document.createElement("button"), { className: "quiet", textContent: String(length) });
      button.addEventListener("click", () => location.assign(boardAddress(`?mode=computer&level=${computerLevel}&length=${length}`)));
      return button;
    }));
  }

  async function giveHint(): Promise<void> {
    if (hint.hidden || hint.disabled || isHinting || !canAct()) return;
    const { game } = table;
    const before = JSON.stringify(game.save());
    isHinting = true;
    feel.click();
    news = "Thinking...";
    refresh();
    try {
      const { text, steps } = await hintFor(game, savedMatch());
      if (before !== JSON.stringify(table.game.save())) return;
      if (steps.length > 0) board.showTrail(game.turn, steps.map(asStep), true);
      news = text;
    } catch (error) {
      console.error(error);
      news = "The hint didn't load. Please try again.";
    } finally {
      isHinting = false;
      if (news === "Thinking...") news = "";
      refresh();
    }
  }

  /** The score in the form that the engine reads. */
  function savedMatch() {
    return matchOf({ ...match!, matchLength: match!.length });
  }

  function describeStart({ gameNumber, isCrawfordGame, length }: SerializedMatchState): string {
    if (gameNumber > 1) return `Game ${gameNumber}.${isCrawfordGame ? " Crawford game, no doubling." : ""}`;
    return clock ? `You have ${FREE_SECONDS} free seconds a turn, then your own time runs.` : `A match to ${points(length)} against ${opponent()}.`;
  }

  async function showPass(player: PlayerColor, dice: number[]): Promise<void> {
    isBusy = true;
    feel.roll();
    show();
    board.showDice(dice, dice[0] === dice[1] ? [...dice, ...dice] : dice, player, true);
    news = `${nameOf(player)} rolled ${dice.join("-")} and can't move.`;
    refresh();
    await wait(PASS_MS);
    isBusy = false;
    news = "";
    feel.turn();
    show();
  }

  async function finish(message: NonNullable<typeof result>): Promise<void> {
    // Sent again after a reconnect, which is no reason to celebrate twice.
    const isRepeated = result !== null;
    result = message;
    match = message.match;
    lastNumber = message.number ?? 0;
    isAsking = false;
    table.finish(message.state);
    news = me ? "" : describeResult(message);
    if (isRepeated) return show();
    if (me && isMatchOver()) statistics.matchEnded(computerLevel ?? "online", message.winner, message.winType, moveCount);
    isBusy = true;
    show();
    if (message.winner === me) { feel.win(); celebrate(); } else feel.turn();
    // A moment to see how the game ended
    await wait(RESULT_MS);
    isBusy = false;
    show();
  }

  function describeResult({ winner, winType, pointsAwarded }: NonNullable<typeof result>): string {
    const kind = winType === "normal" ? "" : ` with a ${winType}`;
    return isMatchOver() ? `${does(winner, "win")} the match${kind}.` : `${does(winner, "win")} ${points(pointsAwarded)}${kind}.`;
  }

  function describeClosing({ winner, calledOff, opponentLeft, number }: Extract<ServerMessage, { type: "match_closed" }>): void {
    lastNumber = number ?? lastNumber;
    if (hasGivenUp) return describeGivingUp(winner !== undefined);
    // This player closed it, and is on the way to another page.
    if (hasEnded) return;
    if (calledOff === "opponent") {
      const words = `${opponent()} wasn't there, so nobody loses.`;
      if (!searchNotes.goOn(code, `${words} We're looking for someone else.`)) return end("The match was called off", words);
      hasEnded = true;
      feel.turn();
      return location.assign(boardAddress("?mode=opponent"));
    }
    if (calledOff) return end("The match was called off", "You didn't play in time. Nobody loses.");
    if (!match) return end("This invite is no longer open", "You can make a new one.");
    if (!me) {
      return end("The match is over", winner ? `${names[opponentOf(winner)]} left, so ${names[winner]} wins the match.`
        : isMatchOver() ? "The players have left."
        : opponentLeft ? "One of the players left." : NOBODY_PLAYED);
    }
    if (winner === me) { feel.win(); celebrate(); }
    end(winner === me ? "You win the match" : "The match is over", opponentLeft ? `${opponent()} left.` : NOBODY_PLAYED);
  }

  function end(title: string, text: string): void {
    hasEnded = true;
    connection.close();
    closeLobby();
    menu.close();
    if (match) show();
    const home: Answer = { label: "Home page", act: () => location.assign(`${SITE}/`) };
    question = "end";
    ask(title, text, lastNumber ? [{ label: "Analyze game", act: review }, home] : [home, { label: "My games", act: () => location.assign(`${SITE}/games`) }]);
  }

  // ------------------------------------------------------------------
  // The screen
  // ------------------------------------------------------------------

  function show(isNewRoll = false): void {
    const state = table.game.serialize();
    const isOver = result !== null || state.turnPhase === "game_over";
    board.show(state);
    board.showDice(isOver ? [] : state.dice, state.remainingDice, state.turn, isNewRoll);
    board.markMovable(canAct() ? state.legalMoves.map((move) => placeOf(move.from, "from")) : []);
    // The opponent's moves show while they make them, and until this player begins.
    const isTheirs = state.turn !== me && table.moves.length > 0;
    const trail = isOver ? null : isTheirs ? { player: state.turn, moves: table.moves } : table.moves.length === 0 ? table.lastTurn : null;
    board.showTrail(trail?.player ?? "white", trail?.moves.map(asStep) ?? []);
    showPlayers(state, match, { white: nameOf("white"), black: nameOf("black") }, !isOver && !hasEnded);
    if (automatic.plan()) news ||= "Forced move.";
    refresh();
  }

  function refresh(): void {
    const { game } = table;
    const isMoving = game.turnPhase === "move";
    const isDone = isMoving && game.getLegalMoves().length === 0;
    const isTakingBack = table.resignOffer !== null && table.resignOffer.by === me;
    main.textContent = isTakingBack ? "Take it back" : isMoving ? "Done" : "Roll";
    main.disabled = isTakingBack ? isAsking || !connection.isConnected : !canAct() || (isMoving ? !isDone : game.turnPhase !== "roll");
    undo.disabled = !canAct() || !table.canUndo;
    double.hidden = !game.cubeEnabled;
    double.disabled = !canAct() || !canDouble(game);
    hint.disabled = !canAct() || isDone;
    showQuestion();
    tick();
  }

  /** The questions that the position asks. Each goes away by itself once it is answered or too late. */
  function showQuestion(): void {
    if (!me || isBusy || hasEnded || !match) return;
    const { resignOffer, game } = table;
    const wanted = result ? (isReady ? "" : `result ${isOpponentReady}`)
      : game.pendingDouble && game.turn !== me ? "double"
      : resignOffer && resignOffer.by !== me ? "resign" : "";
    if (wanted === question) return;
    question = wanted;
    closeQuestion();
    if (wanted.startsWith("result")) askAfterGame(result!);
    else if (wanted === "double") {
      const value = game.doublingCube * 2;
      feel.turn();
      ask(`${opponent()} doubles to ${value}`, `Play on for ${value}, or give up the game and lose ${points(value / 2)}?`, [
        { label: "Take", act: () => request(() => connection.send({ type: "respond_double", accept: true })) },
        { label: "Drop", act: () => request(() => connection.send({ type: "respond_double", accept: false })) },
        ...(computerLevel ? [{ label: "Hint", help: () => adviseOnDouble(game, savedMatch()) }] : []),
      ], false);
    } else if (wanted === "resign") {
      const { winType } = resignOffer!;
      feel.turn();
      ask(`${opponent()} resigns`, `${WIN_NAMES[winType]}, which gives you ${points(game.doublingCube * FACTORS[winType])}. Accept, or play on to win more?`, [
        { label: "Accept", act: () => request(() => connection.send({ type: "respond_resign", accept: true })) },
        { label: "Play on", act: () => request(() => connection.send({ type: "respond_resign", accept: false })) },
      ], false);
    }
  }

  const review = () => location.assign(matchAddress(code, lastNumber));

  function askAfterGame(over: NonNullable<typeof result>): void {
    const isOver = isMatchOver();
    const reason: Partial<Record<MatchLoss, string>> = { time: `${over.winner === me ? `${opponent()} ran` : "You ran"} out of time. ` };
    const ready = !isOpponentReady ? "" : isOver ? ` ${opponent()} wants a rematch.` : ` ${opponent()} is ready.`;
    const score = `You ${me === "white" ? match!.whiteScore : match!.blackScore}, ${opponent()} ${me === "white" ? match!.blackScore : match!.whiteScore}`;
    const again = () => {
      isReady = true;
      connection.send({ type: isOver ? "rematch" : "next_game" });
      refresh();
    };
    ask(describeResult(over).slice(0, -1), `${(over.endedBy && reason[over.endedBy]) ?? ""}${score}${isOver ? "." : `, playing to ${match!.length}.`}${ready}`, isOver ? [
      { label: computerLevel ? "New match" : "Rematch", act: again },
      ...(lastNumber ? [{ label: "Analyze game", act: review }] : []),
      { label: "Home page", act: () => { if (!leave()) location.assign(`${SITE}/`); } },
    ] : [{ label: "Next game", act: again }], false);
  }

  /** What changes by itself: the clocks, and the line of text about who is there. */
  function tick(): void {
    const now = performance.now();
    for (const color of ["white", "black"] as const) {
      const part = find(color).querySelector<HTMLElement>(".clock")!;
      part.hidden = !clock;
      if (!clock) continue;
      const free = clock.freeOf(color, now);
      part.textContent = `${free > 0 ? `+${Math.ceil(free / 1000)}  ` : ""}${formatTime(clock.bankOf(color, now))}`;
      part.classList.toggle("short", clock.isShort(color, now));
    }
    const isShort = me !== null && !result && (clock?.isShort(me, now) ?? false);
    if (isShort && !wasShort) feel.turn();
    wasShort = isShort;
    const line = find("news");
    const text = notice(now) || news || problem(isShort) || (match && !me && watchers > 0 ? `${watchers} ${watchers === 1 ? "other is" : "others are"} watching.` : "");
    const turnText = !match || result ? "" : `${table.isMyTurn ? "Your" : `${nameOf(table.game.turn)}'s`} turn.`;
    if (line.textContent !== (text || turnText)) line.textContent = text || turnText;
    // The boxes at the top show whose turn it is, so that is only said to those who can't see them.
    line.classList.toggle("unseen", !text);
  }

  function problem(isShort: boolean): string {
    if (isShort) return "Hurry, your time is almost up!";
    return canAct() && table.game.turnPhase === "move" && table.game.remainingDice.length > 0 && table.game.getLegalMoves().length === 0 ? "No more moves. End your turn." : "";
  }

  /** What matters more than the last move. */
  function notice(now: number): string {
    if (hasEnded) return "";
    if (awaited) return `Waiting for ${awaited.name}...  ${formatTime(Math.max(0, awaited.until - now))}`;
    if (hasLost) return me === null ? "Reconnecting..." : isTimed() ? "Reconnecting... The clock keeps running." : "Reconnecting... Your match is saved.";
    if (!match) return "";
    const nextGame = result ? clock?.nextGameIn(now) : null;
    if (nextGame != null) return `The next game starts in ${formatTime(nextGame)}.`;
    if (!me) return "";
    if (result) return isReady ? `Waiting for ${opponent()}...` : "";
    if (table.resignOffer?.by === me) return `You offered to resign. Waiting for ${opponent()}...`;
    const start = clock?.startsWithin(now);
    if (start != null) return table.isMyTurn ? `Your first turn: play within ${formatTime(start)}.` : `Waiting for ${opponent()}'s first turn...  ${formatTime(start)}`;
    if (isOpponentHere || isMatchOver() || now - awaySince < AWAY_MS) return "";
    return !clock ? `${opponent()} isn't here right now. The match is saved, so you can come back later.`
      : hasBothArrived ? `${opponent()} isn't here right now. The clock keeps running.`
      : `${opponent()} isn't here yet. The clock starts when they are.`;
  }

  // ------------------------------------------------------------------
  // Buttons
  // ------------------------------------------------------------------

  main.addEventListener("click", goOn);
  undo.addEventListener("click", () => { if (!undo.disabled) { automatic.stop(); table.undo(); feel.click(); news = ""; show(); } });
  double.addEventListener("click", offerDouble);
  hint.addEventListener("click", () => void giveHint());
  const openMenu = () => {
    find<HTMLButtonElement>("resign").disabled = !canAct();
    menu.showModal();
  };
  find("menu").addEventListener("click", openMenu);
  find("resign").addEventListener("click", () => { menu.close(); askToResign(); });
  find("give-up").addEventListener("click", () => { menu.close(); askToGiveUp(); });
  const rules = find<HTMLAnchorElement>("house-rules");
  rules.href = `${SITE}/house-rules`;
  rules.hidden = !HOUSE_RULES.isApproved;
  const watching = find("share-watching");
  watching.addEventListener("click", async () => {
    // The link that invited the friend lets everyone else watch, now that both seats are taken.
    watching.textContent = (await share("Watch this backgammon match on DoubleCube!", linkTo(code), true)) || "Share a link to watch";
    setTimeout(() => { watching.textContent = "Share a link to watch"; }, 2500);
  });
  settings.onFlip = () => {};
  settings.onAutomatic = () => { if (match) show(); };
  setInterval(tick, 250);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) connection.check(); });
  addEventListener("online", () => connection.check());
  addEventListener("beforeunload", (event) => { if (isTimed()) event.preventDefault(); });
  // Browsers can bring a page back from their memory, without its connection.
  addEventListener("pageshow", (event) => { if (event.persisted) location.reload(); });
  addEventListener("keydown", (event) => {
    if (event.repeat || document.querySelector("dialog[open]")) return;
    const isOnButton = event.target instanceof HTMLButtonElement;
    if ((event.key === " " || event.key === "Enter") && !isOnButton) { event.preventDefault(); if (!main.disabled) goOn(); }
    else if (event.key === "z") undo.click();
    else if (event.key === "h") hint.click();
    else if (event.key === "Escape") openMenu();
  });
}
