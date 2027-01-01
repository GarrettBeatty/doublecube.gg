using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Services
{
    /// <summary>Keeps the unfinished local match and the most recent finished games on this device.</summary>
    public static class LocalGameStore
    {
        // A full game is about 10 KB, and browsers allow a web page's preferences 1 MB in total.
        public const int MaxGames = 20;

        /// <summary>The unfinished match was saved or removed.</summary>
        public static event Action MatchChanged;

        /// <summary>A finished game was added.</summary>
        public static event Action GamesChanged;

        private const string MatchKey = "obg_saved_match";
        private const string GameIdsKey = "obg_game_ids";
        private const string GameKeyPrefix = "obg_game_";

        /// <summary>Returns null when there is nothing to resume.</summary>
        public static SavedMatch LoadMatch()
        {
            return SavedMatch.FromJson(PlayerPrefs.GetString(MatchKey, ""));
        }

        public static void SaveMatch(string json)
        {
            PlayerPrefs.SetString(MatchKey, json);
            MatchChanged?.Invoke();
        }

        public static void ClearMatch()
        {
            PlayerPrefs.DeleteKey(MatchKey);
            MatchChanged?.Invoke();
        }

        /// <summary>Stores a finished game, dropping the oldest ones beyond the limit.</summary>
        public static void AddGame(GameRecord record)
        {
            List<int> ids = LoadIds();
            int id = ids.Count == 0 ? 1 : ids.Max() + 1;
            PlayerPrefs.SetString(GameKeyPrefix + id, record.ToJson());
            ids.Add(id);
            while (ids.Count > MaxGames)
            {
                PlayerPrefs.DeleteKey(GameKeyPrefix + ids[0]);
                ids.RemoveAt(0);
            }
            PlayerPrefs.SetString(GameIdsKey, string.Join(",", ids));
            PlayerPrefs.Save();
            GamesChanged?.Invoke();
        }

        public static int GameCount => LoadIds().Count;

        /// <summary>The stored games, newest first.</summary>
        public static List<GameRecord> LoadGames()
        {
            var games = new List<GameRecord>();
            foreach (int id in LoadIds())
            {
                GameRecord record = GameRecord.FromJson(PlayerPrefs.GetString(GameKeyPrefix + id, ""));
                if (record == null) continue;
                record.ReplaceOldOpponentName();
                games.Insert(0, record);
            }
            return games;
        }

        private static List<int> LoadIds()
        {
            var ids = new List<int>();
            foreach (string part in PlayerPrefs.GetString(GameIdsKey, "").Split(','))
            {
                if (int.TryParse(part, out int id)) ids.Add(id);
            }
            return ids;
        }
    }
}
