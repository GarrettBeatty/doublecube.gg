using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Services
{
    /// <summary>The daily puzzles that come with the game, and the player's answers, which are kept on this device.</summary>
    public static class PuzzleStore
    {
        private const string AnswersKey = "obg_puzzles";

        private static DailyPuzzles _puzzles;

        public static DailyPuzzles Puzzles => _puzzles ?? (_puzzles = new DailyPuzzles(Resources.Load<TextAsset>("Puzzles/daily").text));

        public static PuzzleProgress Load()
        {
            return PuzzleProgress.FromText(PlayerPrefs.GetString(AnswersKey, ""));
        }

        public static void Save(PuzzleProgress progress)
        {
            PlayerPrefs.SetString(AnswersKey, progress.ToText());
            PlayerPrefs.Save();
        }
    }
}
