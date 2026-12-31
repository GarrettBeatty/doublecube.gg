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
        private readonly TurnAnalyzer _analyzer;
        private readonly Random _rng;
        private BoardState _board;
        private MatchState _match;

        public Opponent Opponent { get; }

        public ComputerPlayer(Brain brain, Opponent opponent, Random rng = null)
        {
            Opponent = opponent;
            _rng = rng ?? new Random();
            _analyzer = new TurnAnalyzer(brain, _rng);
        }

        /// <summary>The chosen moves, in order. Empty when the roll can't be played.</summary>
        public List<Move> Moves => _analyzer.Plays[0].Moves;

        /// <summary>For the player on turn: whether to double.</summary>
        public bool OffersDouble { get; private set; }

        /// <summary>For the other player: whether to accept a double.</summary>
        public bool TakesDouble { get; private set; }

        public void StartMoves(BoardState board, MatchState match)
        {
            _match = null;
            _analyzer.StartPlays(board, match, Opponent, Opponent.Depth);
        }

        public void StartCube(BoardState board, MatchState match)
        {
            _board = board;
            _match = match;
            _analyzer.StartPosition(board, match, Opponent.Depth);
        }

        public bool Step()
        {
            if (_analyzer.Step()) return true;
            if (_match != null) DecideCube();
            return false;
        }

        private void DecideCube()
        {
            Chances chances = _analyzer.Position;
            OffersDouble = CubeAdvice.For(_board, _match, Opponent.Feel(chances, _rng)).ShouldDouble;

            // Hope makes a player overrate their own side, so the taker's view has to be turned around.
            Chances asTaker = Opponent.Feel(chances.ForOpponent(), _rng);
            TakesDouble = CubeAdvice.For(_board, _match, asTaker.ForOpponent()).ShouldTake;
            _match = null;
        }
    }
}
