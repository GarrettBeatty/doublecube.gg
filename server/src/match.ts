import { MatchLength, PlayerColor, SerializedMatchState } from "./protocol.js";

export interface SavedMatch extends SerializedMatchState {
  crawfordPlayed: boolean;
}

/**
 * Score of a match played to a fixed number of points, including the Crawford rule:
 * the first game after a player comes within one point of winning is played without the cube.
 * Mirrors DoubleCube.Core.MatchState in the Unity client.
 */
export class Match {
  public whiteScore = 0;
  public blackScore = 0;
  public gameNumber = 1;
  public isCrawfordGame = false;

  private crawfordPlayed = false;

  constructor(public readonly length: MatchLength) {}

  public get isOver(): boolean {
    return this.whiteScore >= this.length || this.blackScore >= this.length;
  }

  /** The cube has no meaning in a 1-point match and is out of play in the Crawford game. */
  public get isCubeInPlay(): boolean {
    return this.length > 1 && !this.isCrawfordGame;
  }

  /** How many points a player still needs to win the match. */
  public pointsToWin(player: PlayerColor): number {
    return this.length - (player === "white" ? this.whiteScore : this.blackScore);
  }

  /** Adds a finished game's points. Scores are capped at the match length. */
  public recordResult(result: { winner: PlayerColor; pointsAwarded: number }): void {
    if (this.isOver) throw new Error("The match is already over.");

    if (result.winner === "white") {
      this.whiteScore = Math.min(this.length, this.whiteScore + result.pointsAwarded);
    } else {
      this.blackScore = Math.min(this.length, this.blackScore + result.pointsAwarded);
    }
  }

  public startNextGame(): void {
    if (this.isOver) throw new Error("The match is already over.");

    this.gameNumber++;
    if (this.isCrawfordGame) this.crawfordPlayed = true;
    const someoneOneAway =
      this.length - this.whiteScore === 1 || this.length - this.blackScore === 1;
    this.isCrawfordGame = this.length > 1 && someoneOneAway && !this.crawfordPlayed;
  }

  public save(): SavedMatch {
    return { ...this.serialize(), crawfordPlayed: this.crawfordPlayed };
  }

  public static restore(saved: SavedMatch): Match {
    const match = new Match(saved.length);
    match.whiteScore = saved.whiteScore;
    match.blackScore = saved.blackScore;
    match.gameNumber = saved.gameNumber;
    match.isCrawfordGame = saved.isCrawfordGame;
    match.crawfordPlayed = saved.crawfordPlayed;
    return match;
  }

  public serialize(): SerializedMatchState {
    return {
      length: this.length,
      whiteScore: this.whiteScore,
      blackScore: this.blackScore,
      gameNumber: this.gameNumber,
      isCrawfordGame: this.isCrawfordGame,
    };
  }
}
