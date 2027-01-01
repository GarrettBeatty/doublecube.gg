import type { SavedMatch } from "../../../server/src/match";
import { createInitialPoints, type BackgammonGame } from "../../../server/src/rules";
import type { Place } from "../board";
import type { DecodedXgid } from "../engine/xgid";

export type EditTool = "white" | "black" | "remove";

/** Pure position-editor state for setting up arbitrary backgammon boards. */
export class PositionEditor {
  public tool: EditTool = "white";
  public readonly draft: DecodedXgid;

  constructor(game: BackgammonGame, match: SavedMatch) {
    const s = game.save().state;
    this.draft = {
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
  }

  public get whiteOnBoard(): number {
    return 15 - this.draft.whiteOff;
  }

  public get blackOnBoard(): number {
    return 15 - this.draft.blackOff;
  }

  public get isValid(): boolean {
    return this.whiteOnBoard > 0 && this.blackOnBoard > 0;
  }

  public clickPlace(place: Place, forceRemove = false): boolean {
    const isRemove = forceRemove || this.tool === "remove";
    const d = this.draft;
    if (place === "off") return false;
    if (place === "bar") {
      if (isRemove) {
        if (this.tool === "black" && d.blackBar > 0) d.blackBar--;
        else if (d.whiteBar > 0) d.whiteBar--;
        else if (d.blackBar > 0) d.blackBar--;
      } else if (this.tool === "white" && d.whiteOff > 0) {
        d.whiteBar++;
      } else if (this.tool === "black" && d.blackOff > 0) {
        d.blackBar++;
      }
      this.recomputeOff();
      return true;
    }

    const cur = d.points[place];
    if (isRemove) {
      if (cur !== 0) d.points[place] = cur - Math.sign(cur);
    } else {
      const sign = this.tool === "white" ? 1 : -1;
      const available = sign === 1 ? d.whiteOff : d.blackOff;
      if (cur !== 0 && Math.sign(cur) !== sign) {
        d.points[place] = cur - Math.sign(cur);
      } else if (available > 0) {
        d.points[place] = cur + sign;
      }
    }
    this.recomputeOff();
    return true;
  }

  public resetStart(): void {
    this.draft.points = createInitialPoints();
    this.draft.whiteBar = 0;
    this.draft.blackBar = 0;
    this.recomputeOff();
  }

  public clear(): void {
    this.draft.points = new Array<number>(24).fill(0);
    this.draft.whiteBar = 0;
    this.draft.blackBar = 0;
    this.recomputeOff();
  }

  private recomputeOff(): void {
    let w = this.draft.whiteBar;
    let b = this.draft.blackBar;
    for (const v of this.draft.points) {
      if (v > 0) w += v;
      else if (v < 0) b += -v;
    }
    this.draft.whiteOff = Math.max(0, 15 - w);
    this.draft.blackOff = Math.max(0, 15 - b);
  }
}
