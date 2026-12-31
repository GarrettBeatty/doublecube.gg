using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Services
{
    /// <summary>Keeps the player's progress through the tutorial on this device.</summary>
    public static class TutorialStore
    {
        private const string ProgressKey = "obg_tutorial";
        private const string WelcomedKey = "obg_welcomed";

        public static TutorialProgress Load()
        {
            return TutorialProgress.FromText(PlayerPrefs.GetString(ProgressKey, ""), Lessons.All);
        }

        public static void Save(TutorialProgress progress)
        {
            PlayerPrefs.SetString(ProgressKey, progress.ToText());
            PlayerPrefs.Save();
        }

        /// <summary>Whether the player has already said if they know the game.</summary>
        public static bool WasWelcomed
        {
            get => PlayerPrefs.GetInt(WelcomedKey, 0) == 1;
            set
            {
                PlayerPrefs.SetInt(WelcomedKey, value ? 1 : 0);
                PlayerPrefs.Save();
            }
        }
    }
}
