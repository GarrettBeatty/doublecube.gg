using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>A finished online game, as the server describes it to one of its players ("PlayedGame" there).</summary>
    [Serializable]
    public class OnlineGame
    {
        public string id;
        /// <summary>The color this player had: white or black.</summary>
        public string color;
        /// <summary>Without its events when it comes from a list.</summary>
        public GameRecord record;

        public PlayerColor Color => color == "black" ? PlayerColor.Black : PlayerColor.White;
    }

    /// <summary>One page of the player's finished games, newest first ("GameList" on the server).</summary>
    [Serializable]
    public class OnlineGameList
    {
        public OnlineGame[] games;
        public bool hasMore;
    }

    /// <summary>
    /// The player's finished online games, without their moves. It starts with what this device remembers, and the
    /// server's list is added page by page.
    /// </summary>
    public sealed class OnlineHistory
    {
        /// <summary>How many of the newest games are remembered.</summary>
        public const int MaxKept = 100;

        [Serializable]
        private class Saved
        {
            public string playerId;
            public List<OnlineGame> games = new List<OnlineGame>();
        }

        private readonly string _playerId;
        private readonly List<OnlineGame> _games = new List<OnlineGame>();

        /// <summary>Newest first.</summary>
        public IReadOnlyList<OnlineGame> Games => _games;

        /// <summary>The ID of the last game the server has listed, to ask for the ones before it. Null at first.</summary>
        public string ListedUntil { get; private set; }

        /// <summary>Whether the server may have games that it hasn't listed yet.</summary>
        public bool HasMore { get; private set; } = true;

        public OnlineHistory(string playerId)
        {
            _playerId = playerId;
        }

        public void Add(OnlineGameList page)
        {
            OnlineGame[] games = page.games ?? Array.Empty<OnlineGame>();
            foreach (OnlineGame game in games) Add(game);
            _games.Sort(Compare);
            HasMore = page.hasMore && games.Length > 0;
            if (games.Length > 0) ListedUntil = games[games.Length - 1].id;
        }

        private void Add(OnlineGame game)
        {
            if (string.IsNullOrEmpty(game?.id) || game.record == null) return;
            // What the server says now counts, because a name can have been changed.
            _games.RemoveAll(known => known.id == game.id);
            _games.Add(game);
        }

        private static int Compare(OnlineGame a, OnlineGame b)
        {
            int byTime = b.record.finishedAt.CompareTo(a.record.finishedAt);
            return byTime != 0 ? byTime : string.CompareOrdinal(b.id, a.id);
        }

        public string ToJson()
        {
            return JsonUtility.ToJson(new Saved { playerId = _playerId, games = _games.GetRange(0, Math.Min(MaxKept, _games.Count)) });
        }

        /// <summary>Starts out empty when the text is missing, damaged, or about another player.</summary>
        public static OnlineHistory FromJson(string json, string playerId)
        {
            var history = new OnlineHistory(playerId);
            try
            {
                Saved saved = string.IsNullOrEmpty(json) ? null : JsonUtility.FromJson<Saved>(json);
                if (saved?.games == null || saved.playerId != playerId) return history;
                foreach (OnlineGame game in saved.games) history.Add(game);
                history._games.Sort(Compare);
            }
            catch (ArgumentException)
            {
                // Not JSON
            }
            return history;
        }
    }

    /// <summary>A line in the list of finished games, which has games from this device and from the server.</summary>
    public sealed class HistoryGame
    {
        public readonly GameRecord Record;
        /// <summary>Null for a game that was played on this device.</summary>
        public readonly OnlineGame Online;

        /// <summary>The game's place in the match whose link was opened, or 0 for the player's own games.</summary>
        public readonly int SharedNumber;

        private HistoryGame(GameRecord record, OnlineGame online, int sharedNumber = 0)
        {
            Record = record;
            Online = online;
            SharedNumber = sharedNumber;
        }

        public static HistoryGame Shared(GameRecord record, int number) => new HistoryGame(record, null, number);

        public string NameOf(PlayerColor color)
        {
            return Online != null && Online.Color == color ? "You" : Record.NameOf(color);
        }

        /// <summary>Puts both kinds into one list, newest first.</summary>
        /// <param name="local">Newest first, as is the other one.</param>
        public static List<HistoryGame> Merge(IReadOnlyList<GameRecord> local, IReadOnlyList<OnlineGame> online)
        {
            var merged = new List<HistoryGame>(local.Count + online.Count);
            int l = 0, o = 0;
            while (l < local.Count || o < online.Count)
            {
                bool isLocalNext = o == online.Count || (l < local.Count && local[l].finishedAt >= online[o].record.finishedAt);
                if (isLocalNext) merged.Add(new HistoryGame(local[l++], null));
                else merged.Add(new HistoryGame(online[o].record, online[o++]));
            }
            return merged;
        }
    }
}
