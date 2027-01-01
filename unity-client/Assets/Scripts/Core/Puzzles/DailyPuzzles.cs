using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>
    /// Every puzzle that comes with the game, and which one belongs to a day.
    /// A day is a date on the player's own calendar, so the puzzle changes at midnight where they are, and two people
    /// who talk about "today's puzzle" on the same date mean the same one.
    /// </summary>
    public sealed class DailyPuzzles
    {
        /// <summary>The date of puzzle number 1. Changing it would give everyone another puzzle than their friends with an older version.</summary>
        public static readonly DateTime FirstDate = new DateTime(2026, 12, 31);

        private readonly List<string> _lines = new List<string>();

        public int Count => _lines.Count;

        /// <param name="text">One puzzle to a line. Empty lines and ones that start with # are skipped.</param>
        public DailyPuzzles(string text)
        {
            foreach (string line in text.Split('\n'))
            {
                string puzzle = line.Trim();
                if (puzzle.Length > 0 && puzzle[0] != '#') _lines.Add(puzzle);
            }
            if (_lines.Count == 0) throw new FormatException("There are no puzzles.");
        }

        /// <summary>The number of a date's puzzle. A clock set before the first one gets the first one.</summary>
        public static int NumberOn(DateTime localTime)
        {
            return Math.Max(1, (localTime.Date - FirstDate).Days + 1);
        }

        /// <summary>After the last puzzle they start over.</summary>
        public Puzzle Get(int number)
        {
            return Puzzle.FromText(_lines[(number - 1) % _lines.Count]);
        }
    }
}
