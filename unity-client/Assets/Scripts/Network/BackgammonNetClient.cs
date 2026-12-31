using System;
using System.Collections.Concurrent;
using System.IO;
using System.Text;
using UnityEngine;
using DoubleCube.Core;

#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#else
using System.Net.WebSockets;
using System.Threading;
using System.Threading.Tasks;
#endif

namespace DoubleCube.Network
{
    /// <summary>
    /// Cross-platform WebSocket client for DoubleCube online multiplayer.
    /// Uses WebSocketBridge.jslib on WebGL and System.Net.WebSockets.ClientWebSocket on Desktop/Mobile/Editor.
    /// All callbacks and events are dispatched on the Unity main thread.
    ///
    /// Once the server has given this player a seat, a dropped connection is retried automatically
    /// with the seat's token until the player is back in the match or the server has given up the seat.
    /// </summary>
    public class BackgammonNetClient : MonoBehaviour
    {
        private const string ServerUrlPrefKey = "DoubleCube.ServerUrl";
        private const string DefaultServerUrl = "ws://localhost:8080/ws";
        private const string SeatPrefKey = "DoubleCube.OnlineSeat";
        private const float PingIntervalSeconds = 8f;
        private const float SilenceTimeoutSeconds = 20f;
        private const float ResumeCheckSeconds = 4f;
        private const float SeatHoldSeconds = 90f;
        private const float QuietRejoinSeconds = 20f;
        private const float AttemptTimeoutSeconds = 8f;
        private const float MaxRetryDelaySeconds = 5f;

        /// <summary>What it takes to get back into a match after losing the connection.</summary>
        [Serializable]
        private class Seat
        {
            public string serverUrl;
            public string roomCode;
            public string seatToken;
        }

        [SerializeField]
        private string serverUrl = DefaultServerUrl;

        private float _pingTimer;
        private float _silence;
        private bool _isOpen;

        private Seat _seat;
        private float _retryDelay;
        private float _retryTimer;
        private float _attemptTimer;
        private bool _isAttempting;
        private bool _isQuiet;

        /// <summary>True when commands can be sent: the connection is up and any interrupted match has been rejoined.</summary>
        public bool IsConnected => _isOpen && !IsReconnecting;

        /// <summary>True while trying to get back into a match.</summary>
        public bool IsReconnecting { get; private set; }

        /// <summary>Roughly how long the server will keep holding the seat.</summary>
        public float ReconnectSecondsLeft { get; private set; }

        public PlayerColor LocalColor { get; private set; } = PlayerColor.White;

        public string ServerUrl
        {
            get => string.IsNullOrWhiteSpace(serverUrl) ? DefaultServerUrl : serverUrl;
            set
            {
                string sanitized = string.IsNullOrWhiteSpace(value) ? DefaultServerUrl : value.Trim();
                serverUrl = sanitized;
                PlayerPrefs.SetString(ServerUrlPrefKey, serverUrl);
                PlayerPrefs.Save();
            }
        }

        public event Action OnConnected;
        public event Action<string> OnDisconnected;
        public event Action<string, PlayerColor> OnRoomCreated;
        public event Action<string, PlayerColor, string, SerializedBoardState, SerializedMatchState> OnMatchStarted;
        public event Action<SerializedBoardState, string, SerializedMove> OnStateUpdated;
        public event Action<PlayerColor, int> OnDoubleOffered;
        public event Action<PlayerColor, string, int, SerializedBoardState, SerializedMatchState> OnGameOver;
        public event Action OnOpponentDisconnected;
        public event Action<int> OnOpponentConnectionLost;
        public event Action OnOpponentReconnected;
        /// <summary>The connection dropped and is being retried.</summary>
        public event Action OnConnectionLost;
        public event Action<PlayerColor, string, SerializedBoardState, SerializedMatchState> OnMatchResumed;
        /// <summary>The match can't be rejoined any more. Carries the reason, to show to the player.</summary>
        public event Action<string> OnReconnectFailed;
        public event Action<string, string> OnServerError;

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void OB_WS_Connect(string url, string gameObjectName);

        [DllImport("__Internal")]
        private static extern void OB_WS_Send(string message);

        [DllImport("__Internal")]
        private static extern void OB_WS_Close();
#else
        private readonly ConcurrentQueue<Action> _mainThreadQueue = new ConcurrentQueue<Action>();
        private Task _lastSend = Task.CompletedTask;
        private ClientWebSocket _socket;
        private CancellationTokenSource _cts;
#endif

        private void Awake()
        {
            if (PlayerPrefs.HasKey(ServerUrlPrefKey))
            {
                string saved = PlayerPrefs.GetString(ServerUrlPrefKey, DefaultServerUrl);
                if (!string.IsNullOrWhiteSpace(saved))
                {
                    serverUrl = saved;
                }
            }
        }

        private void Update()
        {
#if !(UNITY_WEBGL && !UNITY_EDITOR)
            while (_mainThreadQueue.TryDequeue(out Action action))
            {
                try
                {
                    action?.Invoke();
                }
                catch (Exception ex)
                {
                    Debug.LogException(ex);
                }
            }
#endif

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
                HandleTransportLost("The server stopped responding");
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

        /// <summary>Opens a fresh connection, giving up any match this player still had a seat in.</summary>
        public void Connect(string url = null)
        {
            if (!string.IsNullOrWhiteSpace(url))
            {
                ServerUrl = url;
            }

            ForgetSeat();
            OpenTransport(ServerUrl);
        }

        /// <summary>Leaves on purpose. Any match ends right away for both players.</summary>
        public void Disconnect()
        {
            bool wasOpen = _isOpen;
            if (_isOpen && _seat != null) SendRaw(new LeaveMatchRequest());
            ForgetSeat();
            CloseTransport();
            if (wasOpen) OnDisconnected?.Invoke("Disconnected");
        }

        /// <summary>
        /// Quietly tries to return to a match that was interrupted by the app closing.
        /// Raises <see cref="OnMatchResumed"/> if it is still running, and nothing otherwise.
        /// </summary>
        public void TryRejoinSavedMatch()
        {
            string json = PlayerPrefs.GetString(SeatPrefKey, "");
            if (string.IsNullOrEmpty(json)) return;

            Seat saved = JsonUtility.FromJson<Seat>(json);
            if (string.IsNullOrEmpty(saved?.seatToken)) return;

            _seat = saved;
            BeginReconnect();
            _isQuiet = true;
            ReconnectSecondsLeft = QuietRejoinSeconds;
        }

        /// <summary>Stops a quiet rejoin because the player has started something else.</summary>
        public void CancelRejoin()
        {
            if (IsReconnecting) Disconnect();
        }

        private void TakeSeat(string roomCode, string seatToken)
        {
            string url = IsReconnecting ? _seat.serverUrl : ServerUrl;
            _seat = new Seat { serverUrl = url, roomCode = roomCode, seatToken = seatToken };
            IsReconnecting = false;
            _isQuiet = false;
            PlayerPrefs.SetString(SeatPrefKey, JsonUtility.ToJson(_seat));
            PlayerPrefs.Save();
        }

        private void ForgetSeat()
        {
            IsReconnecting = false;
            _isQuiet = false;
            if (_seat == null) return;
            _seat = null;
            PlayerPrefs.DeleteKey(SeatPrefKey);
            PlayerPrefs.Save();
        }

        private void HandleTransportOpened()
        {
            _isOpen = true;
            _pingTimer = 0f;
            _silence = 0f;

            if (IsReconnecting) SendRaw(new RejoinMatchRequest { roomCode = _seat.roomCode, seatToken = _seat.seatToken });
            else OnConnected?.Invoke();
        }

        private void HandleTransportLost(string reason)
        {
            CloseTransport();

            if (_seat == null)
            {
                OnDisconnected?.Invoke(reason);
            }
            else if (!IsReconnecting)
            {
                BeginReconnect();
                OnConnectionLost?.Invoke();
            }
            else
            {
                ScheduleRetry();
            }
        }

        private void BeginReconnect()
        {
            IsReconnecting = true;
            ReconnectSecondsLeft = SeatHoldSeconds;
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
            ReconnectSecondsLeft -= dt;
            if (ReconnectSecondsLeft <= 0f)
            {
                FailReconnect("The connection could not be restored in time.");
                return;
            }

            if (_isAttempting)
            {
                _attemptTimer += dt;
                if (_attemptTimer >= AttemptTimeoutSeconds) HandleTransportLost("Timed out");
                return;
            }

            _retryTimer -= dt;
            if (_retryTimer > 0f) return;
            _isAttempting = true;
            _attemptTimer = 0f;
            OpenTransport(_seat.serverUrl);
        }

        private void FailReconnect(string reason)
        {
            bool isQuiet = _isQuiet;
            ForgetSeat();
            CloseTransport();
            if (!isQuiet) OnReconnectFailed?.Invoke(reason);
        }

        private void OpenTransport(string targetUrl)
        {
            CloseTransport();

#if UNITY_WEBGL && !UNITY_EDITOR
            OB_WS_Connect(targetUrl, gameObject.name);
#else
            ConnectNativeAsync(targetUrl);
#endif
        }

        private void CloseTransport()
        {
            _isOpen = false;
            _pingTimer = 0f;

#if UNITY_WEBGL && !UNITY_EDITOR
            OB_WS_Close();
#else
            ClientWebSocket socket = _socket;
            CancellationTokenSource cts = _cts;
            _socket = null;
            _cts = null;
            if (socket != null) CloseAfterSendsAsync(_lastSend, socket, cts);
            _lastSend = Task.CompletedTask;
#endif
        }

        // =====================================================================
        // Client -> Server Commands
        // =====================================================================

        public void QuickMatch(string playerName, int matchLength)
        {
            SendJson(new QuickMatchRequest { playerName = SanitizePlayerName(playerName), matchLength = matchLength });
        }

        public void CreateRoom(string playerName, int matchLength)
        {
            SendJson(new CreateRoomRequest { playerName = SanitizePlayerName(playerName), matchLength = matchLength });
        }

        public void JoinRoom(string roomCode, string playerName)
        {
            SendJson(new JoinRoomRequest
            {
                roomCode = (roomCode ?? string.Empty).Trim().ToUpperInvariant(),
                playerName = SanitizePlayerName(playerName)
            });
        }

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

        public void SendResign()
        {
            SendJson(new ResignRequest());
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
            string json = JsonUtility.ToJson(payload);

#if UNITY_WEBGL && !UNITY_EDITOR
            OB_WS_Send(json);
#else
            SendNativeAsync(json);
#endif
        }

        private static string SanitizePlayerName(string playerName)
        {
            if (string.IsNullOrWhiteSpace(playerName))
            {
                return "Player";
            }

            string trimmed = playerName.Trim();
            return trimmed.Length > 32 ? trimmed.Substring(0, 32) : trimmed;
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

            switch (envelope.type)
            {
                case "room_created":
                    TakeSeat(envelope.roomCode, envelope.seatToken);
                    LocalColor = NetProtocol.ParsePlayerColor(envelope.playerColor, PlayerColor.White);
                    OnRoomCreated?.Invoke(envelope.roomCode, LocalColor);
                    break;

                case "match_started":
                    TakeSeat(envelope.roomCode, envelope.seatToken);
                    LocalColor = NetProtocol.ParsePlayerColor(envelope.playerColor, PlayerColor.White);
                    OnMatchStarted?.Invoke(envelope.roomCode, LocalColor, envelope.opponentName, envelope.state, envelope.match);
                    break;

                case "match_resumed":
                    TakeSeat(envelope.roomCode, envelope.seatToken);
                    LocalColor = NetProtocol.ParsePlayerColor(envelope.playerColor, PlayerColor.White);
                    OnMatchResumed?.Invoke(LocalColor, envelope.opponentName, envelope.state, envelope.match);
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
                    OnGameOver?.Invoke(winner, envelope.winType, envelope.pointsAwarded, envelope.state, envelope.match);
                    break;

                case "opponent_connection_lost":
                    OnOpponentConnectionLost?.Invoke(envelope.secondsLeft);
                    break;

                case "opponent_reconnected":
                    OnOpponentReconnected?.Invoke();
                    break;

                case "opponent_disconnected":
                    ForgetSeat();
                    OnOpponentDisconnected?.Invoke();
                    break;

                case "error" when envelope.code == "REJOIN_FAILED":
                    FailReconnect(envelope.message);
                    break;

                case "error" when envelope.code == "SEAT_TAKEN_OVER":
                    // The saved seat now belongs to the other window, so leave it on disk.
                    _seat = null;
                    FailReconnect(envelope.message);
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

        // =====================================================================
        // WebGL Bridge Callbacks (invoked via SendMessage from WebSocketBridge.jslib)
        // =====================================================================

        public void OnWebGLOpen(string _)
        {
            HandleTransportOpened();
        }

        public void OnWebGLMessage(string json)
        {
            HandleRawMessage(json);
        }

        public void OnWebGLClose(string reason)
        {
            HandleTransportLost(string.IsNullOrEmpty(reason) ? "Connection closed" : reason);
        }

        public void OnWebGLError(string error)
        {
            HandleTransportLost(string.IsNullOrEmpty(error) ? "WebSocket error" : error);
        }

        // =====================================================================
        // Native ClientWebSocket Transport (Desktop, Mobile, Unity Editor)
        // =====================================================================

#if !(UNITY_WEBGL && !UNITY_EDITOR)
        private void ConnectNativeAsync(string targetUrl)
        {
            if (!Uri.TryCreate(targetUrl, UriKind.Absolute, out Uri uri) ||
                (uri.Scheme != "ws" && uri.Scheme != "wss"))
            {
                HandleTransportLost($"Invalid WebSocket URL: {targetUrl}");
                return;
            }

            var socket = new ClientWebSocket();
            var cts = new CancellationTokenSource();
            _socket = socket;
            _cts = cts;

            Task.Run(async () =>
            {
                string reason;
                try
                {
                    await socket.ConnectAsync(uri, cts.Token).ConfigureAwait(false);
                    EnqueueForSocket(socket, HandleTransportOpened);
                    reason = await ReceiveLoopAsync(socket, cts.Token).ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    // Closing the transport ourselves also ends up here, but by then the socket is no longer current.
                    reason = ex.Message;
                }
                EnqueueForSocket(socket, () => HandleTransportLost(reason));
            });
        }

        /// <summary>Runs an action on the main thread, unless the socket it is about has been replaced by then.</summary>
        private void EnqueueForSocket(ClientWebSocket socket, Action action)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                if (_socket == socket) action();
            });
        }

        /// <summary>Receives until the connection ends, and returns why it did.</summary>
        private async Task<string> ReceiveLoopAsync(ClientWebSocket socket, CancellationToken token)
        {
            byte[] buffer = new byte[8192];
            using (var ms = new MemoryStream())
            {
                while (!token.IsCancellationRequested && socket.State == WebSocketState.Open)
                {
                    ms.SetLength(0);
                    WebSocketReceiveResult result;
                    do
                    {
                        result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), token).ConfigureAwait(false);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            return string.IsNullOrEmpty(result.CloseStatusDescription)
                                ? "Server closed connection"
                                : result.CloseStatusDescription;
                        }

                        if (result.Count > 0)
                        {
                            ms.Write(buffer, 0, result.Count);
                        }
                    } while (!result.EndOfMessage);

                    if (result.MessageType == WebSocketMessageType.Text && ms.Length > 0)
                    {
                        string text = Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
                        EnqueueForSocket(socket, () => HandleRawMessage(text));
                    }
                }
            }
            return "Connection closed";
        }

        private void SendNativeAsync(string json)
        {
            var socket = _socket;
            var cts = _cts;
            if (socket == null || cts == null || socket.State != WebSocketState.Open)
            {
                return;
            }

            byte[] bytes = Encoding.UTF8.GetBytes(json);
            var segment = new ArraySegment<byte>(bytes);
            CancellationToken token = cts.Token;

            // Chain sends so messages arrive in the order they were made (a multi-dice drag sends several moves).
            _lastSend = SendAfterAsync(_lastSend, socket, segment, token);
        }

        private async Task SendAfterAsync(Task previous, ClientWebSocket socket, ArraySegment<byte> segment, CancellationToken token)
        {
            await previous.ConfigureAwait(false);
            try
            {
                if (socket.State == WebSocketState.Open && !token.IsCancellationRequested)
                {
                    await socket.SendAsync(segment, WebSocketMessageType.Text, true, token).ConfigureAwait(false);
                }
            }
            catch (Exception)
            {
                // A broken connection also ends the receive loop, which starts the reconnect.
            }
        }

        /// <summary>Lets messages already on their way out (such as leaving the match) go first, but not for long.</summary>
        private static async void CloseAfterSendsAsync(Task pendingSends, ClientWebSocket socket, CancellationTokenSource cts)
        {
            await Task.WhenAny(pendingSends, Task.Delay(500)).ConfigureAwait(false);
            try
            {
                cts.Cancel();
                socket.Abort();
            }
            catch (Exception)
            {
                // It is being thrown away; nothing useful is left to do with an error.
            }
            finally
            {
                socket.Dispose();
                cts.Dispose();
            }
        }
#endif
    }
}
