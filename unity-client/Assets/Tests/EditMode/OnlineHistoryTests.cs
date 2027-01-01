using System;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Tests
{
    public class OnlineHistoryTests
    {
        private static OnlineGame Game(string id, long finishedAt, string color = "white")
        {
            return new OnlineGame { id = id, color = color, record = new GameRecord { finishedAt = finishedAt, whiteName = "Ann", blackName = "Bob", matchLength = 1 } };
        }

        private static OnlineGameList Page(bool hasMore, params OnlineGame[] games)
        {
            return new OnlineGameList { games = games, hasMore = hasMore };
        }

        private static string Ids(OnlineHistory history)
        {
            return string.Join(" ", history.Games.Select(game => game.id));
        }

        [Test]
        public void ReadsAListWithoutMoves()
        {
            var page = JsonUtility.FromJson<OnlineGameList>(
                "{\"games\":[{\"id\":\"m:1\",\"color\":\"black\",\"record\":{\"version\":1,\"finishedAt\":1798753743,\"whiteName\":\"Ann\",\"blackName\":\"Bob\"," +
                "\"matchLength\":3,\"whiteScore\":0,\"blackScore\":1,\"gameNumber\":2,\"isCrawfordGame\":false,\"cubeEnabled\":true,\"winner\":1,\"winType\":2,\"points\":2}}],\"hasMore\":true}");
            OnlineGame game = page.games.Single();
            Assert.IsTrue(page.hasMore);
            Assert.AreEqual(PlayerColor.Black, game.Color);
            Assert.AreEqual(PlayerColor.Black, game.record.winner);
            Assert.AreEqual(WinType.Gammon, game.record.winType);
            Assert.IsFalse(game.record.IsPlayable);
        }

        [Test]
        public void ReadsAWholeGameAndReplaysIt()
        {
            // The same records that the server's rules made, wrapped the way the server sends one game.
            string cases = File.ReadAllText(Path.Combine(Application.dataPath, "../../shared/rules-cases.json"));
            GameRecord expected = JsonUtility.FromJson<Cases>(cases).records[0].record;
            var game = JsonUtility.FromJson<OnlineGame>($"{{\"id\":\"m:1\",\"color\":\"black\",\"record\":{expected.ToJson()}}}");
            Assert.IsTrue(game.record.IsPlayable);

            GameRecord kept = GameRecord.FromJson(game.record.ToJson());
            GameTimeline timeline = GameTimeline.Create(kept);
            Assert.AreEqual(expected.winner, timeline.StateAt(timeline.StopCount - 1).Winner.Value.Winner);
        }

        [Serializable]
        private class Cases
        {
            public RecordCase[] records;
        }

        [Serializable]
        private class RecordCase
        {
            public GameRecord record;
        }

        [Test]
        public void AddsPagesToWhatIsKnown()
        {
            var history = new OnlineHistory("me");
            Assert.IsNull(history.ListedUntil);
            history.Add(Page(true, Game("d", 4), Game("c", 3)));
            Assert.AreEqual("c", history.ListedUntil);
            Assert.IsTrue(history.HasMore);
            history.Add(Page(false, Game("b", 2), Game("a", 2)));
            Assert.AreEqual("d c b a", Ids(history));
            Assert.AreEqual("a", history.ListedUntil);
            Assert.IsFalse(history.HasMore);
        }

        [Test]
        public void RemembersGamesForTheSamePlayerOnly()
        {
            var history = new OnlineHistory("me");
            history.Add(Page(false, Game("b", 2), Game("a", 1)));
            string json = history.ToJson();

            OnlineHistory restored = OnlineHistory.FromJson(json, "me");
            Assert.AreEqual("b a", Ids(restored));
            Assert.IsNull(restored.ListedUntil, "The server has to be asked again");

            OnlineGame renamed = Game("b", 2);
            renamed.record.blackName = "Player";
            restored.Add(Page(true, Game("c", 3), renamed));
            Assert.AreEqual("c b a", Ids(restored));
            Assert.AreEqual("Player", restored.Games[1].record.blackName);

            Assert.IsEmpty(OnlineHistory.FromJson(json, "someone else").Games);
            Assert.IsEmpty(OnlineHistory.FromJson("", "me").Games);
            Assert.IsEmpty(OnlineHistory.FromJson("damaged", "me").Games);
        }

        [Test]
        public void TellsTheWebsiteAboutGamesWithoutTheirMoves()
        {
            var record = new GameRecord { finishedAt = 5, whiteName = "You", blackName = "Computer", opponentDetail = "level 3", winner = PlayerColor.Black, points = 2 };
            record.events.Add(new GameEvent());
            string json = GameRecord.ListToJson(new[] { record });
            StringAssert.Contains("\"finishedAt\":5", json);
            StringAssert.Contains("\"opponentDetail\":\"level 3\"", json);
            StringAssert.Contains("\"winner\":1", json);
            StringAssert.Contains("\"events\":[]", json);
            Assert.AreEqual(1, record.events.Count, "The game itself keeps them");
            Assert.AreEqual("{\"games\":[]}", GameRecord.ListToJson(Array.Empty<GameRecord>()));
        }

        [Test]
        public void RemembersOnlyTheNewest()
        {
            var history = new OnlineHistory("me");
            history.Add(Page(false, Enumerable.Range(0, OnlineHistory.MaxKept + 5).Select(i => Game($"g{i}", i)).ToArray()));
            OnlineHistory restored = OnlineHistory.FromJson(history.ToJson(), "me");
            Assert.AreEqual(OnlineHistory.MaxKept, restored.Games.Count);
            Assert.AreEqual($"g{OnlineHistory.MaxKept + 4}", restored.Games[0].id);
        }

        [Test]
        public void ListsBothKindsOfGamesByDate()
        {
            var local = new[] { new GameRecord { finishedAt = 5, whiteName = "You", blackName = "Computer" }, new GameRecord { finishedAt = 1 } };
            var merged = HistoryGame.Merge(local, new[] { Game("c", 9), Game("b", 3, "black") });
            CollectionAssert.AreEqual(new long[] { 9, 5, 3, 1 }, merged.Select(game => game.Record.finishedAt));
            Assert.AreEqual("You", merged[0].NameOf(PlayerColor.White));
            Assert.AreEqual("Computer", merged[1].NameOf(PlayerColor.Black));
            Assert.AreEqual("Ann", merged[2].NameOf(PlayerColor.White));
            Assert.AreEqual("You", merged[2].NameOf(PlayerColor.Black));
            Assert.AreEqual(2, HistoryGame.Merge(local, Array.Empty<OnlineGame>()).Count);
        }
    }
}
