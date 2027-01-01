using System;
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

        /// <summary>The player signed in or out on the website, and this device plays as someone else, or as nobody, from now on.</summary>
        public static event Action OnChangedByWebsite;

        public static bool Exists(string server) => Load(server) != null;

        /// <summary>Null until the player has played online.</summary>
        public static PlayerCredentials Load(string server)
        {
            TakeFromWebsite(server);
            return LoadOwn(server);
        }

        private static PlayerCredentials LoadOwn(string server)
        {
            return Parse(PlayerPrefs.GetString(PrefKey + server, ""));
        }

        /// <summary>Returns null for nobody.</summary>
        private static PlayerCredentials Parse(string json)
        {
            return json.Length == 0 ? null : JsonUtility.FromJson<PlayerCredentials>(json);
        }

        public static void Save(string server, PlayerCredentials player)
        {
            PlayerPrefs.SetString(PrefKey + server, JsonUtility.ToJson(player));
            PlayerPrefs.Save();
            WriteForWebsite(server);
        }

        /// <summary>
        /// Lets the website around the game ask for this player's matches. It stays in the same browser, where only
        /// pages of this site can read it, as with the game's own saves.
        /// </summary>
        public static void TellWebsite(string server)
        {
            TakeFromWebsite(server);
            WriteForWebsite(server);
        }

        private static void WriteForWebsite(string server)
        {
            if (IsOnWebsite(server)) WebPage.TellHomePage(WebsiteKey, PlayerPrefs.GetString(PrefKey + server, ""));
        }

        private static bool IsOnWebsite(string server) => WebPage.HasHomePage && server == WebPage.Origin;

        /// <summary>
        /// Players can sign in and out on the website too, also while a game is open in another tab. Both sides write
        /// every change to the same place, so what is there is never older than the game's own copy.
        /// </summary>
        private static void TakeFromWebsite(string server)
        {
            string json = IsOnWebsite(server) ? WebPage.ReadFromWebsite(WebsiteKey) : null;
            if (json == null) return; // Nothing was ever written, or there is no storage.
            PlayerCredentials theirs;
            try
            {
                theirs = Parse(json);
            }
            catch (ArgumentException)
            {
                return;
            }
            PlayerCredentials own = LoadOwn(server);
            if (theirs?.playerId == own?.playerId && theirs?.secret == own?.secret) return;

            if (theirs == null) PlayerPrefs.DeleteKey(PrefKey + server);
            else PlayerPrefs.SetString(PrefKey + server, JsonUtility.ToJson(theirs));
            PlayerPrefs.Save();
            OnChangedByWebsite?.Invoke();
        }

        public static void Forget(string server)
        {
            PlayerPrefs.DeleteKey(PrefKey + server);
            PlayerPrefs.Save();
            WriteForWebsite(server);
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
