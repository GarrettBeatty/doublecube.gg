using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>
    /// A recorded game laid out as steps to walk through in either direction.
    /// Step 0 is the starting position; step n is the position after event n-1.
    /// </summary>
    public sealed class GameTimeline
    {
        private readonly List<GameEvent> _events;
        private readonly List<BoardState> _states;

        // Steps worth pausing on. Ending a turn isn't one: it plays together with the roll that follows.
        private readonly List<int> _stops = new List<int> { 0 };

        public int StopCount => _stops.Count;

        private GameTimeline(List<GameEvent> events, List<BoardState> states)
        {
            _events = events;
            _states = states;
            for (int i = 0; i < events.Count; i++)
            {
                if (events[i].type != GameEventType.EndTurn) _stops.Add(i + 1);
            }
        }

        /// <summary>Returns null if the recorded events don't describe a legal game.</summary>
        public static GameTimeline Create(GameRecord record)
        {
            List<GameEvent> events = LocalGame.WithoutUndone(record.events);
            BoardState state = LocalGame.CreateStartingState(record.cubeEnabled);
            var states = new List<BoardState>(events.Count + 1) { state.Clone() };
            for (int i = 0; i < events.Count; i++)
            {
                if (!LocalGame.TryApply(state, events[i], isFirst: i == 0)) return null;
                states.Add(state.Clone());
            }
            return new GameTimeline(events, states);
        }

        /// <summary>How many events there are, leaving out the moves that were taken back.</summary>
        public int EventCount => _events.Count;

        public GameEvent EventAt(int index)
        {
            return _events[index];
        }

        /// <summary>The position an event happened in, or the final one for the event after the last. Treat it as read-only.</summary>
        public BoardState StateBefore(int index)
        {
            return _states[index];
        }

        /// <summary>The first stop that shows what an event led to.</summary>
        public int StopAfter(int index)
        {
            int stop = _stops.BinarySearch(index + 1);
            return stop >= 0 ? stop : ~stop;
        }

        /// <summary>The position at a stop. Treat it as read-only.</summary>
        public BoardState StateAt(int stop)
        {
            return _states[_stops[stop]];
        }

        /// <summary>The events that lead from the stop before this one to this one, each with the position it was made in.</summary>
        public IEnumerable<(GameEvent e, BoardState before, BoardState after)> EventsInto(int stop)
        {
            for (int i = _stops[stop - 1]; i < _stops[stop]; i++)
            {
                yield return (_events[i], _states[i], _states[i + 1]);
            }
        }

        /// <summary>The full details of a recorded move, given the position it was made in.</summary>
        public static Move DescribeMove(BoardState before, GameEvent e)
        {
            bool isWhite = e.player == PlayerColor.White;
            bool isBearOff = e.b == (isWhite ? Move.WhiteOff : Move.BlackOff);
            bool isBarEntry = e.a == (isWhite ? Move.WhiteBar : Move.BlackBar);
            bool isHit = !isBearOff && before.CountAt(e.b, e.player.Opponent()) == 1;
            return new Move(e.a, e.b, e.die, isHit, isBearOff, isBarEntry);
        }
    }
}
