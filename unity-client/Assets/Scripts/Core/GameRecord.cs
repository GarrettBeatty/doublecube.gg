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

        /// <summary>For checking the dice of an online game. It is never null, but usually empty.</summary>
        public DiceProof dice = new DiceProof();

        public List<GameEvent> events = new List<GameEvent>();

        /// <summary>False when the moves are missing, or this comes from a newer version of the app.</summary>
        public bool IsPlayable => version == CurrentVersion && events != null && events.Count > 0 && MatchState.IsSupportedLength(matchLength);

        [Serializable]
        private class Listing
        {
            public List<GameRecord> games = new List<GameRecord>();
        }

        /// <summary>The games without their moves, for the website's list (site/landing/games.html).</summary>
        public static string ListToJson(IEnumerable<GameRecord> records)
        {
            var listing = new Listing();
            foreach (GameRecord record in records)
            {
                var listed = (GameRecord)record.MemberwiseClone();
                listed.events = new List<GameEvent>();
                listing.games.Add(listed);
            }
            return JsonUtility.ToJson(listing);
        }

        public string NameOf(PlayerColor color)
        {
            return color == PlayerColor.White ? whiteName : blackName;
        }

        /// <summary>A name with what else is known about the player, such as "Computer, level 3".</summary>
        public string FullNameOf(PlayerColor color)
        {
            string name = NameOf(color);
            return name == ComputerLevel.Computer && !string.IsNullOrEmpty(opponentDetail) ? $"{name}, {opponentDetail}" : name;
        }

        /// <summary>Shows the level in games from when each one had a name. Only for games against the computer.</summary>
        public void ReplaceOldOpponentName()
        {
            int? level = whiteName == "You" ? ComputerLevel.FindOldName(blackName) : null;
            if (!level.HasValue) return;
            blackName = ComputerLevel.Computer;
            opponentDetail = ComputerLevel.Describe(level.Value);
        }

        /// <summary>How the match was lost without being played out, as a sentence, or null when it wasn't.</summary>
        /// <param name="viewer">The color of the person reading this, or null when it is nobody's.</param>
        public string DescribeMatchLoss(PlayerColor? viewer = null)
        {
            string how = endedBy == "left" ? "left the match" : endedBy == "time" ? "ran out of time" : null;
            if (how == null) return null;
            PlayerColor loser = winner.Opponent();
            string winnerText = winner == viewer ? "you win" : $"{NameOf(winner)} wins";
            return $"{(loser == viewer ? "You" : NameOf(loser))} {how}, so {winnerText} the match.";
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
                return record != null && record.IsPlayable ? record : null;
            }
            catch (ArgumentException)
            {
                return null;
            }
        }
    }
}
