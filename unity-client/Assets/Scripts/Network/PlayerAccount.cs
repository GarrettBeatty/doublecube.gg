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
        private const string WebsiteKey = "player";
        private const string TicketPrefKey = "DoubleCube.SignIn:";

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
            TellWebsite(server);
        }

        /// <summary>
        /// Lets the website around the game ask for this player's matches. It stays in the same browser, where only
        /// pages of this site can read it, as with the game's own saves.
        /// </summary>
        public static void TellWebsite(string server)
        {
            if (WebPage.HasHomePage && server == WebPage.Origin) WebPage.TellHomePage(WebsiteKey, PlayerPrefs.GetString(PrefKey + server, ""));
        }

        public static void Forget(string server)
        {
            PlayerPrefs.DeleteKey(PrefKey + server);
            PlayerPrefs.Save();
            TellWebsite(server);
        }

        /// <summary>Keeps the ticket of a sign-in while the browser is at the provider, because the game starts anew afterwards.</summary>
        public static void KeepTicket(string server, string ticket)
        {
            PlayerPrefs.SetString(TicketPrefKey + server, ticket);
            PlayerPrefs.Save();
        }

        /// <summary>Takes the ticket away, because it works once. Null when this device hasn't asked for a sign-in.</summary>
        public static string TakeTicket(string server)
        {
            string ticket = PlayerPrefs.GetString(TicketPrefKey + server, "");
            PlayerPrefs.DeleteKey(TicketPrefKey + server);
            PlayerPrefs.Save();
            return ticket.Length == 0 ? null : ticket;
        }
    }
}
