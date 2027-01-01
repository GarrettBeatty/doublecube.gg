using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;
using Random = System.Random;

namespace DoubleCube.Tests
{
    public class EngineTests
    {
        private static readonly MatchState SinglePoint = new MatchState(1);

        private Brain _brain;

        [OneTimeSetUp]
        public void LoadBrain()
        {
            _brain = Brain.FromBytes(Resources.Load<TextAsset>("Engine/brain").bytes);
        }

        [Test]
        public void PlayGenerator_AgreesWithTheRules()
        {
            var rng = new Random(11);
            var plays = new PlayGenerator();
            var before = new sbyte[Cells.Length];
            var after = new sbyte[Cells.Length];
            var board = new BoardState();
            board.ResetStandard();

            for (int n = 0; n < 1500; n++)
            {
                BackgammonRules.SetDice(board, rng.Next(1, 7), rng.Next(1, 7));
                Cells.Write(board, board.CurrentTurn, before);
                plays.Generate(before, 0, board.RemainingDice);
                var found = new HashSet<string>(Enumerable.Range(0, plays.Count).Select(i => string.Join(",", plays.Results.Skip(i * Cells.Length).Take(Cells.Length))));

                List<List<Move>> sequences = BackgammonRules.GetAllLegalTurnSequences(board);
                var expected = new HashSet<string>();
                foreach (List<Move> sequence in sequences)
                {
                    BoardState end = board.Clone();
                    foreach (Move move in sequence) BackgammonRules.ApplyMove(end, move);
                    Cells.Write(end, board.CurrentTurn, after);
                    expected.Add(string.Join(",", after));
                }
                if (sequences.Count == 0) expected.Add(string.Join(",", before));
                Assert.IsTrue(expected.SetEquals(found), $"Position {n}, dice {board.Dice[0]}-{board.Dice[1]}, {board.CurrentTurn}");

                if (sequences.Count > 0)
                {
                    foreach (Move move in sequences[rng.Next(sequences.Count)]) BackgammonRules.ApplyMove(board, move);
                }
                PlayerColor next = board.CurrentTurn.Opponent();
                if (board.CheckWin().HasValue) board.ResetStandard();
                board.CurrentTurn = next;
            }
        }

        [Test]
        public void EveryOpponent_PlaysLegalGames()
        {
            for (int i = 0; i < Opponent.All.Length; i++)
            {
                var rng = new Random(i);
                var player = new ComputerPlayer(new NeuralEngine(_brain), Opponent.All[i], rng);
                var match = new MatchState(5);
                var game = new LocalGame(true);
                game.RollOpening(rng);
                for (int turn = 0; turn < (Opponent.All[i].Effort == Effort.Full ? 12 : 400) && !game.State.Winner.HasValue; turn++)
                {
                    if (game.State.Phase == TurnPhase.WaitingForRoll) game.Roll(rng);
                    player.StartMoves(game.State, match);
                    while (player.Step()) { }
                    foreach (Move move in player.Moves)
                    {
                        CollectionAssert.Contains(BackgammonRules.GetLegalMoves(game.State), move, ComputerLevel.FullName(i));
                        game.Play(move);
                    }
                    if (game.State.Winner.HasValue) break;
                    Assert.IsEmpty(BackgammonRules.GetLegalMoves(game.State), $"{ComputerLevel.FullName(i)} has to play every die that can be played.");
                    game.EndTurn();
                }
            }
        }

        [Test]
        public void Computer_AcceptsAResignationUnlessItWouldWinMore()
        {
            // Black is about to finish, and White still has every checker far from home: a sure gammon.
            var lost = new BoardState { CurrentTurn = PlayerColor.White, BlackOff = 13 };
            lost.Points[0] = -2;
            lost.Points[10] = 8;
            lost.Points[11] = 7;
            var start = new BoardState();
            start.ResetStandard();
            start.CurrentTurn = PlayerColor.Black;

            foreach (Opponent opponent in Opponent.All)
            {
                var player = new ComputerPlayer(new NeuralEngine(_brain), opponent, new Random(1));
                bool Accepts(BoardState board, WinType type, int length)
                {
                    player.StartResign(board, new MatchState(length), type, PlayerColor.Black);
                    while (player.Step()) { }
                    return player.AcceptsResign;
                }
                Assert.IsTrue(Accepts(start, WinType.Normal, 5), "an even game");
                Assert.IsFalse(Accepts(lost, WinType.Normal, 5), "a gammon is coming");
                Assert.IsTrue(Accepts(lost, WinType.Gammon, 5), "nothing more to win");
            }
        }

        [TestCase(3, 1, "8/5, 6/5")]
        [TestCase(4, 2, "8/4, 6/4")]
        [TestCase(6, 1, "13/7, 8/7")]
        public void Engine_KnowsTheClassicOpenings(int die1, int die2, string expected)
        {
            foreach (PlayerColor color in new[] { PlayerColor.White, PlayerColor.Black })
            {
                BoardState board = Start(color);
                BackgammonRules.SetDice(board, die1, die2);
                RankedPlay best = Rank(board, SinglePoint)[0];
                Assert.AreEqual(expected, PlayNotation.Describe(best.Moves, color));
            }
        }

        [Test]
        public void Hint_FinishesATurnThatHasBegun()
        {
            BoardState board = Start(PlayerColor.White);
            BackgammonRules.SetDice(board, 3, 1);
            Move first = BackgammonRules.GetLegalMoves(board).First(m => m.From == 24 - 8 && m.DieUsed == 3);
            BackgammonRules.ApplyMove(board, first);
            Assert.AreEqual("6/5", PlayNotation.Describe(Rank(board, SinglePoint)[0].Moves, PlayerColor.White));
        }

        [Test]
        public void LookingAhead_IsExactAtTheVeryEnd()
        {
            // White has one checker on the 6 point; Black wins next turn. 27 of 36 rolls bear it off.
            var board = new BoardState { CurrentTurn = PlayerColor.White, WhiteOff = 14, BlackOff = 14 };
            Array.Clear(board.Points, 0, 24);
            board.Points[18] = 1;
            board.Points[0] = -1;
            var analyzer = new TurnAnalyzer(_brain);
            analyzer.StartPosition(board, SinglePoint, Effort.Full);
            analyzer.Finish();
            Assert.AreEqual(27f / 36f, analyzer.Position.Win, 0.0001f);
        }

        [Test]
        public void MatchTable_MakesSense()
        {
            for (int mine = 1; mine <= 7; mine++)
            {
                for (int theirs = 1; theirs <= 7; theirs++)
                {
                    float chance = MatchTable.ChanceToWin(mine, theirs, false);
                    Assert.AreEqual(1f, chance + MatchTable.ChanceToWin(theirs, mine, false), 0.0001f);
                    if (mine > 1) Assert.Less(chance, MatchTable.ChanceToWin(mine - 1, theirs, false));
                }
            }
            // One win at the doubled stake is enough from two points away.
            Assert.AreEqual(0.5f, MatchTable.ChanceToWin(2, 1, true), 0.0001f);
        }

        [Test]
        public void Cube_RespectsTheMatchScore()
        {
            var even = new Chances { Win = 0.5f, WinGammon = 0.12f, LoseGammon = 0.12f };
            var strong = new Chances { Win = 0.75f, WinGammon = 0.2f, LoseGammon = 0.04f };
            BoardState board = Start(PlayerColor.Black);

            Assert.IsFalse(CubeAdvice.For(board, new MatchState(7), even).ShouldDouble);
            CubeAdvice normal = CubeAdvice.For(board, new MatchState(7), strong);
            Assert.IsTrue(normal.ShouldDouble);

            // The other player has one point to go: losing more costs nothing, so double at once.
            MatchState trailing = MatchState.FromSnapshot(3, whiteScore: 2, blackScore: 0, gameNumber: 3, isCrawfordGame: false, crawfordPlayed: true);
            Assert.IsTrue(CubeAdvice.For(board, trailing, even).ShouldDouble);

            // One point to go ourselves: a higher stake can only help the other player.
            MatchState leading = MatchState.FromSnapshot(3, whiteScore: 0, blackScore: 2, gameNumber: 3, isCrawfordGame: false, crawfordPlayed: true);
            Assert.IsFalse(CubeAdvice.For(board, leading, strong).ShouldDouble);

            // Dropping loses only a point here, but the whole match when the doubler has one to go.
            var crushing = new Chances { Win = 0.95f, WinGammon = 0.1f };
            Assert.IsFalse(CubeAdvice.For(board, new MatchState(7), crushing).ShouldTake);
            Assert.IsTrue(CubeAdvice.For(board, leading, crushing).ShouldTake);
        }

        [Test]
        public void Notation_JoinsStepsAndMarksHits()
        {
            var moves = new List<Move>
            {
                new Move(-1, 3, 4, isHit: true, isBearOff: false, isBarEntry: true),
                new Move(11, 13, 2, isHit: false, isBearOff: false, isBarEntry: false),
                new Move(13, 15, 2, isHit: false, isBearOff: false, isBarEntry: false)
            };
            Assert.AreEqual("bar/21*, 13/9", PlayNotation.Describe(moves, PlayerColor.White));

            var bearOffs = new List<Move>
            {
                new Move(5, -1, 6, isHit: false, isBearOff: true, isBarEntry: false),
                new Move(5, -1, 6, isHit: false, isBearOff: true, isBarEntry: false)
            };
            Assert.AreEqual("6/off(2)", PlayNotation.Describe(bearOffs, PlayerColor.Black));
        }

        private static BoardState Start(PlayerColor color)
        {
            var board = new BoardState();
            board.ResetStandard();
            board.CurrentTurn = color;
            return board;
        }

        private IReadOnlyList<RankedPlay> Rank(BoardState board, MatchState match)
        {
            var analyzer = new TurnAnalyzer(_brain);
            analyzer.StartPlays(board, match, Effort.Quick);
            analyzer.Finish();
            return analyzer.Plays;
        }
    }
}
