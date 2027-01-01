import { describe, expect, it } from "vitest";
import { PositionEditor } from "../src/analysis/editor";
import { AnalysisTree } from "../src/analysis/tree";
import { gameFromPosition, initialDecoded } from "../src/engine/xgid";

describe("AnalysisTree", () => {
  it("supports linear history, back/forward, and inline branching without losing earlier lines", () => {
    const start = initialDecoded(5);
    const tree = AnalysisTree.fromPosition(start);
    expect(tree.activeLine()).toHaveLength(1);
    expect(tree.current.label).toBe("Start");

    const g1 = gameFromPosition({ ...start, dice: [6, 5] }, start.match);
    const n1 = tree.append("Rolled 6-5", "white", [6, 5], g1.save(), start.match, null);
    const n2 = tree.append("24/13", "white", [6, 5], g1.save(), start.match, null);
    expect(tree.activeLine().map((n) => n.label)).toEqual(["Start", "Rolled 6-5", "24/13"]);

    // Step back to Rolled 6-5 and branch with an alternate move
    tree.stepBack();
    expect(tree.current).toBe(n1);
    const alt = tree.append("24/18 13/8", "white", [6, 5], g1.save(), start.match, null);
    expect(n1.children).toHaveLength(2);
    expect(tree.activeLine().map((n) => n.label)).toEqual(["Start", "Rolled 6-5", "24/18 13/8"]);

    // Jump back to the original main-line move and verify activeLine updates
    tree.jumpTo(n2);
    expect(tree.activeLine().map((n) => n.label)).toEqual(["Start", "Rolled 6-5", "24/13"]);
    tree.stepBack();
    expect(tree.stepForward()).toBe(n2);
    expect(alt.parent).toBe(n1);
  });
});

describe("PositionEditor", () => {
  it("enforces 15 checkers per side and allows placing, removing, clearing, and resetting", () => {
    const start = initialDecoded(5);
    const editor = new PositionEditor(gameFromPosition(start, start.match), start.match);
    expect(editor.whiteOnBoard).toBe(15);
    expect(editor.blackOnBoard).toBe(15);
    expect(editor.isValid).toBe(true);

    // Clear board -> invalid until both sides have at least 1 checker
    editor.clear();
    expect(editor.whiteOnBoard).toBe(0);
    expect(editor.isValid).toBe(false);

    editor.tool = "white";
    editor.clickPlace(0);
    editor.tool = "black";
    editor.clickPlace(23);
    expect(editor.whiteOnBoard).toBe(1);
    expect(editor.blackOnBoard).toBe(1);
    expect(editor.isValid).toBe(true);

    // Force-remove removes a checker from that point
    editor.clickPlace(0, true);
    expect(editor.whiteOnBoard).toBe(0);
    expect(editor.isValid).toBe(false);

    editor.resetStart();
    expect(editor.whiteOnBoard).toBe(15);
    expect(editor.blackOnBoard).toBe(15);
  });
});
