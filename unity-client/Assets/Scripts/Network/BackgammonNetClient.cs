using System;
using System.Collections.Concurrent;
using System.IO;
using System.Text;
using UnityEngine;
using OpenBackgammon.Core;

#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#else
using System.Net.WebSockets;
using System.Threading;
using System.Threading.Tasks;
#endif

namespace OpenBackgammon.Network
{
    /// <summary>
    /// Cross-platform WebSocket client for OpenBackgammon online multiplayer.
    /// Uses WebSocketBridge.jslib on WebGL and System.Net.WebSockets.ClientWebSocket on Desktop/Mobile/Editor.
    /// All callbacks and events are dispatched on the Unity main thread.
    /// </summary>
    public class BackgammonNetClient : MonoBehaviour
    {
        private const string ServerUrlPrefKey = "OpenBackgammon.ServerUrl";
        private const string DefaultServerUrl = "ws://localhost:8080/ws";
        private const float PingIntervalSeconds = 25f;

        [SerializeField]
        private string serverUrl = DefaultServerUrl;

        private float _pingTimer;

        public bool IsConnected { get; private set; }
        public string CurrentRoomCode { get; private set; }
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
        public event Action<string, PlayerColor, string, SerializedBoardState> OnMatchStarted;
        public event Action<SerializedBoardState, string> OnStateUpdated;
        public event Action<PlayerColor, int> OnDoubleOffered;
        public event Action<PlayerColor, string, int, SerializedBoardState> OnGameOver;
        public event Action OnOpponentDisconnected;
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
        private readonly SemaphoreSlim _sendLock = new SemaphoreSlim(1, 1);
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

            if (IsConnected)
            {
                _pingTimer += Time.unscaledDeltaTime;
                if (_pingTimer >= PingIntervalSeconds)
                {
                    _pingTimer = 0f;
                    SendPing();
                }
            }
        }

        private void OnDestroy()
        {
            Disconnect();
#if !(UNITY_WEBGL && !UNITY_EDITOR)
            _sendLock.Dispose();
#endif
        }

        public void Connect(string url = null)
        {
            if (!string.IsNullOrWhiteSpace(url))
            {
                ServerUrl = url;
            }

            string targetUrl = ServerUrl;
            DisconnectInternal(notifyEvent: false, reason: null);

#if UNITY_WEBGL && !UNITY_EDITOR
            OB_WS_Connect(targetUrl, gameObject.name);
#else
            ConnectNativeAsync(targetUrl);
#endif
        }

        public void Disconnect()
        {
            DisconnectInternal(notifyEvent: true, reason: "Disconnected by client");
        }

        private void DisconnectInternal(bool notifyEvent, string reason)
        {
            bool wasConnected = IsConnected;
            IsConnected = false;
            CurrentRoomCode = null;
            _pingTimer = 0f;

#if UNITY_WEBGL && !UNITY_EDITOR
            OB_WS_Close();
#else
            var cts = _cts;
            _cts = null;
            if (cts != null)
            {
                try
                {
                    cts.Cancel();
                }
                catch
                {
                    // Ignore cancellation errors during teardown
                }
                cts.Dispose();
            }

            var socket = _socket;
            _socket = null;
            if (socket != null)
            {
                try
                {
                    if (socket.State == WebSocketState.Open || socket.State == WebSocketState.CloseReceived)
                    {
                        socket.Abort();
                    }
                    socket.Dispose();
                }
                catch
                {
                    // Ignore disposal errors
                }
            }
#endif

            if (notifyEvent && wasConnected)
            {
                OnDisconnected?.Invoke(reason ?? "Disconnected");
            }
        }

        // =====================================================================
        // Client -> Server Commands
        // =====================================================================

        public void QuickMatch(string playerName)
        {
            SendJson(new QuickMatchRequest { playerName = SanitizePlayerName(playerName) });
        }

        public void CreateRoom(string playerName)
        {
            SendJson(new CreateRoomRequest { playerName = SanitizePlayerName(playerName) });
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

        public void SendRematch()
        {
            SendJson(new RematchRequest());
        }

        public void SendPing()
        {
            SendJson(new PingRequest());
        }

        private void SendJson<T>(T payload)
        {
            if (!IsConnected)
            {
                OnServerError?.Invoke("NOT_CONNECTED", "Not connected to multiplayer server.");
                return;
            }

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
                    CurrentRoomCode = envelope.roomCode;
                    LocalColor = NetProtocol.ParsePlayerColor(envelope.playerColor, PlayerColor.White);
                    OnRoomCreated?.Invoke(CurrentRoomCode, LocalColor);
                    break;

                case "match_started":
                    CurrentRoomCode = envelope.roomCode;
                    LocalColor = NetProtocol.ParsePlayerColor(envelope.playerColor, PlayerColor.White);
                    OnMatchStarted?.Invoke(CurrentRoomCode, LocalColor, envelope.opponentName, envelope.state);
                    break;

                case "state_update":
                    OnStateUpdated?.Invoke(envelope.state, envelope.lastEvent);
                    break;

                case "double_offered":
                    PlayerColor offerer = NetProtocol.ParsePlayerColor(envelope.by, PlayerColor.White);
                    OnDoubleOffered?.Invoke(offerer, envelope.newValue);
                    break;

                case "game_over":
                    PlayerColor winner = NetProtocol.ParsePlayerColor(envelope.winner, PlayerColor.White);
                    OnGameOver?.Invoke(winner, envelope.winType, envelope.pointsAwarded, envelope.state);
                    break;

                case "opponent_disconnected":
                    OnOpponentDisconnected?.Invoke();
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
            IsConnected = true;
            _pingTimer = 0f;
            OnConnected?.Invoke();
        }

        public void OnWebGLMessage(string json)
        {
            HandleRawMessage(json);
        }

        public void OnWebGLClose(string reason)
        {
            bool wasConnected = IsConnected;
            IsConnected = false;
            CurrentRoomCode = null;
            _pingTimer = 0f;
            if (wasConnected)
            {
                OnDisconnected?.Invoke(string.IsNullOrEmpty(reason) ? "Connection closed" : reason);
            }
        }

        public void OnWebGLError(string error)
        {
            IsConnected = false;
            OnServerError?.Invoke("WS_ERROR", string.IsNullOrEmpty(error) ? "WebSocket error" : error);
            OnDisconnected?.Invoke(string.IsNullOrEmpty(error) ? "WebSocket error" : error);
        }

        // =====================================================================
        // Native ClientWebSocket Transport (Desktop, Mobile, Unity Editor)
        // =====================================================================

#if !(UNITY_WEBGL && !UNITY_EDITOR)
        private void EnqueueMainThread(Action action)
        {
            if (action != null)
            {
                _mainThreadQueue.Enqueue(action);
            }
        }

        private void ConnectNativeAsync(string targetUrl)
        {
            if (!Uri.TryCreate(targetUrl, UriKind.Absolute, out Uri uri) ||
                (uri.Scheme != "ws" && uri.Scheme != "wss"))
            {
                OnServerError?.Invoke("INVALID_URL", $"Invalid WebSocket URL: {targetUrl}");
                OnDisconnected?.Invoke($"Invalid WebSocket URL: {targetUrl}");
                return;
            }

            var socket = new ClientWebSocket();
            var cts = new CancellationTokenSource();
            _socket = socket;
            _cts = cts;

            Task.Run(async () =>
            {
                try
                {
                    await socket.ConnectAsync(uri, cts.Token).ConfigureAwait(false);
                    if (cts.IsCancellationRequested || _socket != socket)
                    {
                        return;
                    }

                    EnqueueMainThread(() =>
                    {
                        if (_socket != socket) return;
                        IsConnected = true;
                        _pingTimer = 0f;
                        OnConnected?.Invoke();
                    });

                    await ReceiveLoopAsync(socket, cts.Token).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    // Expected when Disconnect() is called
                }
                catch (Exception ex)
                {
                    string message = ex.Message;
                    EnqueueMainThread(() =>
                    {
                        if (_socket == socket)
                        {
                            IsConnected = false;
                            CurrentRoomCode = null;
                        }
                        OnServerError?.Invoke("CONNECTION_FAILED", message);
                        OnDisconnected?.Invoke(message);
                    });
                }
            });
        }

        private async Task ReceiveLoopAsync(ClientWebSocket socket, CancellationToken token)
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
                            string closeReason = string.IsNullOrEmpty(result.CloseStatusDescription)
                                ? "Server closed connection"
                                : result.CloseStatusDescription;

                            EnqueueMainThread(() =>
                            {
                                if (_socket == socket)
                                {
                                    IsConnected = false;
                                    CurrentRoomCode = null;
                                    OnDisconnected?.Invoke(closeReason);
                                }
                            });
                            return;
                        }

                        if (result.Count > 0)
                        {
                            ms.Write(buffer, 0, result.Count);
                        }
                    } while (!result.EndOfMessage);

                    if (result.MessageType == WebSocketMessageType.Text && ms.Length > 0)
                    {
                        string text = Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
                        EnqueueMainThread(() => HandleRawMessage(text));
                    }
                }
            }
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

            Task.Run(async () =>
            {
                try
                {
                    await _sendLock.WaitAsync(token).ConfigureAwait(false);
                    try
                    {
                        if (socket.State == WebSocketState.Open && !token.IsCancellationRequested)
                        {
                            await socket.SendAsync(segment, WebSocketMessageType.Text, true, token).ConfigureAwait(false);
                        }
                    }
                    finally
                    {
                        _sendLock.Release();
                    }
                }
                catch (OperationCanceledException)
                {
                    // Ignore cancellation during disconnect
                }
                catch (ObjectDisposedException)
                {
                    // Ignore disposal during teardown
                }
                catch (Exception ex)
                {
                    string message = ex.Message;
                    EnqueueMainThread(() =>
                    {
                        OnServerError?.Invoke("SEND_FAILED", message);
                    });
                }
            });
        }
#endif
    }
}
