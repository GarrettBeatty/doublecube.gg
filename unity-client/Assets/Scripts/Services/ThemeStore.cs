using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Services
{
    /// <summary>Keeps the chosen theme and the player's own ones on this device.</summary>
    public static class ThemeStore
    {
        private const string ThemesKey = "obg_themes";

        public static ThemeCollection Load()
        {
            return ThemeCollection.FromJson(PlayerPrefs.GetString(ThemesKey, ""));
        }

        public static void Save(ThemeCollection themes)
        {
            PlayerPrefs.SetString(ThemesKey, themes.ToJson());
            PlayerPrefs.Save();
        }
    }
}
