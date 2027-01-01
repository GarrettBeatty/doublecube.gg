using System;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Services
{
    /// <summary>
    /// Keeps the list of the player's online games on this device, and the moves of those that were opened, so that
    /// they open again without a connection.
    /// </summary>
    public static class OnlineGameStore
    {
        // Browsers allow a web page's preferences 1 MB in total, and the games against the computer need their share.
        private const int MaxGames = 20;
        private const int MaxCharacters = 300_000;

        private const string HistoryKey = "obg_online_history";
        private const string GameIdsKey = "obg_online_game_ids";
        private const string GameKeyPrefix = "obg_online_game_";

        public static OnlineHistory LoadHistory(string playerId)
        {
            return OnlineHistory.FromJson(PlayerPrefs.GetString(HistoryKey, ""), playerId);
        }

        public static void SaveHistory(OnlineHistory history)
        {
            PlayerPrefs.SetString(HistoryKey, history.ToJson());
            PlayerPrefs.Save();
        }

        /// <summary>Returns a listed game with its moves, or null when they aren't on this device.</summary>
        public static GameRecord LoadGame(OnlineGame listed)
        {
            GameRecord record = GameRecord.FromJson(PlayerPrefs.GetString(GameKeyPrefix + listed.id, ""));
            if (record == null) return null;
            // A name can have been changed since the moves were stored.
            record.whiteName = listed.record.whiteName;
            record.blackName = listed.record.blackName;
            return record;
        }

        /// <summary>Stores a game with its moves, dropping those stored first when there are too many.</summary>
        public static void SaveGame(OnlineGame game)
        {
            string json = game.record.ToJson();
            List<string> ids = LoadIds();
            ids.Remove(game.id);
            int characters = json.Length;
            foreach (string id in ids) characters += PlayerPrefs.GetString(GameKeyPrefix + id, "").Length;
            while (ids.Count > 0 && (ids.Count >= MaxGames || characters > MaxCharacters))
            {
                characters -= PlayerPrefs.GetString(GameKeyPrefix + ids[0], "").Length;
                PlayerPrefs.DeleteKey(GameKeyPrefix + ids[0]);
                ids.RemoveAt(0);
            }
            PlayerPrefs.SetString(GameKeyPrefix + game.id, json);
            ids.Add(game.id);
            PlayerPrefs.SetString(GameIdsKey, string.Join(",", ids));
            PlayerPrefs.Save();
        }

        /// <summary>Forgets all of it, when the player deletes their profile.</summary>
        public static void Clear()
        {
            foreach (string id in LoadIds()) PlayerPrefs.DeleteKey(GameKeyPrefix + id);
            PlayerPrefs.DeleteKey(GameIdsKey);
            PlayerPrefs.DeleteKey(HistoryKey);
            PlayerPrefs.Save();
        }

        private static List<string> LoadIds()
        {
            return new List<string>(PlayerPrefs.GetString(GameIdsKey, "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries));
        }
    }
}
