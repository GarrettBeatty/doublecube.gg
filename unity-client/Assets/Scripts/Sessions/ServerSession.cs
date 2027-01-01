using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;

namespace DoubleCube.Sessions
{
    /// <summary>
    /// A match that runs on the server, whether it is played or watched from here. The server decides everything:
    /// the state changes when the server says so.
    /// </summary>
    public abstract class ServerSession : MatchSession
    {
        protected readonly BackgammonNetClient Net;
        private readonly BoardState _state = new BoardState();
        private bool _resultAnnounced;

        public string RoomCode { get; }
        public override BoardState State => _state;
        public override MatchClock Clock => Net.Clock;

        public override string Notice
        {
            get
            {
                if (ResignOffer.HasValue && !MustAnswerResign) return $"{DescribeResignOffer(ResignOffer.Value)} Waiting for an answer...";
                float? nextGame = State.Phase == TurnPhase.GameOver ? Clock?.NextGameIn(Time.realtimeSinceStartup) : null;
                return nextGame.HasValue ? $"The next game starts in {MatchClock.Format(MatchClock.WholeSeconds(nextGame.Value))}." : null;
            }
        }

        /// <summary>The end of the link to the game that decided the match, or null when there is none.</summary>
        public string LastGamePath => State.Phase == TurnPhase.GameOver && Match.IsOver && Net.LastGameNumber > 0 ? $"{RoomCode}/{Net.LastGameNumber}" : null;

        /// <summary>How the match was cut off, or null while it can go on. For when nobody was listening at the time.</summary>
        public SessionEvent Ending { get; private set; }

        /// <summary>How many others are watching.</summary>
        public abstract int OtherWatchers { get; }

        protected ServerSession(BackgammonNetClient net)
        {
            Net = net;
            RoomCode = net.RoomCode;
            Net.OnStateUpdated += HandleStateUpdated;
            Net.OnDoubleOffered += HandleDoubleOffered;
            Net.OnGameOver += HandleGameOver;
            Net.OnConnectionLost += HandleConnectionLost;
            Net.OnReconnectFailed += HandleReconnectFailed;
            Net.OnMatchClosed += HandleMatchClosed;
            Net.OnServerError += HandleServerError;
            Net.OnWatchersChanged += HandleWatchersChanged;
            Net.OnChat += HandleChat;
        }

        public override void Close()
        {
            Net.OnStateUpdated -= HandleStateUpdated;
            Net.OnDoubleOffered -= HandleDoubleOffered;
            Net.OnGameOver -= HandleGameOver;
            Net.OnConnectionLost -= HandleConnectionLost;
            Net.OnReconnectFailed -= HandleReconnectFailed;
            Net.OnMatchClosed -= HandleMatchClosed;
            Net.OnServerError -= HandleServerError;
            Net.OnWatchersChanged -= HandleWatchersChanged;
            Net.OnChat -= HandleChat;
        }

        protected abstract string DescribeDoubleOffer(PlayerColor by, int newValue);
        /// <param name="winner">Set when a player lost the match by leaving it.</param>
        protected abstract string DescribeClosing(bool playerLeft, PlayerColor? winner);

        // ------------------------------------------------------------------
        // Messages from the server
        // ------------------------------------------------------------------

        protected void ShowNewGame(SerializedBoardState serialized, SerializedMatchState match, string message)
        {
            Load(serialized, match);
            _resultAnnounced = false;
            if (Match.GameNumber == 1) MoveCount = 0;
            Raise(SessionEventType.GameStarted, _state.CurrentTurn, message);
            AnnounceOpenOffers();
        }

        /// <summary>Picks a match up exactly where the server has it.</summary>
        protected void ShowCurrentGame(SerializedBoardState serialized, SerializedMatchState match, string message)
        {
            Load(serialized, match);
            // When the game is already over, the result follows in its own message.
            bool isOver = _state.Phase == TurnPhase.GameOver;
            if (!isOver) _resultAnnounced = false;
            Raise(SessionEventType.GameRestored, _state.CurrentTurn, isOver ? null : message);
            AnnounceOpenOffers();
        }

        /// <summary>An offer that was made before getting here is still waiting for its answer.</summary>
        private void AnnounceOpenOffers()
        {
            if (ResignOffer.HasValue) Raise(SessionEventType.ResignOffered, ResignOffer.Value.By);
            if (_state.Phase == TurnPhase.DoubleOffered) HandleDoubleOffered(_state.CurrentTurn, _state.DoublingCube * 2);
        }

        private void Load(SerializedBoardState serialized, SerializedMatchState match)
        {
            Match = match.ToMatchState();
            MatchLoss = null;
            serialized.ApplyTo(_state);
            ResignOffer = serialized.GetResignOffer();
            _state.PutHighDieFirst();
        }

        private void HandleStateUpdated(SerializedBoardState serialized, string lastEvent, SerializedMove move)
        {
            if (serialized == null) return;

            // Events are named after who did what, for example "white_moved".
            string[] parts = (lastEvent ?? "").Split(new[] { '_' }, 2);
            PlayerColor actor = parts[0] == "white" ? PlayerColor.White
                              : parts[0] == "black" ? PlayerColor.Black
                              : _state.CurrentTurn;
            string action = parts.Length == 2 ? parts[1] : "";

            Move? made = action == "moved" ? DescribeMove(actor, move) : (Move?)null;

            int leftDie = _state.Dice[0];
            serialized.ApplyTo(_state);
            ResignOffer = serialized.GetResignOffer();
            // The server doesn't know about the dice order on screen, so keep it steady here.
            if (action == "rolled" || action == "rolled_no_moves") _state.PutHighDieFirst();
            else if (_state.Dice[0] != leftDie && _state.Dice[1] == leftDie) _state.SwapDice();

            bool byOther = !IsLocalPlayer(actor);
            switch (action)
            {
                case "moved":
                    MoveCount++;
                    Raise(new SessionEvent { Type = SessionEventType.Moved, Player = actor, Moves = new[] { made.Value } });
                    break;
                case "rolled":
                    Raise(SessionEventType.Rolled, actor);
                    break;
                case "rolled_no_moves":
                    Raise(SessionEventType.Rolled, actor, $"{NameOf(actor)} rolled {_state.Dice[0]}-{_state.Dice[1]}: no legal moves.");
                    break;
                case "undid_turn":
                    Raise(new SessionEvent { Type = SessionEventType.Undone, Player = actor, WholeTurn = true });
                    break;
                case "ended_turn":
                    Raise(SessionEventType.TurnEnded, actor);
                    break;
                case "accepted_double":
                    Raise(SessionEventType.DoubleTaken, actor, $"{NameOf(actor)} accepted. The cube is now at {_state.DoublingCube}×.");
                    break;
                case "offered_resignation":
                    Raise(SessionEventType.ResignOffered, actor);
                    break;
                case "refused_resignation":
                    Raise(SessionEventType.ResignRefused, actor, byOther ? $"{NameOf(actor)} refuses, and plays on." : null);
                    break;
                case "withdrew_resignation":
                    Raise(SessionEventType.ResignRefused, actor, $"{NameOf(actor)} took the offer to resign back.");
                    break;
                case "ready_for_next_game":
                    Raise(SessionEventType.Updated, actor, byOther ? $"{NameOf(actor)} is ready for the next game." : null);
                    break;
                case "requested_rematch":
                    Raise(SessionEventType.Updated, actor, byOther ? $"{NameOf(actor)} wants a rematch." : null);
                    break;
                default:
                    Raise(SessionEventType.Updated, actor);
                    break;
            }
        }

        private Move DescribeMove(PlayerColor actor, SerializedMove move)
        {
            return GameTimeline.DescribeMove(_state, new GameEvent
            {
                type = GameEventType.Move,
                player = actor,
                a = move.from,
                b = move.to,
                die = Mathf.Abs(move.to - move.from)
            });
        }

        private string DescribeResignOffer(ResignOffer offer)
        {
            string what = offer.Type == WinType.Normal ? "a single game" : $"a {offer.Type.ToString().ToLowerInvariant()}";
            return $"{NameOf(offer.By)} {(IsLocalPlayer(offer.By) ? "offer" : "offers")} to lose {what}.";
        }

        private void HandleDoubleOffered(PlayerColor by, int newValue)
        {
            Raise(SessionEventType.DoubleOffered, by, DescribeDoubleOffer(by, newValue));
        }

        private void HandleGameOver(PlayerColor winner, string winType, int points, bool ranOutOfTime, SerializedBoardState serialized, SerializedMatchState match)
        {
            serialized?.ApplyTo(_state);
            ResignOffer = null;
            WinType type = NetProtocol.ParseWinType(winType);
            if (type == WinType.None) type = WinType.Normal;
            _state.Winner = new WinInfo(winner, type, Mathf.Max(1, points));
            _state.Phase = TurnPhase.GameOver;
            Match = match.ToMatchState();
            MatchLoss = ranOutOfTime ? $"{NameOf(winner.Opponent())} ran out of time, which loses the match." : null;

            // Sent again after a reconnect; don't celebrate twice.
            bool repeated = _resultAnnounced;
            _resultAnnounced = true;
            Raise(new SessionEvent { Type = SessionEventType.GameOver, Player = winner, Repeated = repeated });
        }

        private void HandleChat(PlayerColor by, string phrase)
        {
            string text = QuickChat.TextOf(phrase);
            if (text != null) Raise(SessionEventType.ChatReceived, by, text);
        }

        private void HandleWatchersChanged()
        {
            Raise(SessionEventType.WatchersChanged, NearSide);
        }

        // ------------------------------------------------------------------
        // Connection
        // ------------------------------------------------------------------

        /// <summary>Our own connection dropped. The network client is already trying to get it back.</summary>
        private void HandleConnectionLost()
        {
            Raise(SessionEventType.ConnectionLost, NearSide);
        }

        private void HandleReconnectFailed(string reason)
        {
            RaiseEnding(new SessionEvent { Type = SessionEventType.MatchAborted, Player = NearSide, Message = reason });
        }

        private void HandleMatchClosed(bool playerLeft, PlayerColor? winner)
        {
            RaiseEnding(new SessionEvent
            {
                Type = SessionEventType.MatchAborted,
                Player = winner ?? NearSide.Opponent(),
                IsMatchWon = winner.HasValue,
                Message = DescribeClosing(playerLeft, winner)
            });
        }

        private void RaiseEnding(SessionEvent e)
        {
            Ending = e;
            Raise(e);
        }

        private void HandleServerError(string code, string message)
        {
            Raise(SessionEventType.Refused, NearSide, $"Server: {message}");
        }
    }
}
