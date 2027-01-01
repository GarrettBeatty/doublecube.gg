using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>
    /// A game played on this device. Everything that happens is appended to an event log, and the position
    /// only ever changes by applying an event, so the log alone is enough to save, undo or replay the game.
    /// </summary>
    public sealed class LocalGame
    {
        private readonly List<GameEvent> _events = new List<GameEvent>(256);

        // The position before each move of the current turn
        private readonly Stack<BoardState> _beforeMoves = new Stack<BoardState>();

        public BoardState State { get; private set; }
        public IReadOnlyList<GameEvent> Events => _events;

        public LocalGame(bool cubeEnabled)
        {
            State = CreateStartingState(cubeEnabled);
        }

        /// <summary>Rebuilds a game from its log. Returns null if the events don't describe a legal game.</summary>
        public static LocalGame FromEvents(bool cubeEnabled, IReadOnlyList<GameEvent> events)
        {
            var game = new LocalGame(cubeEnabled);
            for (int i = 0; i < events.Count; i++)
            {
                if (!game.TryAdd(events[i])) return null;
            }
            return game;
        }

        public bool CanUndo => State.Phase == TurnPhase.Moving && _beforeMoves.Count > 0;

        /// <summary>Both players roll one die; the higher one starts and plays those two dice.</summary>
        public void RollOpening(Random rng = null)
        {
            var (white, black, starter) = BackgammonRules.RollOpening(rng);
            Add(GameEvent.Roll(starter, Math.Max(white, black), Math.Min(white, black)));
        }

        public void Roll(Random rng = null)
        {
            var scratch = new BoardState();
            BackgammonRules.RollDice(scratch, rng);
            Add(GameEvent.Roll(State.CurrentTurn, Math.Max(scratch.Dice[0], scratch.Dice[1]), Math.Min(scratch.Dice[0], scratch.Dice[1])));
        }

        public void Play(Move move)
        {
            Add(GameEvent.Move(State.CurrentTurn, move));
        }

        /// <summary>Takes back the last checker move of the current turn.</summary>
        public void Undo()
        {
            Add(GameEvent.Of(GameEventType.Undo, State.CurrentTurn));
        }

        public void EndTurn()
        {
            Add(GameEvent.Of(GameEventType.EndTurn, State.CurrentTurn));
        }

        public void OfferDouble()
        {
            Add(GameEvent.Of(GameEventType.Double, State.CurrentTurn));
        }

        public void RespondDouble(bool accept)
        {
            Add(GameEvent.Of(accept ? GameEventType.Take : GameEventType.Drop, State.CurrentTurn.Opponent()));
        }

        public void Resign(PlayerColor player, WinType type = WinType.Normal)
        {
            Add(new GameEvent { type = GameEventType.Resign, player = player, a = Resignation.Factor(type) });
        }

        private void Add(GameEvent e)
        {
            if (!TryAdd(e)) throw new InvalidOperationException($"Not possible now: {e} (phase {State.Phase}).");
        }

        private bool TryAdd(GameEvent e)
        {
            if (e.type == GameEventType.Undo)
            {
                if (!CanUndo || e.player != State.CurrentTurn) return false;
                State = _beforeMoves.Pop();
                _events.Add(e);
                return true;
            }

            BoardState before = e.type == GameEventType.Move ? State.Clone() : null;
            if (!TryApply(State, e, isFirst: _events.Count == 0)) return false;
            _events.Add(e);
            if (before != null) _beforeMoves.Push(before);
            else _beforeMoves.Clear();
            return true;
        }

        // ------------------------------------------------------------------
        // Applying events
        // ------------------------------------------------------------------

        internal static BoardState CreateStartingState(bool cubeEnabled)
        {
            var state = new BoardState();
            state.ResetStandard();
            state.CubeEnabled = cubeEnabled;
            return state;
        }

        /// <summary>The log as it counts in the end: moves that were taken back are left out.</summary>
        internal static List<GameEvent> WithoutUndone(IReadOnlyList<GameEvent> events)
        {
            var kept = new List<GameEvent>(events.Count);
            for (int i = 0; i < events.Count; i++)
            {
                if (events[i].type != GameEventType.Undo) kept.Add(events[i]);
                else if (kept.Count > 0) kept.RemoveAt(kept.Count - 1);
            }
            return kept;
        }

        /// <summary>Applies any event except an undo. Returns false, changing nothing, when the rules don't allow it.</summary>
        internal static bool TryApply(BoardState state, GameEvent e, bool isFirst)
        {
            if (state.Phase == TurnPhase.GameOver) return false;
            if (isFirst && e.type != GameEventType.Roll) return false;

            bool isMover = e.player == state.CurrentTurn;
            switch (e.type)
            {
                case GameEventType.Roll:
                    if (state.Phase != TurnPhase.WaitingForRoll || !(isMover || isFirst)) return false;
                    if (e.a < 1 || e.a > 6 || e.b < 1 || e.b > 6) return false;
                    state.CurrentTurn = e.player;
                    BackgammonRules.SetDice(state, e.a, e.b);
                    return true;

                case GameEventType.Move:
                    if (state.Phase != TurnPhase.Moving || !isMover) return false;
                    foreach (Move move in BackgammonRules.GetLegalMoves(state))
                    {
                        if (move.From != e.a || move.To != e.b || move.DieUsed != e.die) continue;
                        BackgammonRules.ApplyMove(state, move);
                        return true;
                    }
                    return false;

                case GameEventType.EndTurn:
                    if (state.Phase != TurnPhase.Moving || !isMover) return false;
                    if (BackgammonRules.GetLegalMoves(state).Count > 0) return false;
                    BackgammonRules.EndTurn(state);
                    return true;

                case GameEventType.Double:
                    return isMover && BackgammonRules.OfferDouble(state);

                case GameEventType.Take:
                case GameEventType.Drop:
                    if (state.Phase != TurnPhase.DoubleOffered || isMover) return false;
                    BackgammonRules.RespondDouble(state, e.type == GameEventType.Take);
                    return true;

                case GameEventType.Resign:
                    BackgammonRules.Resign(state, e.player, e.a == 3 ? WinType.Backgammon : e.a == 2 ? WinType.Gammon : WinType.Normal);
                    return true;

                default:
                    return false;
            }
        }
    }
}
