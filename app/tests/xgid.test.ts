import { describe, expect, it } from "vitest";
import { createInitialPoints } from "../../server/src/rules";
import { resolveNotation } from "../src/engine/notation";
import { decodeCompact, decodeXgid, encodeCompact, encodeXgid, extractXgid, gameFromPosition, initialDecoded } from "../src/engine/xgid";

describe("XGID position codec", () => {
  it("encodes and decodes the starting position cleanly", () => {
    const start = initialDecoded(5);
    const xgid = encodeXgid(start, start.match);
    expect(xgid).toBe("XGID=-b----E-C---eE---c-e----B-:0:0:1:00:0:0:0:5:10");

    const decoded = decodeXgid(xgid)!;
    expect(decoded).not.toBeNull();
    expect(decoded.points).toEqual(createInitialPoints());
    expect(decoded.whiteBar).toBe(0);
    expect(decoded.blackBar).toBe(0);
    expect(decoded.whiteOff).toBe(0);
    expect(decoded.blackOff).toBe(0);
    expect(decoded.turn).toBe("white");
    expect(decoded.dice).toEqual([]);
    expect(decoded.doublingCube).toBe(1);
    expect(decoded.cubeOwner).toBe("none");
    expect(decoded.match).toMatchObject({ length: 5, whiteScore: 0, blackScore: 0, isCrawfordGame: false });
  });

  it("round-trips bar checkers, borne-off checkers, dice, cube owner, Black turn, and Crawford", () => {
    const points = new Array<number>(24).fill(0);
    points[23] = 5; // White's 1-point
    points[22] = 4; // White's 2-point
    points[0] = -6; // Black's 1-point (White's 24-point)
    points[1] = -5; // Black's 2-point (White's 23-point)
    const match = { length: 7 as const, whiteScore: 6, blackScore: 4, gameNumber: 1, isCrawfordGame: true, crawfordPlayed: false };
    const pos = { points, whiteBar: 2, blackBar: 1, whiteOff: 4, blackOff: 3, turn: "black" as const, dice: [6, 3], doublingCube: 4, cubeOwner: "black" as const };

    const xgid = encodeXgid(pos, match);
    const decoded = decodeXgid(xgid)!;
    expect(decoded.points).toEqual(points);
    expect(decoded.whiteBar).toBe(2);
    expect(decoded.blackBar).toBe(1);
    expect(decoded.whiteOff).toBe(4);
    expect(decoded.blackOff).toBe(3);
    expect(decoded.turn).toBe("black");
    expect(decoded.dice).toEqual([6, 3]);
    expect(decoded.doublingCube).toBe(4);
    expect(decoded.cubeOwner).toBe("black");
    expect(decoded.match).toMatchObject({ length: 7, whiteScore: 6, blackScore: 4, isCrawfordGame: true });

    const game = gameFromPosition(decoded, decoded.match);
    expect(game.turn).toBe("black");
    expect(game.turnPhase).toBe("move");
    expect(game.dice).toEqual([6, 3]);
    expect(game.remainingDice).toEqual([6, 3]);
  });

  it("extracts XGIDs from full share links and bare strings", () => {
    const bare = "-b----E-C---eE---c-e----B-:0:0:1:65:2:1:0:5:10";
    expect(extractXgid(`https://doublecube.gg/board?mode=analyze#xgid=${encodeURIComponent(bare)}`)).toBe(bare);
    expect(extractXgid(`XGID=${bare}`)).toBe(bare);
    expect(decodeXgid(`https://doublecube.gg/board?mode=analyze#xgid=${encodeURIComponent(bare)}`)?.dice).toEqual([6, 5]);
  });

  it("rejects malformed or impossible positions", () => {
    expect(decodeXgid("")).toBeNull();
    expect(decodeXgid("not an xgid")).toBeNull();
    // Too many white checkers (O=15 + A=1 = 16)
    expect(decodeXgid("XGID=-OA-----------------------:0:0:1:00:0:0:0:5:10")).toBeNull();
    // All checkers already borne off
    expect(decodeXgid("XGID=--------------------------:0:0:1:00:0:0:0:5:10")).toBeNull();
    // Invalid dice
    expect(decodeXgid("XGID=-b----E-C---eE---c-e----B-:0:0:1:79:0:0:0:5:10")).toBeNull();
  });

  it("resolves GNU Backgammon move notation into legal steps", () => {
    const pos = decodeXgid("XGID=-b----E-C---eE---c-e----B-:0:0:1:65:0:0:0:5:10")!;
    const game = gameFromPosition(pos, pos.match);
    expect(resolveNotation("24/13", game)).toEqual([
      { from: 0, to: 6 },
      { from: 6, to: 11 },
    ]);
    expect(resolveNotation("24/18 13/8", game)).toEqual([
      { from: 0, to: 6 },
      { from: 11, to: 16 },
    ]);

    const doubles = decodeXgid("XGID=-b----E-C---eE---c-e----B-:0:0:1:22:0:0:0:5:10")!;
    const dGame = gameFromPosition(doubles, doubles.match);
    expect(resolveNotation("13/11(2) 6/4(2)", dGame)).toEqual([
      { from: 11, to: 13 },
      { from: 11, to: 13 },
      { from: 18, to: 20 },
      { from: 18, to: 20 },
    ]);
  });

  it("packs and unpacks positions in 18-character /a/<id> tokens", () => {
    const start = initialDecoded(5);
    const id = encodeCompact(start, start.match);
    expect(id).toHaveLength(18);
    expect(decodeCompact(id)).toEqual(start);

    const points = new Array<number>(24).fill(0);
    points[23] = 5;
    points[22] = 4;
    points[0] = -6;
    points[1] = -5;
    const match = { length: 7 as const, whiteScore: 6, blackScore: 4, gameNumber: 1, isCrawfordGame: true, crawfordPlayed: false };
    const pos = { points, whiteBar: 2, blackBar: 1, whiteOff: 4, blackOff: 3, turn: "black" as const, dice: [6, 3], doublingCube: 4, cubeOwner: "black" as const };
    const packed = encodeCompact(pos, match);
    expect(packed).toHaveLength(18);
    expect(decodeCompact(packed)).toEqual({ ...pos, match });
    expect(decodeXgid(`https://doublecube.gg/a/${packed}`)).toEqual({ ...pos, match });
    expect(decodeCompact("too-short")).toBeNull();
  });
});
