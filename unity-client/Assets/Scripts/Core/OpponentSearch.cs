using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>What a player who looks for an opponent is happy to play, and what to tell them while they wait.</summary>
    public static class OpponentSearch
    {
        /// <summary>How long it takes before the game admits that nobody else is looking.</summary>
        public const float QuietAfter = 20f;

        /// <summary>How long the game announces an opponent before the match opens.</summary>
        public const float CountdownSeconds = 5f;

        private static readonly int[] DefaultLengths = { 3, 5 };

        /// <summary>Reads what <see cref="SaveLengths"/> wrote. Anything strange leads to the usual lengths.</summary>
        public static List<int> ParseLengths(string text)
        {
            var lengths = new List<int>();
            foreach (string part in (text ?? "").Split(','))
            {
                if (int.TryParse(part, out int length) && MatchState.IsSupportedLength(length) && !lengths.Contains(length)) lengths.Add(length);
            }
            if (lengths.Count == 0) lengths.AddRange(DefaultLengths);
            lengths.Sort();
            return lengths;
        }

        public static string SaveLengths(IEnumerable<int> lengths) => string.Join(",", lengths);

        /// <summary>Adds a length or takes it away. The last one stays, because there has to be something to play.</summary>
        public static void Toggle(List<int> lengths, int length)
        {
            if (!lengths.Contains(length))
            {
                lengths.Add(length);
                lengths.Sort();
            }
            else if (lengths.Count > 1)
            {
                lengths.Remove(length);
            }
        }

        public static string Describe(float waited) => $"Looking for an opponent  ·  {MatchClock.Format((int)Math.Floor(waited))}";
    }
}
