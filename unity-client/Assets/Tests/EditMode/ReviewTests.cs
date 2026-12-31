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
    public class ReviewTests
    {
        private static readonly PlayerColor[] Both = { PlayerColor.White, PlayerColor.Black };

        private IEngine _engine;

        [OneTimeSetUp]
        public void LoadEngine()
        {
            _engine = new NeuralEngine(Brain.FromBytes(Resources.Load<TextAsset>("Engine/brain").bytes));
        }

        /// <summary>A stand-in engine: likes the play that moves the most pips off White's back, and never doubles.</summary>
        private sealed class ToyEngine : IEngine, IAnalyst
        {
            private readonly List<RankedPlay> _plays = new List<RankedPlay>();
            private int _waits;

            public string Name => "Toy";
            public IAnalyst CreateAnalyst() => new ToyEngine();
            public IReadOnlyList<RankedPlay> Plays => _plays;
            public Chances Position => new Chances { Win = 0.5f };
            public CubeAdvice Advice => new CubeAdvice { NoDouble = 0.6f, DoubleTake = 0.5f, DoubleDrop = 0.7f, ScoreUnit = 0.25f };

            public void StartPlays(BoardState board, MatchState match, Effort effort, IReadOnlyList<Move> alsoJudge = null)
            {
                _waits = 3;
                _plays.Clear();
                foreach (List<Move> moves in BackgammonRules.GetAllLegalTurnSequences(board))
                {
                    _plays.Add(new RankedPlay { Moves = moves, Score = -moves[0].From * 0.01f });
                }
                if (_plays.Count == 0) _plays.Add(new RankedPlay { Moves = new List<Move>() });
                _plays.Sort((a, b) => b.Score.CompareTo(a.Score));
            }

            public void StartPosition(BoardState board, MatchState match, Effort effort)
            {
                _waits = 3;
            }

            public bool Step() => _waits-- > 0;
        }

        [Test]
        public void AnyEngine_CanPlayAndReview()
        {
            GameRecord record = PlayGame(new ToyEngine(), Opponent.Professor, new Random(5), cube: true);
            GameReview review = Review(record, new ToyEngine(), Both);
            Assert.Greater(review.Decisions.Count, 10);
        }

        [Test]
        public void Review_ApprovesTheEnginesOwnPlay()
        {
            GameRecord record = PlayGame(_engine, Opponent.Professor, new Random(3), cube: true);
            GameReview review = Review(record, _engine, Both);
            Assert.Greater(review.Decisions.Count, 10);
            Assert.IsEmpty(review.Costliest(3).Select(d => $"{d.Kind} {d.Loss}"));
            Assert.IsNotNull(review.Highlight());
        }

        [Test]
        public void Review_FindsTheMistakesOfRandomPlay()
        {
            GameRecord record = PlayGame(null, null, new Random(8), cube: false);
            GameReview review = Review(record, _engine, new[] { PlayerColor.White });
            List<ReviewedDecision> worst = review.Costliest(3);
            Assert.AreEqual(3, worst.Count);
            Assert.AreEqual(Verdict.Blunder, worst[0].Verdict);
            Assert.GreaterOrEqual(worst[0].Loss, worst[1].Loss);
            Assert.IsTrue(review.Decisions.All(d => d.Player == PlayerColor.White));

            GameTimeline timeline = GameTimeline.Create(record);
            foreach (ReviewedDecision decision in review.Decisions)
            {
                BoardState shown = timeline.StateAt(decision.Stop);
                CollectionAssert.AreEqual(decision.Board.Points, shown.Points);
                CollectionAssert.AreEqual(decision.Board.Dice, shown.Dice);
            }
        }

        [Test]
        public void Review_JudgesDoublesAndAnswers()
        {
            // Doubling and dropping in the starting position are both wrong.
            var game = new LocalGame(true);
            game.RollOpening(new Random(1));
            PlayRandomTurn(game, new Random(1));
            game.OfferDouble();
            game.RespondDouble(false);
            GameRecord record = GameRecord.Create(game, new MatchState(5), "A", "B", 0);

            GameReview review = Review(record, _engine, Both);
            ReviewedDecision answer = review.Decisions.Single(d => d.Kind == DecisionKind.Answer);
            Assert.IsFalse(answer.SaidYes);
            Assert.IsTrue(answer.ShouldSayYes);
            Assert.AreEqual(Verdict.Blunder, answer.Verdict);
            ReviewedDecision offer = review.Decisions.Single(d => d.Kind == DecisionKind.Double);
            Assert.IsTrue(offer.SaidYes);
        }

        private static GameReview Review(GameRecord record, IEngine engine, PlayerColor[] players)
        {
            var review = new GameReview(GameTimeline.Create(record), record.ToMatchState(), engine, players);
            while (review.Step()) { }
            Assert.AreEqual(1f, review.Progress);
            return review;
        }

        /// <summary>Plays a game with an engine on both sides, or at random without one.</summary>
        private static GameRecord PlayGame(IEngine engine, Opponent opponent, Random rng, bool cube)
        {
            var match = new MatchState(5);
            var game = new LocalGame(cube);
            ComputerPlayer player = engine == null ? null : new ComputerPlayer(engine, opponent, rng);
            game.RollOpening(rng);
            while (true)
            {
                if (player == null)
                {
                    PlayRandomTurn(game, rng);
                }
                else
                {
                    player.StartMoves(game.State, match);
                    while (player.Step()) { }
                    foreach (Move move in player.Moves) game.Play(move);
                    if (game.State.Phase != TurnPhase.GameOver) game.EndTurn();
                }
                if (game.State.Phase == TurnPhase.GameOver) break;

                if (player != null && BackgammonRules.CanOfferDouble(game.State, game.State.CurrentTurn))
                {
                    player.StartCube(game.State, match);
                    while (player.Step()) { }
                    if (player.OffersDouble)
                    {
                        game.OfferDouble();
                        game.RespondDouble(player.TakesDouble);
                        if (game.State.Phase == TurnPhase.GameOver) break;
                    }
                }
                game.Roll(rng);
            }
            return GameRecord.Create(game, match, "A", "B", 0);
        }

        private static void PlayRandomTurn(LocalGame game, Random rng)
        {
            while (game.State.Phase == TurnPhase.Moving)
            {
                List<Move> legal = BackgammonRules.GetLegalMoves(game.State);
                if (legal.Count == 0) game.EndTurn();
                else game.Play(legal[rng.Next(legal.Count)]);
            }
        }
    }
}
