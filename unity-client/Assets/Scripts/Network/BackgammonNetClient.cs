using System;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Network
{
    /// <summary>
    /// Cross-platform WebSocket client for DoubleCube online multiplayer.
    /// All events are raised on the Unity main thread.
    ///
    /// <see cref="MatchApi"/> gets the player a seat; <see cref="TakeSeat"/> then connects to it. From there a dropped
    /// connection is retried automatically until the player is back or the match turns out to be over.
    /// This is about the one match on screen. The player can have others, which the server keeps for them:
    /// <see cref="Disconnect"/> puts a match aside, and only <see cref="Leave"/> ends it.
    /// </summary>
    public class BackgammonNetClient : MonoBehaviour
    {
        private const string ServerPrefKey = "DoubleCube.Server";
        private const string SeatPrefKey = "DoubleCube.OnlineSeat";
        private const float PingIntervalSeconds = 8f;
        private const float SilenceTimeoutSeconds = 20f;
        private const float ResumeCheckSeconds = 4f;
        private const float AttemptTimeoutSeconds = 8f;
        private const float MaxRetryDelaySeconds = 5f;

        /// <summary>What it takes to get back into a match. Saved while one is on screen, to return to it if the app closes.</summary>
        [Serializable]
        private class Seat
        {
            public string serverUrl;
            public string roomCode;
            public string seatToken;
            public bool hasStarted;
            /// <summary>Only watching, so there is no token, and nothing to save.</summary>
            [NonSerialized] public bool isWatching;
        }

        private GameSocket _socket;
        private GameSocket Socket
        {
            get
            {
                if (_socket != null) return _socket;
                _socket = GameSocket.Create(transform, "MatchSocket");
                _socket.Opened += HandleTransportOpened;
                _socket.Received += HandleRawMessage;
                _socket.Lost += HandleTransportLost;
                return _socket;
            }
        }

        private float _pingTimer;
        private float _silence;
        private bool _isOpen;

        private Seat _seat;
        private float _retryDelay;
        private float _retryTimer;
        private float _attemptTimer;
        private bool _isAttempting;
        private bool _isQuiet;

        /// <summary>True when commands can be sent: the connection is up and the seat has been taken.</summary>
        public bool IsConnected => _isOpen && !IsReconnecting;

        /// <summary>True while trying to get to the seat, for the first time or after losing the connection.</summary>
        public bool IsReconnecting { get; private set; }

        public PlayerColor LocalColor { get; private set; } = PlayerColor.White;

        /// <summary>
        /// The site that runs matches, such as https://doublecube.gg. In a browser it is the one the game came from.
        /// Development builds can choose another; an empty value goes back to the default.
        /// </summary>
        public string ServerUrl
        {
            get
            {
                string chosen = Debug.isDebugBuild ? PlayerPrefs.GetString(ServerPrefKey, "") : "";
                return chosen.Length > 0 ? chosen : DefaultServerUrl;
            }
            set
            {
                PlayerPrefs.SetString(ServerPrefKey, (value ?? "").Trim().TrimEnd('/'));
                PlayerPrefs.Save();
            }
        }

        private static string DefaultServerUrl =>
#if UNITY_EDITOR
            "http://localhost:8080";
#elif UNITY_WEBGL
            WebPage.Origin;
#else
            "https://doublecube.gg";
#endif

        /// <summary>True while holding a seat in a match that hasn't started.</summary>
        public bool HasInvite => _seat != null && !_seat.hasStarted;
        /// <summary>The code of the match this is connected or connecting to, or null.</summary>
        public string RoomCode => _seat?.roomCode;
        public string InviteLink => _seat == null ? null : Core.InviteCode.ToLink(_seat.serverUrl, _seat.roomCode);
        /// <summary>The last finished game's place in the link to it, or 0 when it has none.</summary>
        public int LastGameNumber { get; private set; }
        /// <summary>Whether the opponent has the match open right now.</summary>
        public bool OpponentIsHere { get; private set; }

        /// <summary>Whether both players have been in this match. From then on, whoever leaves it loses it.</summary>
        public bool BothArrived { get; private set; }

        /// <summary>The time both players have left, or null in a match without a clock.</summary>
        public MatchClock Clock { get; private set; }

        /// <summary>How many people are watching this match, including this one if it is.</summary>
        public int WatcherCount { get; private set; }

        /// <summary>The match against a stranger begins once they are here. Passes their name, and how many seconds they have left to come.</summary>
        public event Action<string, float> OnOpponentAwaited;
        /// <summary>A match between strangers ended before it counted, without a loss. Passes whether the opponent was the one who wasn't there.</summary>
        public event Action<bool> OnCalledOff;
        /// <summary>The connection to an open invite came or went.</summary>
        public event Action OnInviteChanged;
        public event Action<string, SerializedBoardState, SerializedMatchState> OnMatchStarted;
        public event Action<SerializedBoardState, string, SerializedMove> OnStateUpdated;
        public event Action<PlayerColor, int> OnDoubleOffered;
        /// <summary>Passes who won, how, for how many points, and whether the loser lost the whole match by running out of time.</summary>
        public event Action<PlayerColor, string, int, bool, SerializedBoardState, SerializedMatchState> OnGameOver;
        /// <summary>The match is over for good. Passes whether that's because the opponent left it, and who won it that way.</summary>
        public event Action<bool, PlayerColor?> OnMatchClosed;
        /// <summary>The connection to a running match dropped and is being retried.</summary>
        public event Action OnConnectionLost;
        public event Action<string, SerializedBoardState, SerializedMatchState> OnMatchResumed;
        /// <summary>A match to watch: when getting to it, and for every new game. Passes who plays White and Black, and whether the game is new.</summary>
        public event Action<string, string, bool, SerializedBoardState, SerializedMatchState> OnWatching;
        /// <summary>A player said something. Passes who, and the text.</summary>
        public event Action<PlayerColor, string> OnChat;
        /// <summary><see cref="WatcherCount"/> changed.</summary>
        public event Action OnWatchersChanged;
        /// <summary>The seat is gone. Carries the reason, to show to the player.</summary>
        public event Action<string> OnReconnectFailed;
        public event Action<string, string> OnServerError;

        private void Update()
        {
            // A frame can be very long after the app was suspended; that isn't silence from the server.
            float dt = Mathf.Min(Time.unscaledDeltaTime, 1f);
            if (_isOpen) UpdateHeartbeat(dt);
            if (IsReconnecting) UpdateReconnect(dt);
        }

        private void UpdateHeartbeat(float dt)
        {
            _silence += dt;
            if (_silence >= SilenceTimeoutSeconds)
            {
                HandleTransportLost();
                return;
            }

            _pingTimer += dt;
            if (_pingTimer >= PingIntervalSeconds)
            {
                _pingTimer = 0f;
                SendPing();
            }
        }

        private void OnApplicationPause(bool paused)
        {
            if (paused || !_isOpen) return;

            // The connection often dies while a phone app is in the background, so find out quickly.
            _silence = Mathf.Max(_silence, SilenceTimeoutSeconds - ResumeCheckSeconds);
            _pingTimer = 0f;
            SendPing();
        }

        private void OnDestroy()
        {
            // Closing the app is not the same as leaving the match: the seat stays saved for next time.
            CloseTransport();
        }

        // =====================================================================
        // Connection Lifecycle
        // =====================================================================

        /// <summary>Connects to one of the player's seats, putting aside the match that was open.</summary>
        /// <param name="hasStarted">False for an invite that nobody has answered.</param>
        public void TakeSeat(string roomCode, string seatToken, bool hasStarted)
        {
            Disconnect();
            _seat = new Seat
            {
                serverUrl = ServerUrl,
                roomCode = roomCode,
                seatToken = seatToken,
                hasStarted = hasStarted
            };
            BeginReconnect();
        }

        /// <summary>Follows a match between two others, putting aside the match that was open.</summary>
        public void Watch(string roomCode)
        {
            Disconnect();
            _seat = new Seat { serverUrl = ServerUrl, roomCode = roomCode, hasStarted = true, isWatching = true };
            BeginReconnect();
        }

        /// <summary>Gives the match up. It ends right away for both players and the other one wins it. An invite is just taken back.</summary>
        public void Leave()
        {
            if (IsConnected && _seat != null) SendRaw(new LeaveMatchRequest());
            Disconnect();
        }

        /// <summary>Puts the match aside. It stays open, and <see cref="TakeSeat"/> returns to it.</summary>
        public void Disconnect()
        {
            ForgetSeat();
            CloseTransport();
        }

        /// <summary>
        /// Quietly tries to return to the match that was on screen when the app closed, and says whether there is one.
        /// Raises <see cref="OnMatchResumed"/> or <see cref="OnMatchStarted"/> if it is on, and no errors otherwise.
        /// </summary>
        public bool TryRejoinSavedSeat()
        {
            string json = PlayerPrefs.GetString(SeatPrefKey, "");
            if (string.IsNullOrEmpty(json)) return false;

            Seat saved = JsonUtility.FromJson<Seat>(json);
            if (string.IsNullOrEmpty(saved?.seatToken) || string.IsNullOrEmpty(saved.roomCode)) return false;

            _seat = saved;
            BeginReconnect();
            _isQuiet = true;
            return true;
        }

        /// <summary>Doesn't come back to the match that was on screen last, unless it still is.</summary>
        public void ForgetSavedSeat()
        {
            if (_seat != null) return;
            PlayerPrefs.DeleteKey(SeatPrefKey);
            PlayerPrefs.Save();
        }

        /// <summary>The server let us in.</summary>
        private void ConfirmSeat(ServerEnvelope envelope)
        {
            IsReconnecting = false;
            _isQuiet = false;
            if (_seat.isWatching) return;
            AddToDice(envelope.nextDiceHash);
            bool isWaiting = envelope.type == "waiting";
            _seat.hasStarted = !isWaiting || IsAwaitingStranger(envelope);
            if (isWaiting) return;
            LocalColor = NetProtocol.ParsePlayerColor(envelope.playerColor);
            OpponentIsHere = envelope.opponentIsHere;
            BothArrived = envelope.bothArrived;
            SaveSeat();
        }

        /// <summary>The message about an open invite has no opponent in it.</summary>
        private static bool IsAwaitingStranger(ServerEnvelope waiting) => !string.IsNullOrEmpty(waiting.opponentName);

        /// <summary>Adds this device's random number to the next game's dice, as soon as the server has fixed its own.</summary>
        private void AddToDice(string hash)
        {
            if (!string.IsNullOrEmpty(hash)) SendRaw(new DiceSeedRequest { hash = hash, seed = DiceNotes.SeedFor(hash) });
        }

        private void SaveSeat()
        {
            PlayerPrefs.SetString(SeatPrefKey, JsonUtility.ToJson(_seat));
            PlayerPrefs.Save();
        }

        private void ForgetSeat(bool keepOnDisk = false)
        {
            IsReconnecting = false;
            _isQuiet = false;
            Clock = null;
            if (_seat == null) return;
            _seat = null;
            if (keepOnDisk) return;
            PlayerPrefs.DeleteKey(SeatPrefKey);
            PlayerPrefs.Save();
        }

        private void HandleTransportOpened()
        {
            _isOpen = true;
            _pingTimer = 0f;
            _silence = 0f;
            WatcherCount = 0; // The server says so if there are any.

            if (_seat.isWatching) SendRaw(new WatchRequest());
            else SendRaw(new HelloRequest { seatToken = _seat.seatToken });
        }

        private void HandleTransportLost()
        {
            CloseTransport();

            if (_seat == null) return;

            if (IsReconnecting)
            {
                ScheduleRetry();
                return;
            }
            BeginReconnect();
            if (HasInvite) OnInviteChanged?.Invoke();
            else OnConnectionLost?.Invoke();
        }

        private void BeginReconnect()
        {
            IsReconnecting = true;
            _retryDelay = 0.5f;
            _retryTimer = 0f;
            _isAttempting = false;
        }

        private void ScheduleRetry()
        {
            _isAttempting = false;
            _retryTimer = _retryDelay;
            _retryDelay = Mathf.Min(_retryDelay * 2f, MaxRetryDelaySeconds);
        }

        private void UpdateReconnect(float dt)
        {
            if (_isAttempting)
            {
                _attemptTimer += dt;
                if (_attemptTimer >= AttemptTimeoutSeconds) HandleTransportLost();
                return;
            }

            _retryTimer -= dt;
            if (_retryTimer > 0f) return;
            _isAttempting = true;
            _attemptTimer = 0f;
            // http becomes ws, and https becomes wss
            OpenTransport($"ws{_seat.serverUrl.Substring("http".Length)}/ws/match/{_seat.roomCode}");
        }

        private void FailReconnect(string reason, bool keepOnDisk = false)
        {
            bool isQuiet = _isQuiet;
            ForgetSeat(keepOnDisk);
            CloseTransport();
            if (!isQuiet) OnReconnectFailed?.Invoke(reason);
        }

        private void OpenTransport(string targetUrl)
        {
            CloseTransport();
            Socket.Open(targetUrl);
        }

        private void CloseTransport()
        {
            _isOpen = false;
            _pingTimer = 0f;
            if (_socket != null) _socket.Close();
        }

        // =====================================================================
        // Client -> Server Commands
        // =====================================================================

        public void SendRollDice()
        {
            SendJson(new RollDiceRequest());
        }

        public void SendMove(int from, int to)
        {
            SendJson(new MakeMoveRequest { from = from, to = to });
        }

        public void SendUndoTurn()
        {
            SendJson(new UndoTurnRequest());
        }

        public void SendEndTurn()
        {
            SendJson(new EndTurnRequest());
        }

        public void SendOfferDouble()
        {
            SendJson(new OfferDoubleRequest());
        }

        public void SendRespondDouble(bool accept)
        {
            SendJson(new RespondDoubleRequest { accept = accept });
        }

        public void SendResign(WinType type)
        {
            SendJson(new ResignRequest { winType = type.ToString().ToLowerInvariant() });
        }

        public void SendRespondResign(bool accept)
        {
            SendJson(new RespondResignRequest { accept = accept });
        }

        public void SendChat(string text)
        {
            SendJson(new ChatRequest { text = text });
        }

        public void SendNextGame()
        {
            SendJson(new NextGameRequest());
        }

        public void SendRematch()
        {
            SendJson(new RematchRequest());
        }

        private void SendPing()
        {
            SendRaw(new PingRequest());
        }

        private void SendJson<T>(T payload)
        {
            if (!IsConnected)
            {
                OnServerError?.Invoke("NOT_CONNECTED", "Not connected to multiplayer server.");
                return;
            }

            SendRaw(payload);
        }

        private void SendRaw<T>(T payload)
        {
            Socket.Send(JsonUtility.ToJson(payload));
        }

        // =====================================================================
        // Incoming Message Dispatch (Main Thread)
        // =====================================================================

        private void HandleRawMessage(string json)
        {
            if (string.IsNullOrWhiteSpace(json))
            {
                return;
            }

            _silence = 0f;
            if (_seat == null) return; // Still on its way when the match was put aside.

            ServerEnvelope envelope;
            try
            {
                envelope = JsonUtility.FromJson<ServerEnvelope>(json);
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[BackgammonNetClient] Failed to parse server message: {ex.Message}");
                return;
            }

            if (envelope == null || string.IsNullOrEmpty(envelope.type))
            {
                return;
            }

            Clock = SerializedClock.Read(envelope.clock, Time.realtimeSinceStartup) ?? Clock;
            // Strangers can both be here without the match counting yet.
            if (Clock?.Running != null) BothArrived = true;

            switch (envelope.type)
            {
                case "clock":
                    break; // Nothing else to do

                case "waiting":
                    ConfirmSeat(envelope);
                    if (IsAwaitingStranger(envelope)) OnOpponentAwaited?.Invoke(envelope.opponentName, envelope.startMs / 1000f);
                    else OnInviteChanged?.Invoke();
                    break;

                case "match_started":
                    ConfirmSeat(envelope);
                    OnMatchStarted?.Invoke(envelope.opponentName, envelope.state, envelope.match);
                    break;

                case "match_resumed":
                    ConfirmSeat(envelope);
                    OnMatchResumed?.Invoke(envelope.opponentName, envelope.state, envelope.match);
                    break;

                case "watching":
                    ConfirmSeat(envelope);
                    OnWatching?.Invoke(envelope.whiteName, envelope.blackName, envelope.isNewGame, envelope.state, envelope.match);
                    break;

                case "chat":
                    OnChat?.Invoke(NetProtocol.ParsePlayerColor(envelope.by, PlayerColor.White), envelope.text);
                    break;

                case "watchers":
                    WatcherCount = envelope.count;
                    OnWatchersChanged?.Invoke();
                    break;

                case "state_update":
                    OnStateUpdated?.Invoke(envelope.state, envelope.lastEvent, envelope.move);
                    break;

                case "double_offered":
                    PlayerColor offerer = NetProtocol.ParsePlayerColor(envelope.by, PlayerColor.White);
                    OnDoubleOffered?.Invoke(offerer, envelope.newValue);
                    break;

                case "game_over":
                    PlayerColor winner = NetProtocol.ParsePlayerColor(envelope.winner, PlayerColor.White);
                    LastGameNumber = envelope.number;
                    OnGameOver?.Invoke(winner, envelope.winType, envelope.pointsAwarded, envelope.endedBy == "time", envelope.state, envelope.match);
                    break;

                case "opponent_presence":
                    OpponentIsHere = envelope.isHere;
                    if (Clock == null || !Clock.IsStarting) BothArrived |= envelope.isHere;
                    break;

                case "match_closed" when !string.IsNullOrEmpty(envelope.calledOff):
                    ForgetSeat();
                    OnCalledOff?.Invoke(envelope.calledOff == "opponent");
                    break;

                case "match_closed" when HasInvite:
                    FailReconnect("This invite is no longer open.");
                    break;

                case "match_closed":
                    ForgetSeat();
                    OnMatchClosed?.Invoke(envelope.opponentLeft, string.IsNullOrEmpty(envelope.winner)
                        ? (PlayerColor?)null
                        : NetProtocol.ParsePlayerColor(envelope.winner));
                    break;

                case "error" when envelope.code == "REJOIN_FAILED":
                    FailReconnect(envelope.message);
                    break;

                case "error" when envelope.code == "SEAT_TAKEN_OVER":
                    // The saved seat now belongs to the other window, so leave it on disk.
                    FailReconnect(envelope.message, keepOnDisk: true);
                    break;

                case "error" when envelope.code == "UPDATE_REQUIRED":
                    FailReconnect(envelope.message, keepOnDisk: true);
                    break;

                case "error":
                    OnServerError?.Invoke(envelope.code ?? "SERVER_ERROR", envelope.message ?? "Unknown server error.");
                    break;

                case "pong":
                    break;

                default:
                    Debug.LogWarning($"[BackgammonNetClient] Unhandled message type: {envelope.type}");
                    break;
            }
        }
    }
}
