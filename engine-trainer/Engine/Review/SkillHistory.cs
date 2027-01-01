using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace DoubleCube.Engine
{
    /// <summary>How well somebody decided, in one game or in several together. Luck plays no part in it.</summary>
    public readonly struct SkillResult
    {
        // Sets how fast the score falls. A strong player gives up about 0.01 a decision, a beginner 0.06 or more.
        private const double Steepness = 15.0;

        public readonly int Decisions;

        /// <summary>What the decisions cost altogether, where 1 is the value of a plain win compared with an even game.</summary>
        public readonly float Loss;

        public SkillResult(int decisions, float loss)
        {
            Decisions = decisions;
            Loss = loss;
        }

        /// <summary>From 0 to 100, where 100 is the engine's own play.</summary>
        public int Score => Decisions == 0 ? 100 : (int)Math.Round(100.0 * Math.Exp(-Steepness * Loss / Decisions));
    }

    /// <summary>The player's results from reviewed games, oldest game first, to show whether they are improving.</summary>
    public sealed class SkillHistory
    {
        public const int MaxGames = 100;

        /// <summary>A game with fewer decisions than this says too little to count.</summary>
        public const int FewestDecisions = 5;

        // How many games to compare with as many before them. One game alone is mostly chance.
        private const int Window = 5;
        private const int FewestToCompare = 4;

        // Losses are stored as whole numbers of this size.
        private const float StoredUnit = 0.0001f;

        private readonly SortedList<long, SkillResult> _games = new SortedList<long, SkillResult>();

        public int Count => _games.Count;

        /// <summary>The scores of the most recent games, oldest first.</summary>
        public List<int> LatestScores(int count)
        {
            return _games.Values.Skip(Math.Max(0, Count - count)).Select(g => g.Score).ToList();
        }

        /// <param name="finishedAt">When the game ended, which also identifies it: reviewing it again replaces its result.</param>
        /// <returns>False when the game is too short, or older than all the ones there's room for.</returns>
        public bool Add(long finishedAt, SkillResult result)
        {
            if (result.Decisions < FewestDecisions) return false;
            _games[finishedAt] = result;
            while (Count > MaxGames) _games.RemoveAt(0);
            return _games.ContainsKey(finishedAt);
        }

        /// <summary>Returns null for a game that hasn't been reviewed.</summary>
        public int? ScoreOf(long finishedAt)
        {
            return _games.TryGetValue(finishedAt, out SkillResult result) ? result.Score : (int?)null;
        }

        /// <summary>The score over the latest games together, and over the ones before them if there are enough to compare.</summary>
        public (int games, int recent, int? earlier) Trend()
        {
            int games = Count < FewestToCompare ? Count : Math.Min(Window, Count / 2);
            int? earlier = Count < FewestToCompare ? (int?)null : Together(Count - 2 * games, games).Score;
            return (games, Together(Count - games, games).Score, earlier);
        }

        private SkillResult Together(int start, int count)
        {
            List<SkillResult> games = _games.Values.Skip(start).Take(count).ToList();
            return new SkillResult(games.Sum(g => g.Decisions), games.Sum(g => g.Loss));
        }

        /// <summary>One game after another, as time:decisions:loss.</summary>
        public string ToText()
        {
            return string.Join(";", _games.Select(g => string.Format(CultureInfo.InvariantCulture, "{0}:{1}:{2}",
                g.Key, g.Value.Decisions, (long)Math.Round(g.Value.Loss / StoredUnit))));
        }

        /// <summary>Skips anything it can't read.</summary>
        public static SkillHistory FromText(string text)
        {
            var history = new SkillHistory();
            foreach (string game in (text ?? "").Split(';'))
            {
                string[] parts = game.Split(':');
                if (parts.Length == 3
                    && long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out long finishedAt)
                    && int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out int decisions)
                    && int.TryParse(parts[2], NumberStyles.None, CultureInfo.InvariantCulture, out int loss))
                {
                    history.Add(finishedAt, new SkillResult(decisions, loss * StoredUnit));
                }
            }
            return history;
        }
    }
}
