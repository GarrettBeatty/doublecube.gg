using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Tests
{
    public class PuzzleTests
    {
        private DailyPuzzles _puzzles;
        private IEngine _engine;

        [OneTimeSetUp]
        public void Load()
        {
            _puzzles = new DailyPuzzles(Resources.Load<TextAsset>("Puzzles/daily").text);
            _engine = new NeuralEngine(Brain.FromBytes(Resources.Load<TextAsset>("Engine/brain").bytes));
        }

        // ------------------------------------------------------------------
        // The day's puzzle
        // ------------------------------------------------------------------

        [Test]
        public void Number_ChangesAtMidnightOnTheLocalCalendar()
        {
            Assert.AreEqual(1, DailyPuzzles.NumberOn(new DateTime(2026, 12, 31, 0, 0, 0)));
            Assert.AreEqual(1, DailyPuzzles.NumberOn(new DateTime(2026, 12, 31, 23, 59, 59)));
            Assert.AreEqual(2, DailyPuzzles.NumberOn(new DateTime(2027, 1, 1, 0, 0, 0)));
            Assert.AreEqual(366, DailyPuzzles.NumberOn(new DateTime(2027, 12, 31, 12, 0, 0)));
        }

        [Test]
        public void Number_IsTheFirstWhenTheClockIsFarBehind()
        {
            Assert.AreEqual(1, DailyPuzzles.NumberOn(new DateTime(1970, 1, 1)));
        }

        [Test]
        public void Puzzles_LastMoreThanAYearAndThenStartOver()
        {
            Assert.GreaterOrEqual(_puzzles.Count, 366);
            Assert.AreEqual(_puzzles.Get(1).ToString(), _puzzles.Get(_puzzles.Count + 1).ToString());
            Assert.AreNotEqual(_puzzles.Get(1).ToString(), _puzzles.Get(2).ToString());
            Assert.DoesNotThrow(() => _puzzles.Get(int.MaxValue));
        }

        [Test]
        public void EveryPuzzle_IsACompletePositionWithARealChoice()
        {
            var seen = new HashSet<string>();
            for (int number = 1; number <= _puzzles.Count; number++)
            {
                Puzzle puzzle = _puzzles.Get(number);
                Assert.IsTrue(seen.Add(puzzle.ToString()), $"Puzzle {number} appears twice.");
                BoardState board = puzzle.CreateBoard();
                Assert.AreEqual(puzzle.ToString(), Puzzle.FromBoard(board).ToString());
                foreach (PlayerColor color in new[] { PlayerColor.White, PlayerColor.Black })
                {
                    int checkers = board.GetOffCount(color) + board.GetBarCount(color) + Enumerable.Range(0, 24).Sum(p => board.CountAt(p, color));
                    Assert.AreEqual(15, checkers, $"Puzzle {number}, {color}");
                }
                Assert.IsNull(board.CheckWin());
                Assert.AreEqual(TurnPhase.Moving, board.Phase);
                Assert.Greater(BackgammonRules.GetAllLegalTurnSequences(board).Count, 1, $"Puzzle {number}");
            }
        }

        [Test]
        public void Puzzle_ReadsPositionsFromThePlayersSide()
        {
            BoardState board = Puzzle.FromText("aBbCbEC--aA------bbbb--aA- 31").CreateBoard();
            Assert.AreEqual(1, board.BlackBar);
            Assert.AreEqual(2, board.CountAt(23, PlayerColor.White), "The player's 1-point");
            Assert.AreEqual(1, board.CountAt(0, PlayerColor.White), "The player's 24-point");
            Assert.AreEqual(2, board.CountAt(22, PlayerColor.Black));
            Assert.AreEqual(PlayerColor.White, board.CurrentTurn);
            CollectionAssert.AreEquivalent(new[] { 3, 1 }, board.RemainingDice);
        }

        [TestCase("")]
        [TestCase("-------------------------- 31x")]
        [TestCase("-------------------------- 71")]
        [TestCase("A------------------------- 31")]
        [TestCase("-------------------------a 31")]
        [TestCase("-OO----------------------- 31")]
        [TestCase("-?------------------------ 31")]
        public void Puzzle_RefusesDamagedText(string text)
        {
            Assert.Throws<FormatException>(() => Puzzle.FromText(text));
        }

        // ------------------------------------------------------------------
        // Judging answers
        // ------------------------------------------------------------------

        private ReviewedDecision Judge(Puzzle puzzle, List<Move> played)
        {
            var judge = new PuzzleJudge(puzzle, played, _engine);
            while (judge.Step()) { }
            return judge.Decision;
        }

        [Test]
        public void Judge_ApprovesOnlyTheBestPlay([Values(1, 2, 90, 181, 272, 365)] int number)
        {
            // The trainer's check-puzzles command does this for all of them.
            Puzzle puzzle = _puzzles.Get(number);
            List<Move> best = Judge(puzzle, null).Best;
            Assert.AreEqual(Verdict.Best, Judge(puzzle, best).Verdict);

            var analyst = _engine.CreateAnalyst();
            analyst.StartPlays(puzzle.CreateBoard(), null, Effort.Full);
            analyst.Finish();
            foreach (RankedPlay other in analyst.Plays.Skip(1).Take(1))
            {
                ReviewedDecision decision = Judge(puzzle, other.Moves);
                Assert.GreaterOrEqual(decision.Verdict, Verdict.Mistake);
                Assert.AreEqual(PlayNotation.Describe(best, PlayerColor.White), PlayNotation.Describe(decision.Best, PlayerColor.White));
            }
        }

        [Test]
        public void Judge_HasAVerdictOnEveryPlayHoweverBad()
        {
            Puzzle puzzle = _puzzles.Get(3);
            List<Move> best = Judge(puzzle, null).Best;
            string bestPosition = After(puzzle, best);
            List<List<Move>> plays = BackgammonRules.GetAllLegalTurnSequences(puzzle.CreateBoard());
            for (int i = 0; i < plays.Count; i += 1 + plays.Count / 6)
            {
                ReviewedDecision decision = Judge(puzzle, plays[i]);
                Assert.AreEqual(After(puzzle, plays[i]) == bestPosition, decision.Verdict == Verdict.Best);
            }
        }

        private static string After(Puzzle puzzle, List<Move> moves)
        {
            BoardState board = puzzle.CreateBoard();
            foreach (Move move in moves) BackgammonRules.ApplyMove(board, move);
            return string.Join(",", board.Points) + $" {board.WhiteBar} {board.BlackBar}";
        }

        [Test]
        public void Judge_AcceptsTheBestPlayInAnyOrder()
        {
            Puzzle puzzle = _puzzles.Get(1);
            string best = After(puzzle, Judge(puzzle, null).Best);
            List<List<Move>> ways = BackgammonRules.GetAllLegalTurnSequences(puzzle.CreateBoard()).Where(p => After(puzzle, p) == best).ToList();
            Assert.IsNotEmpty(ways);
            foreach (List<Move> way in ways) Assert.AreEqual(0f, Judge(puzzle, way).Loss);
        }

        [Test]
        public void Play_CanBeStoredAndReadAgain()
        {
            Puzzle puzzle = _puzzles.Get(2);
            List<Move> play = Judge(puzzle, null).Best;
            CollectionAssert.AreEqual(play, puzzle.ReadPlay(Puzzle.WritePlay(play)));
            Assert.IsNull(puzzle.ReadPlay(""));
            Assert.IsNull(puzzle.ReadPlay(null));
            Assert.IsNull(puzzle.ReadPlay("nonsense"));
            Assert.IsNull(puzzle.ReadPlay(Puzzle.WritePlay(play.Take(1))), "Half a turn isn't an answer.");
        }

        // ------------------------------------------------------------------
        // Streaks
        // ------------------------------------------------------------------

        private static PuzzleProgress Answered(params int[] numbers)
        {
            var progress = new PuzzleProgress();
            foreach (int number in numbers) progress.Add(new PuzzleAnswer { Number = number, Loss = 0.05f, Play = "0.1,0.2" });
            return progress;
        }

        [Test]
        public void Streak_CountsDaysInARow()
        {
            Assert.AreEqual(0, new PuzzleProgress().StreakOn(5));
            Assert.AreEqual(1, Answered(5).StreakOn(5));
            Assert.AreEqual(3, Answered(1, 3, 4, 5).StreakOn(5));
        }

        [Test]
        public void Streak_WaitsForTodayAndThenEnds()
        {
            PuzzleProgress progress = Answered(3, 4, 5);
            Assert.AreEqual(3, progress.StreakOn(6), "There is still time today.");
            Assert.AreEqual(0, progress.StreakOn(7), "A whole day was missed.");
        }

        [Test]
        public void Streak_SurvivesFlyingWest()
        {
            Assert.AreEqual(3, Answered(3, 4, 5).StreakOn(4));
        }

        [Test]
        public void Streak_ComesBackWhenAWrongClockIsPutRight()
        {
            PuzzleProgress progress = Answered(8, 9, 10);

            // Years ahead, then corrected
            progress.Add(new PuzzleAnswer { Number = 900, Play = "" });
            Assert.AreEqual(1, progress.StreakOn(900));
            Assert.AreEqual(3, progress.StreakOn(11));

            // Far behind, then corrected
            progress.Add(new PuzzleAnswer { Number = 1, Play = "" });
            Assert.AreEqual(1, progress.StreakOn(1));
            Assert.AreEqual(3, progress.StreakOn(11));
            progress.Add(new PuzzleAnswer { Number = 11, Play = "" });
            Assert.AreEqual(4, progress.StreakOn(11));
        }

        [Test]
        public void Progress_KeepsTheFirstAnswer()
        {
            PuzzleProgress progress = Answered(5);
            Assert.IsFalse(progress.Add(new PuzzleAnswer { Number = 5, Loss = 0f, Play = "1.1" }));
            Assert.AreEqual(0.05f, progress.AnswerTo(5).Loss);
            Assert.IsNull(progress.AnswerTo(6));
        }

        [Test]
        public void Progress_SurvivesSavingAndSkipsDamage()
        {
            PuzzleProgress loaded = PuzzleProgress.FromText(Answered(4, 5).ToText() + ";x:1:2;7;8:-3:;:::");
            Assert.AreEqual(2, loaded.StreakOn(5));
            Assert.AreEqual(0.05f, loaded.AnswerTo(5).Loss, 0.00001f);
            Assert.AreEqual("0.1,0.2", loaded.AnswerTo(5).Play);
            Assert.IsNull(loaded.AnswerTo(7));
            Assert.IsNull(loaded.AnswerTo(8));
            Assert.AreEqual(0, PuzzleProgress.FromText(null).StreakOn(5));
        }

        // ------------------------------------------------------------------
        // Sharing
        // ------------------------------------------------------------------

        [Test]
        public void Share_SaysHowCloseItWas()
        {
            StringAssert.Contains("#12\n\U0001F7E9\U0001F7E9\U0001F7E9\U0001F7E9\U0001F7E9 Found the best play!\n5 days in a row", PuzzleShare.Describe(12, 0f, 5));
            StringAssert.Contains("\U0001F7E9\U0001F7E9\u2B1C\u2B1C\u2B1C 47/100", PuzzleShare.Describe(12, 0.05f, 1));
            StringAssert.DoesNotContain("in a row", PuzzleShare.Describe(12, 0.05f, 1));
            StringAssert.Contains("\u2B1C\u2B1C\u2B1C\u2B1C\u2B1C 0/100", PuzzleShare.Describe(12, 2f, 1));
        }

        [Test]
        public void Share_NeverShowsAllSquaresForLessThanTheBest()
        {
            StringAssert.Contains("\U0001F7E9\u2B1C", PuzzleShare.Describe(1, 0.0101f, 1));
        }
    }
}
