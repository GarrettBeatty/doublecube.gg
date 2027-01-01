using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>A finished game: who played, how it ended, and every event needed to replay it. Stored as JSON.</summary>
    [Serializable]
    public class GameRecord
    {
        public const int CurrentVersion = 1;

        public int version = CurrentVersion;

        /// <summary>When the game ended, in seconds since 1970 (UTC).</summary>
        public long finishedAt;

        public string whiteName;
        public string blackName;

        /// <summary>The computer's difficulty, in games from before its opponents had names.</summary>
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

        public string NameOf(PlayerColor color)
        {
            return color == PlayerColor.White ? whiteName : blackName;
        }

        /// <summary>How the match was lost without being played out, as a sentence, or null when it wasn't.</summary>
        public string DescribeMatchLoss()
        {
            string how = endedBy == "left" ? "left the match" : endedBy == "time" ? "ran out of time" : null;
            if (how == null) return null;
            string winnerName = NameOf(winner);
            return $"{NameOf(winner.Opponent())} {how}, so {(winnerName == "You" ? "you win" : $"{winnerName} wins")} the match.";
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

        public string ToJson()
        {
            return JsonUtility.ToJson(this);
        }

        /// <summary>Returns null when the text is missing, damaged, or from a newer version of the app.</summary>
        public static GameRecord FromJson(string json)
        {
            if (string.IsNullOrEmpty(json)) return null;
            try
            {
                GameRecord record = JsonUtility.FromJson<GameRecord>(json);
                bool usable = record != null && record.version == CurrentVersion
                              && record.events != null && record.events.Count > 0
                              && MatchState.IsSupportedLength(record.matchLength);
                return usable ? record : null;
            }
            catch (ArgumentException)
            {
                return null;
            }
        }
    }
}
