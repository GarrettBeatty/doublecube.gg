using System;
using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Tests
{
    public class OnlineMatchTests
    {
        private static OnlineMatch Match(string code, string status = "playing", bool yourTurn = false, long updatedAt = 0)
        {
            return new OnlineMatch { roomCode = code, status = status, opponentName = "Robin", matchLength = 5, isYourTurn = yourTurn, updatedAt = updatedAt };
        }

        [Test]
        public void ReadsWhatTheServerSends()
        {
            var match = JsonUtility.FromJson<OnlineMatch>(
                "{\"roomCode\":\"ABC234\",\"seatToken\":\"t\",\"matchLength\":5,\"status\":\"playing\",\"opponentName\":\"Robin\"," +
                "\"opponentIsHere\":false,\"opponentLeft\":false,\"isYourTurn\":true,\"yourScore\":2,\"opponentScore\":1,\"updatedAt\":1798753743}");
            Assert.AreEqual("vs Robin", match.Title);
            Assert.AreEqual("YOUR TURN", match.Badge);
            Assert.AreEqual("5 points  ·  2-1  ·  5 min ago", match.Describe(1798753743 + 330));
        }

        [Test]
        public void TellsWhyAMatchEnded()
        {
            OnlineMatch match = Match("ABC234", "closed");
            Assert.AreEqual("Ended because nobody played for three days", match.Describe(0));
            match.opponentLeft = true;
            Assert.AreEqual("Robin left the match", match.Describe(0));
            match.youWon = true;
            match.endedBy = "left";
            Assert.AreEqual("Robin left, so you won the match", match.Describe(0));

            match = Match("ABC234", "finished");
            match.endedBy = "time";
            Assert.AreEqual("5 points  ·  You ran out of time", match.Describe(0));
            match.youWon = true;
            Assert.AreEqual("5 points  ·  Robin ran out of time", match.Describe(0));
        }

        [Test]
        public void ListsMatchesThatWaitForYouFirst()
        {
            var matches = new[] { Match("OLD", updatedAt: 1), Match("NEW", updatedAt: 9), Match("TURN", yourTurn: true, updatedAt: 5) };
            Array.Sort(matches, OnlineMatch.Compare);
            CollectionAssert.AreEqual(new[] { "TURN", "NEW", "OLD" }, Array.ConvertAll(matches, m => m.roomCode));
        }

        [Test]
        public void TellsWhoJoinedAndWhereItBecameYourTurn()
        {
            var before = new[] { Match("INVITE", "waiting"), Match("MOVED"), Match("OPEN"), Match("STILL", yourTurn: true), Match("LEFT") };
            var after = new[]
            {
                Match("INVITE", yourTurn: true), Match("MOVED", yourTurn: true), Match("OPEN", yourTurn: true),
                Match("STILL", yourTurn: true), Match("LEFT", "closed"), Match("UNSEEN", yourTurn: true)
            };
            OnlineMatchNews news = OnlineMatchNews.Between(before, after, code => code == "OPEN");
            Assert.AreEqual("INVITE", news.Joined[0].roomCode);
            Assert.AreEqual("MOVED", news.YourTurn[0].roomCode);
            Assert.AreEqual(1, news.Joined.Count);
            Assert.AreEqual(1, news.YourTurn.Count);
        }
    }
}
