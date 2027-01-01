using System;
using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>
    /// Decides for one of the opponents. Start a decision, call <see cref="Step"/> until it returns false,
    /// then read the answer.
    /// </summary>
    public sealed class ComputerPlayer
    {
        /// <summary>How much more than an offer to resign the game has to be worth, where a plain win is worth 1. The engine is never quite certain.</summary>
        private const float WorthPlayingOnFor = 0.05f;

        private readonly IAnalyst _analyst;
        private readonly Random _rng;
        private BoardState _board;
        private MatchState _match;
        private bool _isCube;
        private WinType? _resignType;
        private PlayerColor _me;
        private readonly sbyte[] _cells = new sbyte[Cells.Length];

        public Opponent Opponent { get; }

        public ComputerPlayer(IEngine engine, Opponent opponent, Random rng = null)
        {
            Opponent = opponent;
            _rng = rng ?? new Random();
            _analyst = engine.CreateAnalyst();
        }

        /// <summary>The chosen moves, in order. Empty when the roll can't be played.</summary>
        public List<Move> Moves { get; private set; }

        /// <summary>For the player on turn: whether to double.</summary>
        public bool OffersDouble { get; private set; }

        /// <summary>For the other player: whether to accept a double.</summary>
        public bool TakesDouble { get; private set; }

        /// <summary>Whether to accept an offer to resign.</summary>
        public bool AcceptsResign { get; private set; }

        public void StartMoves(BoardState board, MatchState match)
        {
            Begin(board, match, isCube: false);
            _analyst.StartPlays(board, match, Opponent.Effort);
        }

        public void StartCube(BoardState board, MatchState match)
        {
            Begin(board, match, isCube: true);
            _analyst.StartPosition(board, match, Opponent.Effort);
        }

        /// <param name="me">The player who was offered the game.</param>
        public void StartResign(BoardState board, MatchState match, WinType type, PlayerColor me)
        {
            Begin(board, match, isCube: false);
            _resignType = type;
            _me = me;
            _analyst.StartPosition(board, match, Opponent.Effort);
        }

        public bool Step()
        {
            if (_analyst.Step()) return true;
            if (_board == null) return false;
            if (_resignType.HasValue) DecideResign(_resignType.Value);
            else if (_isCube) DecideCube();
            else DecideMoves();
            _board = null;
            return false;
        }

        private void Begin(BoardState board, MatchState match, bool isCube)
        {
            _board = board.Clone();
            _match = match;
            _isCube = isCube;
            _resignType = null;
        }

        private void DecideMoves()
        {
            IReadOnlyList<RankedPlay> plays = _analyst.Plays;
            float bestScore = float.NegativeInfinity;
            foreach (RankedPlay play in plays)
            {
                if (play.Score < plays[0].Score - Opponent.WorstMistake) continue;
                float score = play.Score + Opponent.Misjudge(CellsAfter(play.Moves), 0, _rng);
                if (score <= bestScore) continue;
                bestScore = score;
                Moves = play.Moves;
            }
        }

        private sbyte[] CellsAfter(List<Move> moves)
        {
            BoardState board = _board.Clone();
            foreach (Move move in moves) BackgammonRules.ApplyMove(board, move);
            Cells.Write(board, _board.CurrentTurn, _cells);
            return _cells;
        }

        /// <summary>Plays on only when that is worth more than what's on offer.</summary>
        private void DecideResign(WinType type)
        {
            Chances mine = _board.CurrentTurn == _me ? _analyst.Position : _analyst.Position.ForOpponent();
            ResultValues values = CubeAdvice.ValuesFor(_board, _match, _me);
            // The engine can be wrong about results as rare as these, but this much is certain.
            if (!CanLoseBackgammon(_board, _me.Opponent())) mine.WinBackgammon = 0f;
            AcceptsResign = values.Score(Chances.Won(Resignation.Factor(type))) >= values.Score(mine) - WorthPlayingOnFor;
        }

        /// <summary>Whether a player has a checker on the bar or in the opponent's home, or could still be hit.</summary>
        private static bool CanLoseBackgammon(BoardState board, PlayerColor loser)
        {
            if (board.GetBarCount(PlayerColor.White) > 0 || board.GetBarCount(PlayerColor.Black) > 0) return true;
            int white = 0, black = 23;
            while (white < 23 && board.CountAt(white, PlayerColor.White) == 0) white++;
            while (black > 0 && board.CountAt(black, PlayerColor.Black) == 0) black--;
            bool canMeet = white < black;
            bool isInWinnersHome = loser == PlayerColor.White ? white < 6 : black > 17;
            return canMeet || isInWinnersHome;
        }

        private void DecideCube()
        {
            Chances chances = _analyst.Position;
            OffersDouble = CubeAdvice.For(_board, _match, Opponent.Feel(chances, _rng)).ShouldDouble;

            // Hope makes a player overrate their own side, so the taker's view has to be turned around.
            Chances asTaker = Opponent.Feel(chances.ForOpponent(), _rng);
            TakesDouble = CubeAdvice.For(_board, _match, asTaker.ForOpponent()).ShouldTake;
        }
    }
}
