using System;

namespace DoubleCube.Core
{
    /// <summary>
    /// How the computer's difficulty is shown. Levels count from 1, and a level's index is its place in Opponent.All,
    /// which is also what saved matches store.
    /// </summary>
    public static class ComputerLevel
    {
        /// <summary>What the computer is called in messages.</summary>
        public const string Computer = "Computer";

        /// <summary>A word for each level. The website shows them too (site/landing.mjs).</summary>
        public static readonly string[] Words = { "Beginner", "Casual", "Intermediate", "Advanced", "Expert" };

        // Each level used to be a character. Older games in the history, links and the statistics still have the names.
        private static readonly string[] OldNames = { "Pip", "Marlow", "Odette", "Bastian", "The Professor" };

        public static int Count => Words.Length;

        /// <summary>Such as "level 3".</summary>
        public static string Describe(int index) => $"level {Clamp(index) + 1}";

        /// <summary>Such as "Computer, level 3".</summary>
        public static string FullName(int index) => $"{Computer}, {Describe(index)}";

        /// <summary>What the statistics call a level, so that old and new numbers can be compared.</summary>
        public static string StatisticsName(int index) => OldNames[Clamp(index)];

        /// <summary>The level that a former name stands for, or null. Addresses had them as "odette" or "professor".</summary>
        public static int? FindOldName(string name)
        {
            int index = Array.FindIndex(OldNames, old => string.Equals(old, name, StringComparison.OrdinalIgnoreCase)
                                                         || string.Equals(old, "The " + name, StringComparison.OrdinalIgnoreCase));
            return index < 0 ? (int?)null : index;
        }

        private static int Clamp(int index) => Math.Max(0, Math.Min(Count - 1, index));
    }
}
