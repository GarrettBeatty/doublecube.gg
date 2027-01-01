using DoubleCube.Core;

namespace DoubleCube.Sessions
{
    /// <summary>Plays back a recorded game, forwards or backwards, at the viewer's pace.</summary>
    public sealed class ReplaySession : MatchSession
    {
        private const float RollPause = 1.25f;
        private const float MovePause = 0.8f;
        private const float DoublePause = 1.8f;

        private readonly GameRecord _record;
        private readonly GameTimeline _timeline;
        private BoardState _state;
        private float _pause;

        public override GameMode Mode => GameMode.Replay;
        public override BoardState State => _state;

        /// <summary>Which position is on screen, from 0 to <see cref="LastStop"/>.</summary>
        public int Stop { get; private set; }
        public int LastStop => _timeline.StopCount - 1;
        public bool IsPlaying { get; private set; }

        public GameRecord Record => _record;
        public GameTimeline Timeline => _timeline;

        public override string Notice => Stop == LastStop ? DescribeResult() : null;

        private ReplaySession(GameRecord record, GameTimeline timeline)
        {
            _record = record;
            _timeline = timeline;
            _state = timeline.StateAt(0);
            Match = record.ToMatchState();
        }

        /// <summary>Returns null if the recording is damaged.</summary>
        public static ReplaySession Create(GameRecord record)
        {
            GameTimeline timeline = GameTimeline.Create(record);
            return timeline == null ? null : new ReplaySession(record, timeline);
        }

        /// <summary>Call once, after subscribing to the session's events.</summary>
        public void Begin(bool playing = true)
        {
            IsPlaying = playing;
            _pause = MovePause;
            Raise(SessionEventType.GameRestored, State.CurrentTurn);
        }

        public override string NameOf(PlayerColor color)
        {
            return _record.NameOf(color);
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return false;
        }

        public void TogglePlaying()
        {
            IsPlaying = !IsPlaying;
            _pause = 0f;
            if (IsPlaying && Stop == LastStop) ShowStop(0);
            else Raise(SessionEventType.Updated, State.CurrentTurn);
        }

        /// <summary>Goes one step forward or back by hand, which also stops automatic playing.</summary>
        public void Step(int direction)
        {
            IsPlaying = false;
            if (direction > 0) PlayNext();
            else if (Stop > 0) ShowStop(Stop - 1);
        }

        public void JumpTo(int stop)
        {
            IsPlaying = false;
            if (stop != Stop && stop >= 0 && stop <= LastStop) ShowStop(stop);
        }

        public override void Tick(float deltaTime)
        {
            if (!IsPlaying) return;
            _pause -= deltaTime;
            if (_pause <= 0f) PlayNext();
        }

        private void ShowStop(int stop)
        {
            Stop = stop;
            _state = _timeline.StateAt(stop);
            _pause = MovePause;
            Raise(SessionEventType.Jumped, State.CurrentTurn);
        }

        private void PlayNext()
        {
            if (Stop == LastStop) return;
            Stop++;
            if (Stop == LastStop) IsPlaying = false;

            foreach (var (e, before, after) in _timeline.EventsInto(Stop))
            {
                _state = after;
                Announce(e, before);
            }
        }

        private void Announce(GameEvent e, BoardState before)
        {
            string name = NameOf(e.player);
            bool isYou = name == "You";
            switch (e.type)
            {
                case GameEventType.Roll:
                    bool stuck = BackgammonRules.GetLegalMoves(State).Count == 0;
                    _pause = RollPause;
                    Raise(SessionEventType.Rolled, e.player, stuck ? $"{e.a}-{e.b}: No legal moves." : null);
                    break;

                case GameEventType.Move:
                    _pause = MovePause;
                    Raise(new SessionEvent
                    {
                        Type = SessionEventType.Moved,
                        Player = e.player,
                        Moves = new[] { GameTimeline.DescribeMove(before, e) }
                    });
                    break;

                case GameEventType.EndTurn:
                    Raise(SessionEventType.TurnEnded, e.player);
                    break;

                case GameEventType.Double:
                    _pause = DoublePause;
                    Raise(SessionEventType.DoubleOffered, e.player,
                        $"{name} {(isYou ? "offer" : "offers")} to double to {State.DoublingCube * 2}×.");
                    break;

                case GameEventType.Take:
                    _pause = DoublePause;
                    Raise(SessionEventType.DoubleTaken, e.player, $"{name} {(isYou ? "accept" : "accepts")}.");
                    break;

                default:
                    Raise(SessionEventType.Updated, e.player);
                    break;
            }
        }

        private string DescribeResult()
        {
            string matchLoss = _record.DescribeMatchLoss();
            if (matchLoss != null) return matchLoss;
            string name = NameOf(_record.winner);
            string how = _record.events[_record.events.Count - 1].type == GameEventType.Drop ? " by a dropped double"
                       : _record.events[_record.events.Count - 1].type == GameEventType.Resign ? " by resignation"
                       : _record.winType == WinType.Gammon ? " with a gammon"
                       : _record.winType == WinType.Backgammon ? " with a backgammon"
                       : "";
            return $"{name} {(name == "You" ? "win" : "wins")}{how}: {_record.points} point{(_record.points == 1 ? "" : "s")}.";
        }
    }
}
