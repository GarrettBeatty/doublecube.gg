using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Tests
{
    /// <summary>The server's dice and this check must agree on every case in shared/dice-cases.json.</summary>
    public class DiceProofTests
    {
        // Filled by JsonUtility
        [Serializable]
        private class Cases
        {
            public DiceCase[] cases;
        }

        [Serializable]
        private class DiceCase
        {
            public DiceProof proof;
            public string dice;
        }

        private static DiceCase[] Load()
        {
            string json = File.ReadAllText(Path.Combine(Application.dataPath, "../../shared/dice-cases.json"));
            return JsonUtility.FromJson<Cases>($"{{\"cases\":{json}}}").cases;
        }

        [Test]
        public void ThrowsTheSameDiceAsTheServer()
        {
            Assert.IsNotEmpty(Load());
            foreach (DiceCase c in Load())
            {
                Assert.AreEqual(c.proof.hash, DiceProof.Hash(c.proof.secret));
                Assert.AreEqual(c.dice, string.Concat(c.proof.Dice().Take(c.dice.Length)));
            }
        }

        [Test]
        public void ExplainsOnlyTheRollsThatFollow()
        {
            foreach (DiceCase c in Load())
            {
                List<GameEvent> events = EventsOf(c.dice);
                Assert.IsTrue(c.proof.Explains(events));
                for (int i = 0; i < events.Count; i++)
                {
                    if (events[i].type != GameEventType.Roll) continue;
                    var changed = new List<GameEvent>(events);
                    changed[i] = GameEvent.Roll(events[i].player, events[i].a % 6 + 1, events[i].b);
                    Assert.IsFalse(c.proof.Explains(changed));
                }

                var other = new DiceProof { hash = c.proof.hash, secret = c.proof.secret + "0", whiteSeed = c.proof.whiteSeed, blackSeed = c.proof.blackSeed };
                Assert.IsFalse(other.Explains(events));
            }
        }

        [Test]
        public void IsMissingInRecordsWithoutOne()
        {
            Assert.IsFalse(JsonUtility.FromJson<GameRecord>("{\"version\":1}").dice.Exists);
            Assert.IsFalse(JsonUtility.FromJson<GameRecord>(new GameRecord().ToJson()).dice.Exists);
            Assert.IsFalse(new DiceProof().Explains(new List<GameEvent>()));
        }

        private static List<GameEvent> EventsOf(string dice)
        {
            var events = new List<GameEvent>();
            int next = 0;
            while (dice[next] == dice[next + 1]) next += 2;
            PlayerColor player = dice[next] > dice[next + 1] ? PlayerColor.White : PlayerColor.Black;
            for (; next + 1 < dice.Length; next += 2, player = player.Opponent())
            {
                int a = dice[next] - '0', b = dice[next + 1] - '0';
                events.Add(GameEvent.Roll(player, Math.Max(a, b), Math.Min(a, b)));
                events.Add(GameEvent.Of(GameEventType.EndTurn, player));
            }
            return events;
        }
    }
}
