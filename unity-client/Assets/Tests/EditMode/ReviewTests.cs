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

        [Test]
        public void Luck_EvensOutOverEveryRoll()
        {
            float sum = 0f, best = float.MinValue, worst = float.MaxValue;
            for (int die1 = 1; die1 <= 6; die1++)
            {
                for (int die2 = 1; die2 <= 6; die2++)
                {
                    GameRecord record = GameEndingWith(die1, die2);
                    GameReview review = Review(record, _engine, new[] { PlayerColor.White });
                    ReviewedRoll roll = review.Rolls.Single(); // The opening roll doesn't count.
                    Assert.AreEqual(PlayerColor.Black, roll.Player);
                    Assert.AreEqual(roll.Luck, review.LuckOf(PlayerColor.Black), 1e-6f);
                    Assert.AreEqual(-roll.Luck, review.LuckOf(PlayerColor.White), 1e-6f);
                    sum += roll.Luck;
                    best = Math.Max(best, roll.Luck);
                    worst = Math.Min(worst, roll.Luck);
                }
            }
            Assert.AreEqual(0f, sum / 36f, 1e-4f);
            Assert.Greater(best, 0.03f);
            Assert.Less(worst, -0.01f);
        }

        [Test]
        public void Luck_AndMistakesExplainTheResult()
        {
            // Without mistakes, all that separates an even start from a won or lost game is luck.
            GameRecord record = PlayGame(_engine, Opponent.Professor, new Random(3), cube: false, length: 1);
            GameReview review = Review(record, _engine, Both);
            Assert.AreEqual(0.5f, review.LuckOf(record.winner), 0.15f);
            Assert.Less(review.CostOf(record.winner), 0.1f);
        }

        [Test]
        public void Skill_TellsGoodPlayFromRandomPlay()
        {
            var white = new[] { PlayerColor.White };
            SkillResult good = Review(PlayGame(_engine, Opponent.Professor, new Random(3), cube: true), _engine, white).SkillOf(PlayerColor.White);
            SkillResult random = Review(PlayGame(null, null, new Random(8), cube: false), _engine, white).SkillOf(PlayerColor.White);
            Assert.Greater(good.Score, 90);
            Assert.Less(random.Score, 40);
        }

        [Test]
        public void SkillHistory_ComparesGamesInTheOrderTheyWerePlayed()
        {
            var history = new SkillHistory();
            Assert.IsFalse(history.Add(1, new SkillResult(SkillHistory.FewestDecisions - 1, 0f)));
            Assert.AreEqual(0, history.Count);

            // Reviewed newest first: later games were better.
            for (int game = 4; game >= 1; game--) Assert.IsTrue(history.Add(game, new SkillResult(10, 1f / game)));
            (int games, int recent, int? earlier) = history.Trend();
            Assert.AreEqual(2, games);
            Assert.Greater(recent, earlier);
            CollectionAssert.IsOrdered(history.LatestScores(3));

            history.Add(4, new SkillResult(10, 0f));
            Assert.AreEqual(4, history.Count);
            Assert.AreEqual(100, history.ScoreOf(4));
            Assert.IsNull(history.ScoreOf(9));
        }

        [Test]
        public void SkillHistory_SurvivesStorage()
        {
            var history = new SkillHistory();
            for (int game = 0; game < SkillHistory.MaxGames + 5; game++) history.Add(1000 + game, new SkillResult(20 + game, 0.0123f * game));
            Assert.AreEqual(SkillHistory.MaxGames, history.Count);
            Assert.IsFalse(history.Add(1, new SkillResult(20, 0f)));

            SkillHistory copy = SkillHistory.FromText(history.ToText());
            CollectionAssert.AreEqual(history.LatestScores(SkillHistory.MaxGames), copy.LatestScores(SkillHistory.MaxGames));
            Assert.AreEqual(1, SkillHistory.FromText("nonsense;1:2;5:20:100;-3:9:x").Count);
            Assert.AreEqual(0, SkillHistory.FromText(null).Count);
        }

        /// <summary>White opens with 3-1, then Black rolls and gives up.</summary>
        private static GameRecord GameEndingWith(int die1, int die2)
        {
            var record = new GameRecord { matchLength = 1, gameNumber = 1, whiteName = "A", blackName = "B" };
            BoardState board = new LocalGame(false).State.Clone();
            board.CurrentTurn = PlayerColor.White;
            BackgammonRules.SetDice(board, 3, 1);
            record.events.Add(GameEvent.Roll(PlayerColor.White, 3, 1));
            foreach (Move move in BackgammonRules.GetAllLegalTurnSequences(board)[0]) record.events.Add(GameEvent.Move(PlayerColor.White, move));
            record.events.Add(GameEvent.Of(GameEventType.EndTurn, PlayerColor.White));
            record.events.Add(GameEvent.Roll(PlayerColor.Black, die1, die2));
            record.events.Add(GameEvent.Of(GameEventType.Resign, PlayerColor.Black));
            return record;
        }

        private static GameReview Review(GameRecord record, IEngine engine, PlayerColor[] players)
        {
            var review = new GameReview(GameTimeline.Create(record), record.ToMatchState(), engine, players);
            while (review.Step()) { }
            Assert.AreEqual(1f, review.Progress);
            return review;
        }

        /// <summary>Plays a game with an engine on both sides, or at random without one.</summary>
        private static GameRecord PlayGame(IEngine engine, Opponent opponent, Random rng, bool cube, int length = 5)
        {
            var match = new MatchState(length);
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
