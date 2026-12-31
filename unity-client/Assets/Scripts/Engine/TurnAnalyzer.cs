using System;
using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>One way to play a roll, and what it leads to.</summary>
    public sealed class RankedPlay
    {
        public List<Move> Moves;
        public Chances Chances;

        /// <summary>How good it is in points at the current match score. Differences between plays are what matters.</summary>
        public float Score;

        internal int Result;
        internal float Misjudgement;
    }

    /// <summary>
    /// Works out how good each play is, or how a position stands before the roll. The work comes in small
    /// steps, so a game can spread it over several frames: start something, then call <see cref="Step"/>
    /// until it returns false.
    /// </summary>
    public sealed class TurnAnalyzer
    {
        private const int RollCount = 21;

        // Looking ahead rarely rescues a play that seems much worse than the best at first sight.
        private const int FirstCut = 8;
        private const float FirstMargin = 0.16f;
        private const int SecondCut = 4;
        private const float SecondMargin = 0.06f;

        private readonly Evaluator _evaluator;
        private readonly PlayGenerator _plays = new PlayGenerator();
        private readonly PlayGenerator _replies = new PlayGenerator();
        private readonly Random _rng;
        private readonly sbyte[] _start = new sbyte[Cells.Length];
        private readonly sbyte[] _position = new sbyte[Cells.Length];

        private BoardState _board;
        private ResultValues _values;
        private int _depth;
        private int _level;
        private int _candidates;
        private int _next;
        private int _roll;
        private Chances _sum;

        /// <summary>Every different play, best first once the work is done.</summary>
        public List<RankedPlay> Plays { get; } = new List<RankedPlay>();

        /// <summary>The chances of the player about to roll, after <see cref="StartPosition"/>.</summary>
        public Chances Position { get; private set; }

        public TurnAnalyzer(Brain brain, Random rng = null)
        {
            _evaluator = new Evaluator(brain);
            _rng = rng ?? new Random();
        }

        /// <summary>Ranks the ways to play the dice that are left.</summary>
        /// <param name="opponent">Whose judgement to use. The Professor's is the engine's own.</param>
        /// <param name="depth">How many rolls to look ahead: 0, 1 or 2.</param>
        public void StartPlays(BoardState board, MatchState match, Opponent opponent, int depth)
        {
            _board = board.Clone();
            _values = CubeAdvice.ValuesFor(board, match, board.CurrentTurn);
            _depth = depth;
            _level = 0;
            Cells.Write(board, board.CurrentTurn, _start);
            _plays.Generate(_start, 0, board.RemainingDice);

            Plays.Clear();
            float best = float.NegativeInfinity;
            for (int i = 0; i < _plays.Count; i++)
            {
                Chances chances = _evaluator.Judge(_plays.Results, i * Cells.Length, rollerIsSecond: true).ForOpponent();
                float score = _values.Score(chances);
                best = Math.Max(best, score);
                Plays.Add(new RankedPlay { Result = i, Chances = chances, Score = score });
            }

            Plays.RemoveAll(play => play.Score < best - opponent.WorstMistake);
            foreach (RankedPlay play in Plays)
            {
                play.Misjudgement = opponent.Misjudge(_plays.Results, play.Result * Cells.Length, _rng);
                play.Score += play.Misjudgement;
            }
            FinishLevel();
        }

        /// <summary>Works out how the player about to roll stands.</summary>
        public void StartPosition(BoardState board, MatchState match, int depth)
        {
            _board = null;
            _values = CubeAdvice.ValuesFor(board, match, board.CurrentTurn);
            _depth = depth;
            _roll = 0;
            _sum = default;
            Cells.Write(board, board.CurrentTurn, _start);
            Position = _evaluator.Judge(_start, 0, false);
        }

        /// <summary>Does a little more work: a few thousandths of a second. Returns false when there's none left.</summary>
        public bool Step()
        {
            return _board == null ? StepPosition() : StepPlays();
        }

        public void Finish()
        {
            while (Step()) { }
        }

        private bool StepPosition()
        {
            if (_depth == 0) return false;
            if (_depth == 1)
            {
                Position = _evaluator.LookAhead(_start, 0, false, _values);
                _depth = 0;
                return false;
            }

            AddDeepRoll(_start, 0, false, _values);
            if (_roll < RollCount) return true;
            Position = _sum;
            _depth = 0;
            return false;
        }

        private bool StepPlays()
        {
            if (_level == _depth || Plays.Count < 2) return Complete();

            RankedPlay play = Plays[_next];
            int start = play.Result * Cells.Length;
            if (_level == 0)
            {
                play.Chances = _evaluator.LookAhead(_plays.Results, start, true, _values.ForOpponent()).ForOpponent();
            }
            else
            {
                AddDeepRoll(_plays.Results, start, true, _values.ForOpponent());
                if (_roll < RollCount) return true;
                play.Chances = _sum.ForOpponent();
                _roll = 0;
                _sum = default;
            }

            play.Score = _values.Score(play.Chances) + play.Misjudgement;
            if (++_next < _candidates) return true;

            // Scores from different depths can't be compared, so only the plays just examined stay in the running.
            Plays.RemoveRange(_candidates, Plays.Count - _candidates);
            _level++;
            FinishLevel();
            return _level < _depth || Complete();
        }

        private bool Complete()
        {
            _level = _depth;
            foreach (RankedPlay play in Plays)
            {
                if (play.Moves == null) play.Moves = ToMoves(play.Result);
            }
            return false;
        }

        private void FinishLevel()
        {
            Plays.Sort((a, b) => b.Score.CompareTo(a.Score));
            int most = _level == 0 ? FirstCut : SecondCut;
            float margin = _level == 0 ? FirstMargin : SecondMargin;
            _candidates = 0;
            while (_candidates < Plays.Count && _candidates < most && Plays[_candidates].Score >= Plays[0].Score - margin) _candidates++;
            _next = 0;
            _roll = 0;
            _sum = default;
        }

        /// <summary>Handles one more of the 21 rolls: finds the roller's best play, then looks ahead from there.</summary>
        private void AddDeepRoll(sbyte[] cells, int start, bool rollerIsSecond, in ResultValues rollerValues)
        {
            int roller = rollerIsSecond ? start + Cells.Side : start;
            int other = rollerIsSecond ? start : start + Cells.Side;
            if (cells[other + Cells.Off] == 15)
            {
                _sum = _evaluator.Judge(cells, start, rollerIsSecond);
                _roll = RollCount;
                return;
            }

            Buffer.BlockCopy(cells, roller, _position, 0, Cells.Side);
            Buffer.BlockCopy(cells, other, _position, Cells.Side, Cells.Side);

            int index = _roll++;
            int die1 = 1;
            while (index >= 7 - die1) index -= 7 - die1++;
            int die2 = die1 + index;

            _replies.Generate(_position, 0, die1, die2);
            _evaluator.FindBest(_replies, rollerValues, out int best);
            Chances after = _evaluator.LookAhead(_replies.Results, best * Cells.Length, true, rollerValues.ForOpponent()).ForOpponent();
            _sum.Add(after, (die1 == die2 ? 1f : 2f) / 36f);
        }

        private List<Move> ToMoves(int result)
        {
            var moves = new List<Move>(4);
            PlayerColor player = _board.CurrentTurn;
            BoardState board = _board.Clone();
            for (int i = 0; i < _plays.StepCount(result); i++)
            {
                (int from, int die) = _plays.StepAt(result, i);
                int to = Math.Max(Cells.Off, from - die);
                int target = Cells.ToPoint(to, player);
                bool isHit = to > Cells.Off && board.CountAt(target, player.Opponent()) == 1;
                var move = new Move(Cells.ToPoint(from, player), target, die, isHit, isBearOff: to == Cells.Off, isBarEntry: from == Cells.Bar);
                BackgammonRules.ApplyMove(board, move);
                moves.Add(move);
            }
            return moves;
        }
    }
}
