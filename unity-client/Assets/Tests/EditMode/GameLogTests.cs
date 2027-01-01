using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using DoubleCube.Core;

namespace DoubleCube.Tests
{
    public class GameLogTests
    {
        /// <summary>Plays a whole game with random legal choices, including doubles and taken-back moves.</summary>
        private static LocalGame PlayRandomGame(int seed)
        {
            var rng = new Random(seed);
            var game = new LocalGame(cubeEnabled: true);
            game.RollOpening(rng);
            while (game.State.Phase != TurnPhase.GameOver)
            {
                switch (game.State.Phase)
                {
                    case TurnPhase.WaitingForRoll:
                        if (rng.Next(12) == 0 && BackgammonRules.CanOfferDouble(game.State, game.State.CurrentTurn)) game.OfferDouble();
                        else game.Roll(rng);
                        break;
                    case TurnPhase.DoubleOffered:
                        game.RespondDouble(accept: rng.Next(8) != 0);
                        break;
                    default:
                        List<Move> moves = BackgammonRules.GetLegalMoves(game.State);
                        if (moves.Count == 0) game.EndTurn();
                        else if (game.CanUndo && rng.Next(6) == 0) game.Undo();
                        else game.Play(moves[rng.Next(moves.Count)]);
                        break;
                }
            }
            return game;
        }

        private static void AssertSamePosition(BoardState expected, BoardState actual)
        {
            CollectionAssert.AreEqual(expected.Points, actual.Points);
            Assert.AreEqual(expected.WhiteBar, actual.WhiteBar);
            Assert.AreEqual(expected.BlackBar, actual.BlackBar);
            Assert.AreEqual(expected.WhiteOff, actual.WhiteOff);
            Assert.AreEqual(expected.BlackOff, actual.BlackOff);
            Assert.AreEqual(expected.CurrentTurn, actual.CurrentTurn);
            Assert.AreEqual(expected.Phase, actual.Phase);
            Assert.AreEqual(expected.DoublingCube, actual.DoublingCube);
            Assert.AreEqual(expected.CubeOwner, actual.CubeOwner);
            Assert.AreEqual(expected.Winner, actual.Winner);
            CollectionAssert.AreEquivalent(expected.RemainingDice, actual.RemainingDice);
        }

        [Test]
        public void RandomGames_RebuildAndReplayExactly()
        {
            for (int seed = 0; seed < 40; seed++)
            {
                LocalGame game = PlayRandomGame(seed);
                GameRecord record = GameRecord.FromJson(
                    GameRecord.Create(game, new MatchState(5), "White", "Black", 1).ToJson());
                Assert.IsNotNull(record, $"seed {seed}");
                Assert.AreEqual(game.State.Winner.Value.Points, record.points);

                AssertSamePosition(game.State, LocalGame.FromEvents(true, record.events).State);

                GameTimeline timeline = GameTimeline.Create(record);
                Assert.IsNotNull(timeline, $"seed {seed}");
                AssertSamePosition(game.State, timeline.StateAt(timeline.StopCount - 1));
            }
        }

        [Test]
        public void Undo_RestoresThePositionAndDiceBeforeTheMove()
        {
            var game = new LocalGame(true);
            game.RollOpening(new Random(1));
            Assert.IsFalse(game.CanUndo);

            game.State.SwapDice();
            BoardState before = game.State.Clone();
            game.Play(BackgammonRules.GetLegalMoves(game.State)[0]);
            Assert.IsTrue(game.CanUndo);

            game.Undo();
            AssertSamePosition(before, game.State);
            CollectionAssert.AreEqual(before.Dice, game.State.Dice);
            Assert.IsFalse(game.CanUndo);
        }

        [Test]
        public void Undo_StopsAtTheStartOfTheTurn()
        {
            var game = new LocalGame(true);
            game.RollOpening(new Random(2));
            while (BackgammonRules.GetLegalMoves(game.State).Count > 0) game.Play(BackgammonRules.GetLegalMoves(game.State)[0]);
            game.EndTurn();
            game.Roll(new Random(3));
            Assert.IsFalse(game.CanUndo);
            Assert.Throws<InvalidOperationException>(() => game.Undo());
        }

        [Test]
        public void IllegalEvents_AreRefusedAndNotLogged()
        {
            var game = new LocalGame(cubeEnabled: false);
            Assert.Throws<InvalidOperationException>(() => game.EndTurn());
            game.RollOpening(new Random(4));
            int logged = game.Events.Count;

            Assert.Throws<InvalidOperationException>(() => game.Roll());
            Assert.Throws<InvalidOperationException>(() => game.EndTurn());
            Assert.Throws<InvalidOperationException>(() => game.OfferDouble());
            Assert.Throws<InvalidOperationException>(() => game.RespondDouble(true));
            Assert.Throws<InvalidOperationException>(() => game.Play(new Move(3, 4, 1, false, false, false)));
            Assert.AreEqual(logged, game.Events.Count);
        }

        [Test]
        public void Timeline_SkipsUndoneMovesAndPlaysTurnEndWithTheNextRoll()
        {
            var game = new LocalGame(true);
            game.RollOpening(new Random(5));
            game.Play(BackgammonRules.GetLegalMoves(game.State)[0]);
            game.Undo();
            while (BackgammonRules.GetLegalMoves(game.State).Count > 0) game.Play(BackgammonRules.GetLegalMoves(game.State)[0]);
            game.EndTurn();
            game.Roll(new Random(6));
            game.Resign(PlayerColor.White, WinType.Gammon);

            GameTimeline timeline = GameTimeline.Create(GameRecord.Create(game, new MatchState(1), "White", "Black", 1));
            // Start, opening roll, two moves, second roll, resignation
            Assert.AreEqual(6, timeline.StopCount);
            CollectionAssert.AreEqual(new[] { GameEventType.EndTurn, GameEventType.Roll },
                timeline.EventsInto(4).Select(step => step.e.type).ToArray());
        }

        [Test]
        public void Record_TellsWhenAMatchWasLostByLeaving()
        {
            // As the server stores a match that was left between two games
            const string json = "{\"version\":1,\"finishedAt\":1,\"whiteName\":\"Ann\",\"blackName\":\"Bob\",\"matchLength\":3,\"whiteScore\":1," +
                "\"blackScore\":0,\"gameNumber\":2,\"isCrawfordGame\":false,\"cubeEnabled\":true,\"winner\":1,\"winType\":1,\"points\":3,\"endedBy\":\"left\"," +
                "\"events\":[{\"type\":0,\"player\":1,\"a\":6,\"b\":2,\"die\":0},{\"type\":7,\"player\":0,\"a\":0,\"b\":0,\"die\":0}]}";
            GameRecord record = GameRecord.FromJson(json);
            Assert.AreEqual("Ann left the match, so Bob wins the match.", record.DescribeMatchLoss());
            Assert.AreEqual("Ann left the match, so you win the match.", record.DescribeMatchLoss(record.winner));
            Assert.AreEqual("You left the match, so Bob wins the match.", record.DescribeMatchLoss(record.winner.Opponent()));
            Assert.AreEqual(3, GameTimeline.Create(record).StopCount);
            Assert.AreEqual("Ann ran out of time, so Bob wins the match.", GameRecord.FromJson(json.Replace("\"left\"", "\"time\"")).DescribeMatchLoss());
            Assert.IsNull(GameRecord.FromJson(json.Replace(",\"endedBy\":\"left\"", "")).DescribeMatchLoss());
        }

        [Test]
        public void SavedMatch_RestoresGameAndCrawfordHistory()
        {
            var match = new MatchState(3);
            match.RecordResult(new WinInfo(PlayerColor.White, WinType.Gammon, 2));
            match.StartNextGame();
            match.RecordResult(new WinInfo(PlayerColor.Black, WinType.Normal, 1));
            match.StartNextGame(); // Crawford game is now behind us

            var game = new LocalGame(true);
            game.RollOpening(new Random(7));
            game.Play(BackgammonRules.GetLegalMoves(game.State)[0]);

            SavedMatch saved = SavedMatch.FromJson(SavedMatch.ToJson(1, 2, match, game));
            Assert.IsNotNull(saved);
            Assert.AreEqual(1, saved.mode);
            Assert.AreEqual(2, saved.opponent);

            LocalGame restored = saved.ToGame();
            AssertSamePosition(game.State, restored.State);
            Assert.IsTrue(restored.CanUndo, "Undo still works after coming back.");

            MatchState restoredMatch = saved.ToMatchState();
            Assert.AreEqual(2, restoredMatch.WhiteScore);
            restoredMatch.StartNextGame();
            Assert.IsFalse(restoredMatch.IsCrawfordGame, "A match has only one Crawford game.");
        }

        [TestCase("Odette", "Computer, level 3")]
        [TestCase("The Professor", "Computer, level 5")]
        [TestCase("Computer", "Computer, level 2")]
        public void Record_ShowsTheLevelInsteadOfAFormerName(string stored, string shown)
        {
            var record = new GameRecord { whiteName = "You", blackName = stored, opponentDetail = stored == "Computer" ? "level 2" : null };
            record.ReplaceOldOpponentName();
            Assert.AreEqual(shown, record.FullNameOf(PlayerColor.Black));
            Assert.AreEqual("Computer", record.NameOf(PlayerColor.Black));
            Assert.AreEqual("You", record.FullNameOf(PlayerColor.White));
        }

        [Test]
        public void Record_LeavesOtherPlayersNamesAlone()
        {
            var record = new GameRecord { whiteName = "Ann", blackName = "Odette" };
            record.ReplaceOldOpponentName();
            Assert.AreEqual("Odette", record.FullNameOf(PlayerColor.Black));
        }

        [TestCase(0, "Pip")]
        [TestCase(4, "The Professor")]
        public void Statistics_KeepTheFormerNames(int index, string name)
        {
            Assert.AreEqual(name, ComputerLevel.StatisticsName(index));
        }

        [Test]
        public void SavedMatch_RejectsDamagedData()
        {
            Assert.IsNull(SavedMatch.FromJson(""));
            Assert.IsNull(SavedMatch.FromJson("not json"));
            Assert.IsNull(SavedMatch.FromJson("{}"));

            var game = new LocalGame(true);
            game.RollOpening(new Random(8));
            string json = SavedMatch.ToJson(0, 0, new MatchState(1), game);
            Assert.IsNotNull(SavedMatch.FromJson(json));
            Assert.IsNull(SavedMatch.FromJson(json.Replace($"\"a\":{game.State.Dice[0]}", "\"a\":9")), "There is no 9 on a die.");
        }
    }
}
