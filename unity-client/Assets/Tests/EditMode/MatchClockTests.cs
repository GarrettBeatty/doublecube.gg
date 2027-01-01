using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Tests
{
    public class MatchClockTests
    {
        [Test]
        public void UsesFreeTimeBeforeTheBank()
        {
            var clock = new MatchClock(PlayerColor.Black, 12f, 360f, 30f, null, 100f);
            Assert.AreEqual(12f, clock.FreeOf(PlayerColor.Black, 100f));
            Assert.AreEqual(2f, clock.FreeOf(PlayerColor.Black, 110f));
            Assert.AreEqual(30f, clock.BankOf(PlayerColor.Black, 110f));
            Assert.AreEqual(0f, clock.FreeOf(PlayerColor.Black, 115f));
            Assert.AreEqual(27f, clock.BankOf(PlayerColor.Black, 115f));
            Assert.AreEqual(0f, clock.BankOf(PlayerColor.Black, 999f));
            // The other player's time stands still.
            Assert.AreEqual(360f, clock.BankOf(PlayerColor.White, 999f));
            Assert.AreEqual(0f, clock.FreeOf(PlayerColor.White, 100f));
        }

        [Test]
        public void WarnsWhenLittleIsLeftInAll()
        {
            var clock = new MatchClock(PlayerColor.White, 12f, 15f, 360f, null, 0f);
            Assert.IsFalse(clock.IsShort(6f));
            Assert.IsTrue(clock.IsShort(7f));
            Assert.IsFalse(new MatchClock(null, 0f, 5f, 5f, null, 0f).IsShort(0f));
        }

        [Test]
        public void KnowsWhenAMatchBetweenStrangersCounts()
        {
            MatchClock clock = SerializedClock.Read(new SerializedClock { running = "none", whiteBankMs = 1000, blackBankMs = 1000, startMs = 30000 }, 100f);
            Assert.IsTrue(clock.IsStarting);
            Assert.AreEqual(20f, clock.StartsWithin(110f));
            Assert.AreEqual(0f, clock.StartsWithin(999f));

            clock = SerializedClock.Read(new SerializedClock { running = "white", whiteBankMs = 1000, blackBankMs = 1000 }, 100f);
            Assert.IsFalse(clock.IsStarting);
            Assert.IsNull(clock.StartsWithin(110f));
        }

        [Test]
        public void ShowsTimeAsPeopleReadIt()
        {
            Assert.AreEqual("6:00", MatchClock.Format(MatchClock.WholeSeconds(359.2f)));
            Assert.AreEqual("0:01", MatchClock.Format(MatchClock.WholeSeconds(0.1f)));
            Assert.AreEqual("0:00", MatchClock.Format(MatchClock.WholeSeconds(0f)));
        }

        [Test]
        public void ReadsWhatTheServerSends()
        {
            var sent = JsonUtility.FromJson<SerializedClock>(
                "{\"running\":\"black\",\"freeMs\":11500,\"whiteBankMs\":360000,\"blackBankMs\":90000}");
            MatchClock clock = SerializedClock.Read(sent, 5f);
            Assert.AreEqual(PlayerColor.Black, clock.Running);
            Assert.AreEqual(11.5f, clock.FreeOf(PlayerColor.Black, 5f));
            Assert.AreEqual(90f, clock.BankOf(PlayerColor.Black, 5f));
            Assert.IsNull(clock.NextGameIn(5f));

            sent = JsonUtility.FromJson<SerializedClock>(
                "{\"running\":\"none\",\"freeMs\":0,\"whiteBankMs\":1,\"blackBankMs\":1,\"nextGameMs\":30000}");
            clock = SerializedClock.Read(sent, 5f);
            Assert.IsNull(clock.Running);
            Assert.AreEqual(20f, clock.NextGameIn(15f));

            // A match without a clock, or an older server
            Assert.IsNull(SerializedClock.Read(null, 5f));
            Assert.IsNull(SerializedClock.Read(new SerializedClock(), 5f));
        }
    }
}
