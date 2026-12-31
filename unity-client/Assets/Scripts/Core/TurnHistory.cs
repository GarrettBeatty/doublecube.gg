using System;
using System.Collections.Generic;

namespace OpenBackgammon.Core
{
    /// <summary>
    /// Tracks BoardState snapshots within the current turn so players can undo
    /// individual moves or reset to the start of the turn before confirming.
    /// </summary>
    public class TurnHistory
    {
        private readonly Stack<BoardState> _snapshots = new Stack<BoardState>(8);

        public bool CanUndo => _snapshots.Count > 1;
        public int MoveCount => _snapshots.Count > 0 ? _snapshots.Count - 1 : 0;

        public void BeginTurn(BoardState initialState)
        {
            if (initialState == null) throw new ArgumentNullException(nameof(initialState));
            _snapshots.Clear();
            _snapshots.Push(initialState.Clone());
        }

        public void PushState(BoardState state)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));
            _snapshots.Push(state.Clone());
        }

        public BoardState UndoOne()
        {
            if (!CanUndo)
                return _snapshots.Count > 0 ? _snapshots.Peek().Clone() : null;

            _snapshots.Pop();
            return _snapshots.Peek().Clone();
        }

        public BoardState UndoAll()
        {
            if (_snapshots.Count == 0)
                return null;

            while (_snapshots.Count > 1)
                _snapshots.Pop();

            return _snapshots.Peek().Clone();
        }

        public void Clear()
        {
            _snapshots.Clear();
        }
    }
}
