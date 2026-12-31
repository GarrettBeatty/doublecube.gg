using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;

namespace DoubleCube.Sessions
{
    /// <summary>
    /// A match against someone on another device. The server decides everything:
    /// actions are only requests, and the state changes when the server says so.
    /// </summary>
    public sealed class OnlineSession : MatchSession
    {
        private readonly BackgammonNetClient _net;
        private readonly BoardState _state = new BoardState();
        private string _opponentName = "Opponent";

        // Short interruptions aren't worth mentioning.
        private const float AwayNoticeDelay = 6f;
        private float _opponentAwayTime;
        private bool _resultAnnounced;

        public string RoomCode { get; }

        public override GameMode Mode => GameMode.OnlineMultiplayer;
        public override BoardState State => _state;
        public override bool CanAct => _net.IsConnected && base.CanAct;
        public override bool CanUndo => _state.RemainingDice.Count < (_state.Dice[0] == _state.Dice[1] ? 4 : 2);
        public override PlayerColor NearSide => _net.LocalColor;
        public override PlayerColor Resigner => _net.LocalColor;

        public override string Notice => IsOpponentAway
            ? $"{_opponentName} isn't here right now. The match is saved, so you can come back later."
            : null;

        public override string ReconnectingMessage => _net.IsReconnecting
            ? "Reconnecting...\nYour match is saved, so you can also come back later."
            : null;

        private bool IsOpponentAway => _opponentAwayTime >= AwayNoticeDelay && !Match.IsOver;

        public OnlineSession(BackgammonNetClient net)
        {
            _net = net;
            RoomCode = net.RoomCode;
            _net.OnStateUpdated += HandleStateUpdated;
            _net.OnDoubleOffered += HandleDoubleOffered;
            _net.OnGameOver += HandleGameOver;
            _net.OnConnectionLost += HandleConnectionLost;
            _net.OnReconnectFailed += HandleReconnectFailed;
            _net.OnMatchClosed += HandleMatchClosed;
            _net.OnServerError += HandleServerError;
        }

        public override void Close()
        {
            _net.OnStateUpdated -= HandleStateUpdated;
            _net.OnDoubleOffered -= HandleDoubleOffered;
            _net.OnGameOver -= HandleGameOver;
            _net.OnConnectionLost -= HandleConnectionLost;
            _net.OnReconnectFailed -= HandleReconnectFailed;
            _net.OnMatchClosed -= HandleMatchClosed;
            _net.OnServerError -= HandleServerError;

            // The match stays open for later, unless there's nothing left to play.
            if (Match != null && Match.IsOver) _net.Leave();
            else _net.Disconnect();
        }

        /// <summary>Ends the match for both players. The session still has to be closed.</summary>
        public void GiveUp() => _net.Leave();

        public override string NameOf(PlayerColor color)
        {
            return IsLocalPlayer(color) ? "You" : _opponentName;
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return color == _net.LocalColor;
        }

        // ------------------------------------------------------------------
        // Actions
        // ------------------------------------------------------------------

        public override void Roll() => _net.SendRollDice();
        public override void Undo() => _net.SendUndoTurn();
        public override void EndTurn() => _net.SendEndTurn();
        public override void OfferDouble() => _net.SendOfferDouble();
        public override void RespondDouble(bool accept) => _net.SendRespondDouble(accept);
        public override void Resign() => _net.SendResign();

        public override void Play(IReadOnlyList<Move> route)
        {
            for (int i = 0; i < route.Count; i++)
            {
                _net.SendMove(route[i].From, route[i].To);
            }
        }

        public override void Continue()
        {
            if (Match.IsOver) _net.SendRematch();
            else _net.SendNextGame();
            Raise(SessionEventType.Updated, _net.LocalColor, $"Waiting for {_opponentName}...");
        }

        public override void Tick(float deltaTime)
        {
            if (!_net.IsConnected || _net.OpponentIsHere)
            {
                bool wasAway = _net.OpponentIsHere && IsOpponentAway;
                _opponentAwayTime = 0f;
                if (wasAway) Raise(SessionEventType.Updated, _net.LocalColor.Opponent(), $"{_opponentName} is here.");
                return;
            }
            _opponentAwayTime += deltaTime;
        }

        // ------------------------------------------------------------------
        // Messages from the server
        // ------------------------------------------------------------------

        public void StartGame(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            Load(opponentName, serialized, match);
            _resultAnnounced = false;

            string message;
            if (Match.GameNumber == 1)
            {
                MoveCount = 0;
                string color = _net.LocalColor == PlayerColor.White ? "White (light checkers)" : "Black (dark checkers)";
                message = $"{Match.Length}-point match vs {_opponentName} started! You are {color}.";
            }
            else
            {
                string crawford = Match.IsCrawfordGame ? " Crawford game, no doubling." : "";
                message = $"Game {Match.GameNumber} vs {_opponentName}.{crawford}";
            }
            Raise(SessionEventType.GameStarted, _state.CurrentTurn, message);
            AnnounceOpenDouble();
        }

        /// <summary>Picks an interrupted match back up exactly where the server has it.</summary>
        public void RestoreGame(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            Load(opponentName, serialized, match);
            // When the game is already over, the result follows in its own message.
            bool isOver = _state.Phase == TurnPhase.GameOver;
            if (!isOver) _resultAnnounced = false;
            Raise(SessionEventType.GameRestored, _state.CurrentTurn, isOver ? null : "You're back in the match.");
            AnnounceOpenDouble();
        }

        /// <summary>A double that was offered while the player was away still needs its answer.</summary>
        private void AnnounceOpenDouble()
        {
            if (_state.Phase == TurnPhase.DoubleOffered) HandleDoubleOffered(_state.CurrentTurn, _state.DoublingCube * 2);
        }

        private void Load(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            _opponentName = string.IsNullOrEmpty(opponentName) ? "Opponent" : opponentName;
            _opponentAwayTime = 0f;
            Match = match.ToMatchState();
            serialized.ApplyTo(_state);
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
            // The server doesn't know about the dice order on screen, so keep it steady here.
            if (action == "rolled" || action == "rolled_no_moves") _state.PutHighDieFirst();
            else if (_state.Dice[0] != leftDie && _state.Dice[1] == leftDie) _state.SwapDice();

            bool byOpponent = !IsLocalPlayer(actor);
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
                case "ready_for_next_game":
                    Raise(SessionEventType.Updated, actor, byOpponent ? $"{_opponentName} is ready for the next game." : null);
                    break;
                case "requested_rematch":
                    Raise(SessionEventType.Updated, actor, byOpponent ? $"{_opponentName} wants a rematch." : null);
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

        private void HandleDoubleOffered(PlayerColor by, int newValue)
        {
            Raise(SessionEventType.DoubleOffered, by,
                IsLocalPlayer(by) ? $"Offered double to {newValue}x. Waiting for {_opponentName}..." : null);
        }

        private void HandleGameOver(PlayerColor winner, string winType, int points, SerializedBoardState serialized, SerializedMatchState match)
        {
            serialized?.ApplyTo(_state);
            WinType type = NetProtocol.ParseWinType(winType);
            if (type == WinType.None) type = WinType.Normal;
            _state.Winner = new WinInfo(winner, type, Mathf.Max(1, points));
            _state.Phase = TurnPhase.GameOver;
            Match = match.ToMatchState();

            // Sent again after a reconnect; don't celebrate twice.
            bool repeated = _resultAnnounced;
            _resultAnnounced = true;
            Raise(new SessionEvent { Type = SessionEventType.GameOver, Player = winner, Repeated = repeated });
        }

        // ------------------------------------------------------------------
        // Connection
        // ------------------------------------------------------------------

        /// <summary>Our own connection dropped. The network client is already trying to get it back.</summary>
        private void HandleConnectionLost()
        {
            Raise(SessionEventType.ConnectionLost, _net.LocalColor);
        }

        private void HandleReconnectFailed(string reason)
        {
            Raise(SessionEventType.MatchAborted, _net.LocalColor, reason);
        }

        private void HandleMatchClosed(bool opponentLeft)
        {
            Raise(SessionEventType.MatchAborted, _net.LocalColor.Opponent(),
                opponentLeft ? $"{_opponentName} left the match." : "Nobody played for three days, so this match has ended.");
        }

        private void HandleServerError(string code, string message)
        {
            Raise(SessionEventType.Refused, _net.LocalColor, $"Server: {message}");
        }
    }
}
