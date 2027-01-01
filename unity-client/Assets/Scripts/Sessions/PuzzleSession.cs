using System;
using System.Collections.Generic;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Services;

namespace DoubleCube.Sessions
{
    /// <summary>One daily puzzle: the player plays a roll, and then sees it next to the best play.</summary>
    public sealed class PuzzleSession : MatchSession
    {
        private readonly Puzzle _puzzle;
        private readonly PuzzleAnswer _earlier;
        private readonly Stack<BoardState> _before = new Stack<BoardState>();
        private readonly List<Move> _moves = new List<Move>();
        private BoardState _state;
        private PuzzleJudge _judge;

        public override GameMode Mode => GameMode.Puzzle;
        public override BoardState State => _state;

        /// <summary>Which day's puzzle it is. It stays this one when midnight passes.</summary>
        public int Number { get; }

        /// <summary>The verdict on the answer, or null before there is one.</summary>
        public ReviewedDecision Result { get; private set; }

        /// <summary>The player checked an answer for the first time. Comes before the verdict is shown.</summary>
        public event Action<PuzzleAnswer> Answered;

        /// <param name="earlier">The player's answer when there is one already, to show it again. Otherwise null.</param>
        public PuzzleSession(Puzzle puzzle, int number, PuzzleAnswer earlier)
        {
            _puzzle = puzzle;
            _earlier = earlier;
            Number = number;
            Match = new MatchState(1);
            _state = puzzle.CreateBoard();
        }

        /// <summary>Call once, after subscribing to the session's events.</summary>
        public void Begin()
        {
            if (_earlier != null) _judge = new PuzzleJudge(_puzzle, _puzzle.ReadPlay(_earlier.Play), EngineHost.ForAdvice);
            Raise(SessionEventType.GameRestored, PlayerColor.White);
            if (_earlier == null) Raise(SessionEventType.Rolled, PlayerColor.White);
        }

        public override string NameOf(PlayerColor color)
        {
            return color == PlayerColor.White ? "You" : "Opponent";
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return color == PlayerColor.White;
        }

        private bool IsOpen => _judge == null && Result == null;
        private bool IsTurnComplete => BackgammonRules.GetLegalMoves(_state).Count == 0;

        public override bool CanAct => base.CanAct && IsOpen && !IsTurnComplete;
        public override bool CanUndo => IsOpen && _moves.Count > 0;

        /// <summary>The whole roll is played, and can be checked.</summary>
        public bool CanCheck => IsOpen && IsTurnComplete;
        public bool IsChecking => _judge != null;

        public override void Play(IReadOnlyList<Move> route)
        {
            if (!IsOpen) return;
            foreach (Move move in route)
            {
                _before.Push(_state.Clone());
                BackgammonRules.ApplyMove(_state, move);
                _moves.Add(move);
            }
            Raise(new SessionEvent { Type = SessionEventType.Moved, Player = PlayerColor.White, Moves = route });
        }

        public override void Undo()
        {
            if (!CanUndo) return;
            _state = _before.Pop();
            _moves.RemoveAt(_moves.Count - 1);
            Raise(SessionEventType.Undone, PlayerColor.White);
        }

        public void StartOver()
        {
            if (!CanUndo) return;
            _before.Clear();
            _moves.Clear();
            _state = _puzzle.CreateBoard();
            Raise(new SessionEvent { Type = SessionEventType.Undone, Player = PlayerColor.White, WholeTurn = true });
        }

        /// <summary>Takes the play on the board as the answer. The verdict follows a moment later.</summary>
        public void Check()
        {
            if (!CanCheck) return;
            _judge = new PuzzleJudge(_puzzle, new List<Move>(_moves), EngineHost.ForAdvice);
            Raise(SessionEventType.Updated, PlayerColor.White);
        }

        public override void Tick(float deltaTime)
        {
            if (_judge == null || EngineHost.WorkForAFrame(_judge.Step)) return;

            Result = _judge.Decision;
            _judge = null;
            if (_earlier != null)
            {
                // What counted on the day still does, even if the engine has changed its mind since.
                Result.Loss = _earlier.Loss;
                if (Result.Verdict == Verdict.Best && Result.Played != null) Result.Best = Result.Played;
            }
            else
            {
                Answered?.Invoke(new PuzzleAnswer { Number = Number, Loss = Result.Loss, Play = Puzzle.WritePlay(Result.Played) });
            }

            // The two plays are drawn on the position they start from.
            _state = _puzzle.CreateBoard();
            Raise(SessionEventType.Jumped, PlayerColor.White);
        }
    }
}
