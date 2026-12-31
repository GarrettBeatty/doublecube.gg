using UnityEngine;
using DoubleCube.Engine;

namespace DoubleCube.Services
{
    /// <summary>Keeps the results of the player's reviewed games on this device, longer than the games themselves.</summary>
    public static class SkillStore
    {
        private const string HistoryKey = "obg_skill";

        public static SkillHistory Load()
        {
            return SkillHistory.FromText(PlayerPrefs.GetString(HistoryKey, ""));
        }

        /// <summary>Adds a reviewed game, and returns the history with it.</summary>
        public static SkillHistory Add(long finishedAt, SkillResult result)
        {
            SkillHistory history = Load();
            if (history.Add(finishedAt, result))
            {
                PlayerPrefs.SetString(HistoryKey, history.ToText());
                PlayerPrefs.Save();
            }
            return history;
        }
    }
}
