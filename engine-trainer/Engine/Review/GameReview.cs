using System;
using System.Collections.Generic;
using System.Linq;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    public enum Verdict
    {
        Best,
        Fine,
        Mistake,
        Blunder
    }

    public enum DecisionKind
    {
        /// <summary>How to play a roll.</summary>
        Play,

        /// <summary>Whether to double before rolling.</summary>
        Double,

        /// <summary>Whether to accept a double.</summary>
        Answer
    }

    /// <summary>One choice a player made in a finished game, next to what the engine would have done.</summary>
    public sealed class ReviewedDecision
    {
        public DecisionKind Kind;
        public PlayerColor Player;

        /// <summary>Where in the game's timeline to look at it.</summary>
        public int Stop;

        /// <summary>The position it was made in, with the dice when it was about a play.</summary>
        public BoardState Board;

        /// <summary>Play: the moves made, and the best ones.</summary>
        public List<Move> Played;
        public List<Move> Best;

        /// <summary>Double and Answer: what the player did, and what was right.</summary>
        public bool SaidYes;
        public bool ShouldSayYes;

        /// <summary>What it cost, where 1 is the value of a plain win compared with an even game.</summary>
        public float Loss;

        /// <summary>The chance of winning the match that a loss of 1 stands for, at this score and stake.</summary>
        public float Unit;

        /// <summary>Play: how far the best play stood out from the next one at first sight.</summary>
        public float Lead;

        public Verdict Verdict => VerdictOf(Loss);

        public static Verdict VerdictOf(float loss)
        {
            return loss < 0.01f ? Verdict.Best
                 : loss < 0.04f ? Verdict.Fine
                 : loss < 0.1f ? Verdict.Mistake
                 : Verdict.Blunder;
        }
    }

    /// <summary>How kind the dice were, once, to the player who rolled them.</summary>
    public sealed class ReviewedRoll
    {
        public PlayerColor Player;

        /// <summary>The chance of winning the match it gained or cost, compared with the average roll.</summary>
        public float Luck;
    }

    /// <summary>
    /// Goes through a finished game and judges every real choice the given players had,
    /// and how lucky both sides' rolls were. Call <see cref="Step"/> until it returns false, then read <see cref="Decisions"/>.
    /// </summary>
    public sealed class GameReview
    {
        // A quick look is enough to approve a decision. Anything it finds fault with gets a full one.
        private const float WorthASecondLook = 0.01f;

        private sealed class Question
        {
            public BoardState Board;
            public List<Move> Played;
            public ReviewedDecision Play;
            public ReviewedDecision Double;
            public ReviewedDecision Answer;

            /// <summary>Set when the question is how lucky a roll was: the position with the dice on the table.</summary>
            public BoardState Rolled;
        }

        private readonly MatchState _match;
        private readonly IAnalyst _analyst;
        private readonly List<Question> _questions = new List<Question>();
        private readonly List<ReviewedDecision> _decisions = new List<ReviewedDecision>();
        private readonly List<ReviewedRoll> _rolls = new List<ReviewedRoll>();
        private int _next;
        private bool _isAsked;
        private Effort _effort;

        // What the player on turn could expect before the roll being judged. Null until that's known.
        private float? _expected;

        /// <summary>In the order they were made. Forced plays and doubles that nobody would consider are left out.</summary>
        public IReadOnlyList<ReviewedDecision> Decisions => _decisions;

        /// <summary>
        /// Every roll by either player, except the one that opened the game: it also decided who began.
        /// </summary>
        public IReadOnlyList<ReviewedRoll> Rolls => _rolls;

        public bool IsDone => _next == _questions.Count;
        public float Progress => IsDone ? 1f : _next / (float)_questions.Count;

        /// <param name="match">The match as it stood when the game began.</param>
        public GameReview(GameTimeline timeline, MatchState match, IEngine engine, IReadOnlyCollection<PlayerColor> players)
        {
            _match = match;
            _analyst = engine.CreateAnalyst();
            for (int i = 0; i < timeline.EventCount; i++)
            {
                GameEventType type = timeline.EventAt(i).type;
                if (type == GameEventType.Roll)
                {
                    if (i > 0)
                    {
                        AddDoublingQuestion(timeline, i, players);
                        _questions.Add(new Question { Board = timeline.StateBefore(i), Rolled = timeline.StateBefore(i + 1) });
                    }
                    AddPlayQuestion(timeline, i, players);
                }
                else if (type == GameEventType.Double)
                {
                    AddDoublingQuestion(timeline, i, players);
                }
            }
        }

        /// <summary>The decisions that cost the most, worst first. Only real mistakes count.</summary>
        public List<ReviewedDecision> Costliest(int count)
        {
            return _decisions.Where(d => d.Verdict >= Verdict.Mistake).OrderByDescending(d => d.Loss).Take(count).ToList();
        }

        /// <summary>The best play that stood out the most from the alternatives, or null when there is none.</summary>
        public ReviewedDecision Highlight()
        {
            return _decisions.Where(d => d.Kind == DecisionKind.Play && d.Verdict == Verdict.Best).OrderByDescending(d => d.Lead).FirstOrDefault();
        }

        public int Count(Verdict verdict)
        {
            return _decisions.Count(d => d.Verdict == verdict);
        }

        /// <summary>
        /// How much better a player's dice were than the opponent's, as a chance of winning the match.
        /// It adds up over the game, so it can pass 1 either way.
        /// </summary>
        public float LuckOf(PlayerColor player)
        {
            return _rolls.Sum(r => r.Player == player ? r.Luck : -r.Luck);
        }

        /// <summary>What a player's decisions cost altogether, on the same scale as <see cref="LuckOf"/>.</summary>
        public float CostOf(PlayerColor player)
        {
            return _decisions.Where(d => d.Player == player).Sum(d => d.Loss * d.Unit);
        }

        /// <summary>How well a player decided, whatever the dice did.</summary>
        public SkillResult SkillOf(PlayerColor player)
        {
            List<ReviewedDecision> own = _decisions.Where(d => d.Player == player).ToList();
            return new SkillResult(own.Count, own.Sum(d => d.Loss));
        }

        /// <summary>Does a little work. Returns false once every decision has been judged.</summary>
        public bool Step()
        {
            if (IsDone) return false;
            Question question = _questions[_next];
            if (question.Rolled != null) return StepRoll(question);
            if (!_isAsked)
            {
                _isAsked = true;
                _effort = question.Play != null ? Effort.Glance : Effort.Quick;
                Ask(question);
                return true;
            }
            if (_analyst.Step()) return true;

            bool isSettled = question.Play != null ? JudgePlay(question) : JudgeCube(question);
            if (!isSettled)
            {
                _effort++;
                Ask(question);
                return true;
            }
            _isAsked = false;
            _next++;
            return !IsDone;
        }

        // ------------------------------------------------------------------
        // Finding the decisions
        // ------------------------------------------------------------------

        private void AddPlayQuestion(GameTimeline timeline, int roll, IReadOnlyCollection<PlayerColor> players)
        {
            PlayerColor player = timeline.EventAt(roll).player;
            if (!players.Contains(player)) return;

            var moves = new List<Move>(4);
            int next = roll + 1;
            for (; next < timeline.EventCount && timeline.EventAt(next).type == GameEventType.Move; next++)
            {
                moves.Add(GameTimeline.DescribeMove(timeline.StateBefore(next), timeline.EventAt(next)));
            }

            // Someone who resigned halfway through a turn never finished the decision.
            bool isFinished = next == timeline.EventCount || timeline.EventAt(next).type == GameEventType.EndTurn;
            if (moves.Count == 0 || !isFinished) return;

            BoardState board = timeline.StateBefore(roll + 1);
            _questions.Add(new Question
            {
                Board = board,
                Played = moves,
                Play = new ReviewedDecision
                {
                    Kind = DecisionKind.Play,
                    Player = player,
                    Stop = timeline.StopAfter(roll),
                    Board = board,
                    Played = moves
                }
            });
        }

        /// <param name="index">The roll or double that a turn began with.</param>
        private void AddDoublingQuestion(GameTimeline timeline, int index, IReadOnlyCollection<PlayerColor> players)
        {
            BoardState board = timeline.StateBefore(index);
            PlayerColor player = timeline.EventAt(index).player;
            bool isDouble = timeline.EventAt(index).type == GameEventType.Double;
            if (!BackgammonRules.CanOfferDouble(board, player)) return;

            var question = new Question { Board = board };
            if (players.Contains(player))
            {
                question.Double = new ReviewedDecision
                {
                    Kind = DecisionKind.Double,
                    Player = player,
                    // The position before a roll is only on screen at the end of the turn before it.
                    Stop = isDouble ? timeline.StopAfter(index) : timeline.StopAfter(index) - 1,
                    Board = board,
                    SaidYes = isDouble
                };
            }
            if (isDouble && index + 1 < timeline.EventCount && players.Contains(player.Opponent()))
            {
                GameEventType answer = timeline.EventAt(index + 1).type;
                if (answer == GameEventType.Take || answer == GameEventType.Drop)
                {
                    question.Answer = new ReviewedDecision
                    {
                        Kind = DecisionKind.Answer,
                        Player = player.Opponent(),
                        Stop = timeline.StopAfter(index),
                        Board = board,
                        SaidYes = answer == GameEventType.Take
                    };
                }
            }
            if (question.Double != null || question.Answer != null) _questions.Add(question);
        }

        // ------------------------------------------------------------------
        // Judging them
        // ------------------------------------------------------------------

        /// <summary>
        /// Compares the best play of a roll with the average over all 21 rolls. Both are judged at first sight,
        /// one roll ahead, so that luck evens out exactly.
        /// </summary>
        private bool StepRoll(Question question)
        {
            if (!_isAsked)
            {
                _isAsked = true;
                _expected = null;
                _analyst.StartPosition(question.Board, _match, Effort.Quick);
                return true;
            }
            if (_analyst.Step()) return true;

            PlayerColor player = question.Board.CurrentTurn;
            if (_expected == null)
            {
                _expected = CubeAdvice.ValuesFor(question.Board, _match, player).Score(_analyst.Position);
                _analyst.StartPlays(question.Rolled, _match, Effort.Glance);
                return true;
            }

            float gain = _analyst.Plays[0].Score - _expected.Value;
            _rolls.Add(new ReviewedRoll { Player = player, Luck = gain * CubeAdvice.ScoreUnitFor(question.Board, _match, player) });
            _isAsked = false;
            _next++;
            return !IsDone;
        }

        private void Ask(Question question)
        {
            if (question.Play != null) _analyst.StartPlays(question.Board, _match, _effort, question.Played);
            else _analyst.StartPosition(question.Board, _match, _effort);
        }

        /// <summary>Returns false when a closer look is needed.</summary>
        private bool JudgePlay(Question question)
        {
            IReadOnlyList<RankedPlay> plays = _analyst.Plays;
            ReviewedDecision decision = question.Play;
            if (_effort == Effort.Glance)
            {
                if (plays.Count < 2) return true; // There was nothing to choose.
                decision.Lead = plays[0].Score - plays[1].Score;
                return false;
            }

            BoardState result = After(question.Board, question.Played);
            RankedPlay played = plays.FirstOrDefault(p => IsSamePosition(After(question.Board, p.Moves), result));
            if (played == null) return true;

            decision.Loss = Math.Max(0f, plays[0].Score - played.Score);
            decision.Unit = CubeAdvice.ScoreUnitFor(question.Board, _match, decision.Player);
            decision.Best = decision.Loss > 0f ? plays[0].Moves : question.Played;
            if (decision.Loss >= WorthASecondLook && _effort < Effort.Full) return false;
            _decisions.Add(decision);
            return true;
        }

        private bool JudgeCube(Question question)
        {
            CubeAdvice advice = _analyst.Advice;
            float doubled = Math.Min(advice.DoubleTake, advice.DoubleDrop);
            if (question.Double != null)
            {
                ReviewedDecision decision = question.Double;
                decision.ShouldSayYes = advice.ShouldDouble;
                decision.Loss = LossOf(decision, doubled - advice.NoDouble, advice.ScoreUnit);
                decision.Unit = advice.ScoreUnit;
            }
            if (question.Answer != null)
            {
                ReviewedDecision decision = question.Answer;
                decision.ShouldSayYes = advice.ShouldTake;
                decision.Loss = LossOf(decision, advice.DoubleDrop - advice.DoubleTake, advice.ScoreUnit);
                decision.Unit = advice.ScoreUnit;
            }

            bool isDoubtful = IsDoubtful(question.Double) || IsDoubtful(question.Answer);
            if (isDoubtful && _effort < Effort.Full) return false;

            // Rolling on when doubling was out of the question isn't much of a decision.
            if (question.Double != null && (question.Double.SaidYes || question.Double.ShouldSayYes)) _decisions.Add(question.Double);
            if (question.Answer != null) _decisions.Add(question.Answer);
            return true;
        }

        private static float LossOf(ReviewedDecision decision, float gainOfYes, float unit)
        {
            return decision.SaidYes == decision.ShouldSayYes ? 0f : Math.Abs(gainOfYes) / unit;
        }

        private static bool IsDoubtful(ReviewedDecision decision)
        {
            return decision != null && decision.Loss >= WorthASecondLook;
        }

        internal static BoardState After(BoardState board, List<Move> moves)
        {
            BoardState after = board.Clone();
            foreach (Move move in moves) BackgammonRules.ApplyMove(after, move);
            return after;
        }

        internal static bool IsSamePosition(BoardState a, BoardState b)
        {
            return a.WhiteBar == b.WhiteBar && a.BlackBar == b.BlackBar
                   && a.WhiteOff == b.WhiteOff && a.BlackOff == b.BlackOff
                   && a.Points.SequenceEqual(b.Points);
        }
    }
}
