using System;
using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>
    /// The neural engine at work: judges every play at first sight, then looks further ahead with the best ones.
    /// </summary>
    public sealed class TurnAnalyzer : IAnalyst
    {
        private sealed class Play : RankedPlay
        {
            /// <summary>Which of the generated positions it leads to.</summary>
            public int Result;
        }

        private const int RollCount = 21;

        // Looking ahead rarely rescues a play that seems much worse than the best at first sight.
        private const int FirstCut = 8;
        private const float FirstMargin = 0.16f;
        private const int SecondCut = 4;
        private const float SecondMargin = 0.06f;

        private readonly Evaluator _evaluator;
        private readonly PlayGenerator _plays = new PlayGenerator();
        private readonly PlayGenerator _replies = new PlayGenerator();
        private readonly List<Play> _ranking = new List<Play>();
        private readonly sbyte[] _start = new sbyte[Cells.Length];
        private readonly sbyte[] _position = new sbyte[Cells.Length];

        private BoardState _board;
        private MatchState _match;
        private bool _isRanking;
        private Play _mustKeep;
        private ResultValues _values;
        private int _depth;
        private int _level;
        private int _candidates;
        private int _next;
        private int _roll;
        private Chances _sum;

        public IReadOnlyList<RankedPlay> Plays => _ranking;
        public Chances Position { get; private set; }
        public CubeAdvice Advice => CubeAdvice.For(_board, _match, Position);

        public TurnAnalyzer(Brain brain)
        {
            _evaluator = new Evaluator(brain);
        }

        public void StartPlays(BoardState board, MatchState match, Effort effort, IReadOnlyList<Move> alsoJudge = null)
        {
            Begin(board, match, effort, isRanking: true);
            _level = 0;
            _plays.Generate(_start, 0, board.RemainingDice);
            int mustKeep = alsoJudge == null ? -1 : FindResult(alsoJudge);

            _ranking.Clear();
            _mustKeep = null;
            for (int i = 0; i < _plays.Count; i++)
            {
                Chances chances = _evaluator.Judge(_plays.Results, i * Cells.Length, rollerIsSecond: true).ForOpponent();
                var play = new Play { Result = i, Chances = chances, Score = _values.Score(chances) };
                if (i == mustKeep) _mustKeep = play;
                _ranking.Add(play);
            }
            FinishLevel();
        }

        public void StartPosition(BoardState board, MatchState match, Effort effort)
        {
            Begin(board, match, effort, isRanking: false);
            Position = _evaluator.Judge(_start, 0, false);
        }

        public bool Step()
        {
            return _isRanking ? StepPlays() : StepPosition();
        }

        private void Begin(BoardState board, MatchState match, Effort effort, bool isRanking)
        {
            _board = board.Clone();
            _match = match;
            _isRanking = isRanking;
            _values = CubeAdvice.ValuesFor(board, match, board.CurrentTurn);
            _depth = (int)effort; // rolls to look ahead
            _roll = 0;
            _sum = default;
            Cells.Write(board, board.CurrentTurn, _start);
        }

        /// <summary>Which generated position a list of moves leads to, or -1.</summary>
        private int FindResult(IReadOnlyList<Move> moves)
        {
            BoardState board = _board.Clone();
            foreach (Move move in moves) BackgammonRules.ApplyMove(board, move);
            Cells.Write(board, _board.CurrentTurn, _position);
            for (int i = 0; i < _plays.Count; i++)
            {
                int cell = 0;
                while (cell < Cells.Length && _plays.Results[i * Cells.Length + cell] == _position[cell]) cell++;
                if (cell == Cells.Length) return i;
            }
            return -1;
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
            if (_level == _depth || _ranking.Count < 2) return Complete();

            Play play = _ranking[_next];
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

            play.Score = _values.Score(play.Chances);
            if (++_next < _candidates) return true;

            // Scores from different depths can't be compared, so only the plays just examined stay in the running.
            _ranking.RemoveRange(_candidates, _ranking.Count - _candidates);
            _level++;
            FinishLevel();
            return _level < _depth || Complete();
        }

        private bool Complete()
        {
            _level = _depth;
            foreach (Play play in _ranking)
            {
                if (play.Moves == null) play.Moves = ToMoves(play.Result);
            }
            return false;
        }

        private void FinishLevel()
        {
            _ranking.Sort((a, b) => b.Score.CompareTo(a.Score));
            int most = _level == 0 ? FirstCut : SecondCut;
            float margin = _level == 0 ? FirstMargin : SecondMargin;
            _candidates = 0;
            while (_candidates < _ranking.Count && _candidates < most && _ranking[_candidates].Score >= _ranking[0].Score - margin) _candidates++;

            int kept = _mustKeep == null || _level == _depth ? -1 : _ranking.IndexOf(_mustKeep);
            if (kept >= _candidates)
            {
                _ranking.RemoveAt(kept);
                _ranking.Insert(_candidates++, _mustKeep);
            }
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
