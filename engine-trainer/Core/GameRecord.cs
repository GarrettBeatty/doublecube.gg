using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>A finished game: who played, how it ended, and every event needed to replay it.</summary>
    [Serializable]
    public class GameRecord
    {
        public const int CurrentVersion = 1;

        public int version = CurrentVersion;

        /// <summary>When the game ended, in seconds since 1970 (UTC).</summary>
        public long finishedAt;

        public string whiteName;
        public string blackName;

        /// <summary>The computer's difficulty, such as "level 3", or "Medium" in the oldest games.</summary>
        public string opponentDetail;

        // The match as it stood when the game began
        public int matchLength;
        public int whiteScore;
        public int blackScore;
        public int gameNumber;
        public bool isCrawfordGame;
        public bool cubeEnabled;

        public PlayerColor winner;
        public WinType winType;
        public int points;

        /// <summary>"left" or "time" when the loser lost the whole match, by leaving it or running out of time. Empty for every other game.</summary>
        public string endedBy;

        public List<GameEvent> events = new List<GameEvent>();

        /// <summary>False when the moves are missing, or this comes from a newer version of the app.</summary>
        public bool IsPlayable => version == CurrentVersion && events != null && events.Count > 0 && MatchState.IsSupportedLength(matchLength);

        public string NameOf(PlayerColor color)
        {
            return color == PlayerColor.White ? whiteName : blackName;
        }

        public MatchState ToMatchState()
        {
            // Someone one point from winning means that this is the Crawford game, or that it has been played.
            bool someoneOneAway = matchLength > 1 && Math.Max(whiteScore, blackScore) == matchLength - 1;
            return MatchState.FromSnapshot(matchLength, whiteScore, blackScore, gameNumber, isCrawfordGame,
                crawfordPlayed: someoneOneAway && !isCrawfordGame);
        }

        /// <param name="match">The match before this game's points are added.</param>
        public static GameRecord Create(LocalGame game, MatchState match, string whiteName, string blackName, long finishedAt)
        {
            WinInfo win = game.State.Winner ?? throw new InvalidOperationException("The game isn't over.");
            return new GameRecord
            {
                finishedAt = finishedAt,
                whiteName = whiteName,
                blackName = blackName,
                matchLength = match.Length,
                whiteScore = match.WhiteScore,
                blackScore = match.BlackScore,
                gameNumber = match.GameNumber,
                isCrawfordGame = match.IsCrawfordGame,
                cubeEnabled = game.State.CubeEnabled,
                winner = win.Winner,
                winType = win.Type,
                points = win.Points,
                events = new List<GameEvent>(game.Events)
            };
        }
    }
}
