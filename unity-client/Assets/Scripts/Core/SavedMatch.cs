using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>
    /// JSON snapshot of an unfinished local match, so it survives leaving to the menu or closing the app.
    /// The game in progress is stored as its event log. The mode and opponent are the caller's own numbers.
    /// </summary>
    [Serializable]
    public class SavedMatch
    {
        public int mode;

        // Still called this in the file, from when there were three difficulty levels.
        [SerializeField] private int difficulty;
        public int opponent => difficulty;

        public int matchLength;
        public int whiteScore;
        public int blackScore;
        public int gameNumber;
        public bool isCrawfordGame;
        public bool crawfordPlayed;

        public bool cubeEnabled;
        public List<GameEvent> events;

        public static string ToJson(int mode, int opponent, MatchState match, LocalGame game)
        {
            return JsonUtility.ToJson(new SavedMatch
            {
                mode = mode,
                difficulty = opponent,
                matchLength = match.Length,
                whiteScore = match.WhiteScore,
                blackScore = match.BlackScore,
                gameNumber = match.GameNumber,
                isCrawfordGame = match.IsCrawfordGame,
                crawfordPlayed = match.CrawfordPlayed,
                cubeEnabled = game.State.CubeEnabled,
                events = new List<GameEvent>(game.Events)
            });
        }

        /// <summary>Returns null when the text is missing, damaged, or not a legal game.</summary>
        public static SavedMatch FromJson(string json)
        {
            if (string.IsNullOrEmpty(json)) return null;
            try
            {
                SavedMatch saved = JsonUtility.FromJson<SavedMatch>(json);
                bool usable = saved != null && MatchState.IsSupportedLength(saved.matchLength)
                              && saved.events != null && saved.events.Count > 0
                              && saved.ToGame() != null;
                return usable ? saved : null;
            }
            catch (ArgumentException)
            {
                return null;
            }
        }

        public MatchState ToMatchState()
        {
            return MatchState.FromSnapshot(matchLength, whiteScore, blackScore, gameNumber, isCrawfordGame, crawfordPlayed);
        }

        public LocalGame ToGame()
        {
            return LocalGame.FromEvents(cubeEnabled, events);
        }
    }
}
