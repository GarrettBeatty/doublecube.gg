using UnityEngine;

namespace DoubleCube.Network
{
    /// <summary>
    /// Remembers who the player is on this device. The server hands out an identity when they first play online, so
    /// there is nothing to sign up for. Every server has its own players.
    /// </summary>
    public static class PlayerAccount
    {
        private const string PrefKey = "DoubleCube.Player:";

        public static bool Exists(string server) => PlayerPrefs.HasKey(PrefKey + server);

        /// <summary>Null until the player has played online.</summary>
        public static PlayerCredentials Load(string server)
        {
            string json = PlayerPrefs.GetString(PrefKey + server, "");
            return json.Length == 0 ? null : JsonUtility.FromJson<PlayerCredentials>(json);
        }

        public static void Save(string server, PlayerCredentials player)
        {
            PlayerPrefs.SetString(PrefKey + server, JsonUtility.ToJson(player));
            PlayerPrefs.Save();
        }

        public static void Forget(string server)
        {
            PlayerPrefs.DeleteKey(PrefKey + server);
            PlayerPrefs.Save();
        }
    }
}
