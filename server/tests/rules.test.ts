import { describe, expect, it } from "vitest";
import {
  BLACK_BAR,
  BLACK_OFF,
  WHITE_BAR,
  WHITE_OFF,
} from "../src/protocol.js";
import { BackgammonGame, createInitialPoints, RuleError } from "../src/rules.js";

function makeRoller(sequence: number[]): () => number {
  let index = 0;
  return () => {
    if (index >= sequence.length) {
      throw new Error("Test die roller sequence exhausted");
    }
    return sequence[index++];
  };
}

function emptyBoard(): number[] {
  return new Array<number>(24).fill(0);
}

describe("BackgammonGame", () => {
  describe("initial setup and opening roll", () => {
    it("sets up the standard 15 White and 15 Black checkers symmetrically", () => {
      const points = createInitialPoints();
      expect(points).toHaveLength(24);
      expect(points[0]).toBe(2);
      expect(points[11]).toBe(5);
      expect(points[16]).toBe(3);
      expect(points[18]).toBe(5);

      expect(points[23]).toBe(-2);
      expect(points[12]).toBe(-5);
      expect(points[7]).toBe(-3);
      expect(points[5]).toBe(-5);

      const whiteTotal = points.filter((v) => v > 0).reduce((a, b) => a + b, 0);
      const blackTotal = points.filter((v) => v < 0).reduce((a, b) => a - b, 0);
      expect(whiteTotal).toBe(15);
      expect(blackTotal).toBe(15);
    });

    it("rerolls opening ties automatically and starts with the higher roller", () => {
      // Tie (4, 4), Tie (2, 2), then White=3, Black=6 -> Black starts
      const game = new BackgammonGame(makeRoller([4, 4, 2, 2, 3, 6]));
      const state = game.serialize();

      expect(state.turn).toBe("black");
      expect(state.dice).toEqual([3, 6]);
      expect(state.remainingDice).toEqual([3, 6]);
      expect(state.turnPhase).toBe("move");
      expect(state.doublingCube).toBe(1);
      expect(state.cubeOwner).toBe("none");
      expect(state.pendingDouble).toBe(false);
    });
  });

  describe("legal moves and blocking", () => {
    it("allows legal moves and rejects moves onto points blocked by 2+ opponent checkers", () => {
      const game = new BackgammonGame(makeRoller([5, 1])); // White starts with [5, 1]
      // Point 5 has -5 (Black's 5-stack), so White cannot move 0 -> 5
      expect(() => game.makeMove("white", 0, 5)).toThrowError(RuleError);

      // White can move 0 -> 1 (die 1) and 11 -> 16 (die 5)
      game.makeMove("white", 0, 1);
      expect(game.points[0]).toBe(1);
      expect(game.points[1]).toBe(1);
      expect(game.remainingDice).toEqual([5]);

      game.makeMove("white", 11, 16);
      expect(game.points[11]).toBe(4);
      expect(game.points[16]).toBe(4);
      expect(game.remainingDice).toEqual([]);
    });

    it("rejects actions from the inactive player", () => {
      const game = new BackgammonGame(makeRoller([6, 2])); // White's turn
      expect(() => game.makeMove("black", 23, 21)).toThrowError(RuleError);
    });
  });

  describe("bar re-entry", () => {
    it("forces White to re-enter from the bar before moving any board checker", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[10] = 14;
      points[0] = -2; // blocked for die 1
      points[2] = -1; // blot, open for die 3
      points[23] = -12;

      game.loadState({
        points,
        whiteBar: 1,
        turn: "white",
        dice: [1, 3],
        remainingDice: [1, 3],
        turnPhase: "move",
      });

      const legal = game.getLegalMoves();
      expect(legal).toEqual([{ from: WHITE_BAR, to: 2 }]);

      // Cannot move board checker while on bar
      expect(() => game.makeMove("white", 10, 11)).toThrowError(RuleError);

      // Re-entering hits Black's blot on point 2
      game.makeMove("white", WHITE_BAR, 2);
      expect(game.whiteBar).toBe(0);
      expect(game.points[2]).toBe(1);
      expect(game.blackBar).toBe(1);

      // Now White can use the remaining die (1) on the board
      game.makeMove("white", 2, 3);
      expect(game.points[2]).toBe(0);
      expect(game.points[3]).toBe(1);
      expect(game.remainingDice).toEqual([]);
    });

    it("forces Black to re-enter from BLACK_BAR (24) onto points 18..23", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[18] = 2; // blocked for die 6
      points[21] = 1; // White blot, open for die 3 (24 - 3 = 21)
      points[10] = 12;
      points[5] = -14;

      game.loadState({
        points,
        blackBar: 1,
        turn: "black",
        dice: [3, 6],
        remainingDice: [3, 6],
        turnPhase: "move",
      });

      expect(game.getLegalMoves()).toEqual([{ from: BLACK_BAR, to: 21 }]);
      game.makeMove("black", BLACK_BAR, 21);
      expect(game.blackBar).toBe(0);
      expect(game.points[21]).toBe(-1);
      expect(game.whiteBar).toBe(1);
    });

    it("automatically ends turn on roll if the player has no legal moves", () => {
      const game = new BackgammonGame(makeRoller([2, 4]), true);
      const points = emptyBoard();
      // Block all 6 of White's entry points (0..5)
      for (let i = 0; i < 6; i++) points[i] = -2;
      points[12] = -3;
      points[20] = 14;

      game.loadState({
        points,
        whiteBar: 1,
        turn: "white",
        turnPhase: "roll",
      });

      const result = game.rollDice("white");
      expect(result.dice).toEqual([2, 4]);
      expect(result.autoEnded).toBe(true);
      expect(game.turn).toBe("black");
      expect(game.turnPhase).toBe("roll");
      expect(game.remainingDice).toEqual([]);
    });
  });

  describe("hitting blots", () => {
    it("sends a single opponent blot to the bar when landed on", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[4] = 15;
      points[7] = -1;
      points[23] = -14;

      game.loadState({
        points,
        turn: "white",
        dice: [3, 2],
        remainingDice: [3, 2],
        turnPhase: "move",
      });

      game.makeMove("white", 4, 7);
      expect(game.points[7]).toBe(1);
      expect(game.blackBar).toBe(1);
    });
  });

  describe("doubles", () => {
    it("grants 4 dice on doubles and allows playing all 4 moves", () => {
      const game = new BackgammonGame(makeRoller([3, 3]), true);
      game.loadState({
        turn: "white",
        turnPhase: "roll",
      });

      const res = game.rollDice("white");
      expect(res.autoEnded).toBe(false);
      expect(game.dice).toEqual([3, 3]);
      expect(game.remainingDice).toEqual([3, 3, 3, 3]);

      // Move 4 checkers from point 11 -> 14
      for (let i = 0; i < 4; i++) {
        game.makeMove("white", 11, 14);
      }
      expect(game.points[11]).toBe(1);
      expect(game.points[14]).toBe(4);
      expect(game.remainingDice).toEqual([]);

      game.endTurn("white");
      expect(game.turn).toBe("black");
      expect(game.turnPhase).toBe("roll");
    });
  });

  describe("bearing off", () => {
    it("forbids bearing off when any checker is outside the home board", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[17] = 1; // outside White home board (18..23)
      points[22] = 14;
      points[0] = -15;

      game.loadState({
        points,
        turn: "white",
        dice: [2, 3],
        remainingDice: [2, 3],
        turnPhase: "move",
      });

      expect(() => game.makeMove("white", 22, WHITE_OFF)).toThrowError(RuleError);
    });

    it("allows exact bear-off and overshoot only from the furthest occupied home point", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[20] = 1; // distance 4 from 24 (furthest occupied)
      points[22] = 2; // distance 2 from 24
      points[0] = -15;

      game.loadState({
        points,
        whiteOff: 12,
        turn: "white",
        dice: [6, 2],
        remainingDice: [6, 2],
        turnPhase: "move",
      });

      // Cannot overshoot from 22 with die 6 because 20 is still occupied;
      // CAN bear off from 22 with exact die 2, and CAN overshoot from 20 with die 6.
      game.makeMove("white", 20, WHITE_OFF); // uses die 6 (overshoot from furthest point)
      expect(game.points[20]).toBe(0);
      expect(game.whiteOff).toBe(13);
      expect(game.remainingDice).toEqual([2]);

      game.makeMove("white", 22, WHITE_OFF); // exact die 2
      expect(game.whiteOff).toBe(14);
      expect(game.remainingDice).toEqual([]);
    });

    it("supports Black bearing off to BLACK_OFF (-1)", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[2] = -2; // distance 3 from -1
      points[23] = 15;

      game.loadState({
        points,
        blackOff: 13,
        turn: "black",
        dice: [5, 3],
        remainingDice: [5, 3],
        turnPhase: "move",
      });

      game.makeMove("black", 2, BLACK_OFF); // exact die 3 preferred
      expect(game.remainingDice).toEqual([5]);
      const result = game.makeMove("black", 2, BLACK_OFF); // overshoot die 5
      expect(result.gameOver).not.toBeNull();
      expect(result.gameOver?.winner).toBe("black");
    });
  });

  describe("must-use-both-dice and higher-die-only validation", () => {
    it("enforces playing the die that allows both dice to be used", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      // White has 1 checker at 0, 14 already borne off? No, put 14 at 23 (can't bear off because 0 is outside home)
      points[0] = 1;
      points[23] = 14;
      // Dice [2, 3]:
      // - Point 2 is open, point 5 (2+3) is open -> playing 2 then 3 uses BOTH dice!
      // - Point 3 is open, point 5 (3+2) is open... let's block point 3? No, if point 3 is open
      //   let's make 0->2 lead to blocked 2->5, while 0->3 leads to open 3->5!
      //   Actually 0+2+3 == 0+3+2 == 5. To make one order work and the other fail, use 2 checkers:
      //   Checker at 0 and checker at 10. Block 2, 13, 15... simpler:
      //   Single checker at 0: point 2 is open, point 3 is blocked -> only 0->2->5 works.
      //   Better: two checkers, one at 0 and one at 4.
      //   Dice [1, 4]:
      //   - Point 1 is open, point 5 is blocked (-2), point 8 is blocked (-2).
      //   - Wait: if checker at 0 moves 0->1 (die 1), then from 1+4=5 (blocked) and 4+4=8 (blocked) -> only 1 die used!
      //   - If checker at 4 moves 4->5 (blocked), wait: put checker at 0 and 10, dice [1, 4]:
      //     - Move 10->11 (die 1): 11+4=15 blocked, 0+4=4 blocked -> only 1 die used!
      //     - Move 0->1 (die 1) then 1->5 (die 4): BOTH dice used!
      points[0] = 1;
      points[10] = 1;
      points[23] = 13;
      points[4] = -2; // blocks 0+4
      points[14] = -2; // blocks 10+4
      points[15] = -2; // blocks 11+4
      points[20] = -9;

      game.loadState({
        points,
        turn: "white",
        dice: [1, 4],
        remainingDice: [1, 4],
        turnPhase: "move",
      });

      // Moving 10->11 would strand die 4, so it MUST be illegal; only 0->1 is legal.
      const legal = game.getLegalMoves();
      expect(legal).toEqual([{ from: 0, to: 1 }]);
      expect(() => game.makeMove("white", 10, 11)).toThrowError(RuleError);
    });

    it("enforces playing the higher die when only one of two dice can be played", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      // White has 1 checker at 0 (plus 14 at 23). Dice [2, 5].
      // Point 2 is open, point 5 is open, but point 7 (0+2+5) is blocked!
      // So only 1 die can be played: either 0->2 (die 2) OR 0->5 (die 5).
      // Rule: must play the higher die (5), so only 0->5 is legal.
      points[0] = 1;
      points[23] = 14;
      points[7] = -2;
      points[12] = -13;

      game.loadState({
        points,
        turn: "white",
        dice: [2, 5],
        remainingDice: [2, 5],
        turnPhase: "move",
      });

      const legal = game.getLegalMoves();
      expect(legal).toEqual([{ from: 0, to: 5 }]);
      expect(() => game.makeMove("white", 0, 2)).toThrowError(RuleError);

      game.makeMove("white", 0, 5);
      expect(game.getLegalMoves()).toEqual([]);
      game.endTurn("white");
      expect(game.turn).toBe("black");
    });
  });

  describe("undo_turn and end_turn", () => {
    it("restores the turn-start snapshot on undo_turn and blocks premature end_turn", () => {
      const game = new BackgammonGame(makeRoller([4, 2])); // White starts with [4, 2]
      const initialPoints = [...game.points];

      game.makeMove("white", 0, 2);
      expect(game.remainingDice).toEqual([4]);

      // Cannot end turn while die 4 is still playable
      expect(() => game.endTurn("white")).toThrowError(RuleError);

      // Undo restores points and remaining dice
      game.undoTurn("white");
      expect(game.points).toEqual(initialPoints);
      expect(game.remainingDice).toEqual([4, 2]);
    });
  });

  describe("doubling cube", () => {
    it("handles offering, accepting, ownership transfer, and declining a double", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      game.loadState({
        turn: "white",
        turnPhase: "roll",
      });

      const offer = game.offerDouble("white");
      expect(offer.newValue).toBe(2);
      expect(game.pendingDouble).toBe(true);
      expect(game.turnPhase).toBe("double_response");

      // Offering player cannot respond to their own double
      expect(() => game.respondDouble("white", true)).toThrowError(RuleError);

      // Black accepts -> cube becomes 2, owned by Black, still White's roll phase
      const acceptRes = game.respondDouble("black", true);
      expect(acceptRes.gameOver).toBeNull();
      expect(game.doublingCube).toBe(2);
      expect(game.cubeOwner).toBe("black");
      expect(game.pendingDouble).toBe(false);
      expect(game.turnPhase).toBe("roll");

      // White no longer owns the cube and cannot redouble
      expect(() => game.offerDouble("white")).toThrowError(RuleError);

      // Advance to Black's roll phase and have Black redouble to 4, then White declines
      game.loadState({
        turn: "black",
        turnPhase: "roll",
        doublingCube: 2,
        cubeOwner: "black",
      });

      const redouble = game.offerDouble("black");
      expect(redouble.newValue).toBe(4);

      const declineRes = game.respondDouble("white", false);
      expect(declineRes.gameOver).toEqual({
        winner: "black",
        winType: "normal",
        pointsAwarded: 2, // pre-double cube value
      });
      expect(game.turnPhase).toBe("game_over");
    });
  });

  describe("win detection and scoring", () => {
    it("awards a normal win (1x cube) when the loser has borne off at least 1 checker", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[23] = 1;
      points[0] = -14;

      game.loadState({
        points,
        whiteOff: 14,
        blackOff: 1,
        doublingCube: 2,
        turn: "white",
        dice: [1, 2],
        remainingDice: [1, 2],
        turnPhase: "move",
      });

      const res = game.makeMove("white", 23, WHITE_OFF);
      expect(res.gameOver).toEqual({
        winner: "white",
        winType: "normal",
        pointsAwarded: 2,
      });
    });

    it("awards a gammon (2x cube) when the loser has 0 borne off and none on bar/winner home", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[23] = 1;
      points[5] = -15;

      game.loadState({
        points,
        whiteOff: 14,
        blackOff: 0,
        doublingCube: 2,
        turn: "white",
        dice: [1, 3],
        remainingDice: [1, 3],
        turnPhase: "move",
      });

      const res = game.makeMove("white", 23, WHITE_OFF);
      expect(res.gameOver).toEqual({
        winner: "white",
        winType: "gammon",
        pointsAwarded: 4,
      });
    });

    it("awards a backgammon (3x cube) when the loser has 0 borne off and a checker on bar or in winner home", () => {
      const game = new BackgammonGame(makeRoller([1, 2]), true);
      const points = emptyBoard();
      points[23] = 1;
      points[19] = -1; // inside White's home board (18..23)
      points[5] = -14;

      game.loadState({
        points,
        whiteOff: 14,
        blackOff: 0,
        doublingCube: 2,
        turn: "white",
        dice: [1, 4],
        remainingDice: [1, 4],
        turnPhase: "move",
      });

      const res = game.makeMove("white", 23, WHITE_OFF);
      expect(res.gameOver).toEqual({
        winner: "white",
        winType: "backgammon",
        pointsAwarded: 6,
      });
    });

    it("handles resignation and awards current cube value to the opponent", () => {
      const game = new BackgammonGame(makeRoller([5, 2]));
      game.loadState({ doublingCube: 4 });
      const res = game.resign("white");
      expect(res).toEqual({
        winner: "black",
        winType: "normal",
        pointsAwarded: 4,
      });
      expect(game.turnPhase).toBe("game_over");
    });

    it("asks the opponent only when they could win more by playing on", () => {
      const offer = (winType: "normal" | "gammon" | "backgammon", pointsToWin: number, change = {}) => {
        const game = new BackgammonGame(makeRoller([5, 2]));
        game.loadState(change);
        return game.offerResign("white", winType, pointsToWin);
      };
      expect(offer("normal", 3)).toBeNull();
      expect(offer("gammon", 3)).toBeNull();
      expect(offer("backgammon", 9)).toMatchObject({ winType: "backgammon", pointsAwarded: 3 });
      expect(offer("normal", 1)).toMatchObject({ winType: "normal", pointsAwarded: 1 });
      expect(offer("gammon", 4, { doublingCube: 2 })).toMatchObject({ winType: "gammon", pointsAwarded: 4 });
      // No gammon is possible once a checker is off, whatever was offered.
      expect(offer("gammon", 7, { whiteOff: 1 })).toMatchObject({ winType: "normal", pointsAwarded: 1 });
      expect(() => offer("gammon", 7, { turnPhase: "double_response", pendingDouble: true })).toThrow(/double has to be answered/);
    });
  });
});
