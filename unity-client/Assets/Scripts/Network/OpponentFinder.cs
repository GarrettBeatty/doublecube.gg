using System;
using UnityEngine;

namespace DoubleCube.Network
{
    /// <summary>An opponent, and the seat in the match against them.</summary>
    public sealed class FoundOpponent
    {
        public string RoomCode;
        public string SeatToken;
        public string Name;
        public int MatchLength;
    }

    /// <summary>
    /// Looks for a stranger to play. The search lasts as long as its connection to the server, so nobody is paired with
    /// someone who has gone. A dropped connection is made again, and keeps the place in line.
    /// </summary>
    public class OpponentFinder : MonoBehaviour
    {
        private const float PingIntervalSeconds = 8f;
        private const float SilenceTimeoutSeconds = 20f;
        private const float AttemptTimeoutSeconds = 8f;
        private const float MaxRetryDelaySeconds = 5f;
        private const int MaxFirstAttempts = 4;

        private GameSocket _socket;
        private string _serverUrl;
        private SearchRequest _request;
        private float _since;
        private bool _isOpen;
        private bool _wasAccepted;
        private bool _isAttempting;
        private int _attempts;
        private float _timer;
        private float _silence;
        private float _retryDelay;

        public bool IsSearching { get; private set; }

        /// <summary>How long the player has been waiting, in seconds. Keeps its last value once the search is over.</summary>
        public float Waited { get; private set; }

        /// <summary>The search is over, and the match is ready.</summary>
        public event Action<FoundOpponent> OnFound;
        /// <summary>The search is over without an opponent. Passes the server's error code, or null, and words for the player.</summary>
        public event Action<string, string> OnFailed;

        private void Awake()
        {
            _socket = GameSocket.Create(transform, "SearchSocket");
            _socket.Opened += HandleOpened;
            _socket.Received += HandleMessage;
            _socket.Lost += HandleLost;
        }

        /// <param name="waited">How long the player has waited already, such as for someone who then wasn't there.</param>
        public void Begin(string serverUrl, PlayerCredentials player, string playerName, int[] matchLengths, float waited)
        {
            Stop();
            _serverUrl = serverUrl;
            _request = new SearchRequest { playerId = player.playerId, secret = player.secret, playerName = playerName, matchLengths = matchLengths };
            _since = Time.realtimeSinceStartup - waited;
            Waited = waited;
            IsSearching = true;
            _wasAccepted = false;
            _attempts = 0;
            _retryDelay = 0.5f;
            Connect();
        }

        public void Stop()
        {
            IsSearching = false;
            _isOpen = false;
            _isAttempting = false;
            _socket.Close();
        }

        private void Update()
        {
            if (!IsSearching) return;
            Waited = Time.realtimeSinceStartup - _since;
            // A frame can be very long after the app was suspended; that isn't silence from the server.
            float dt = Mathf.Min(Time.unscaledDeltaTime, 1f);
            _timer += dt;
            if (_isOpen)
            {
                _silence += dt;
                if (_silence >= SilenceTimeoutSeconds)
                {
                    HandleLost();
                }
                else if (_timer >= PingIntervalSeconds)
                {
                    _timer = 0f;
                    _socket.Send(JsonUtility.ToJson(new PingRequest()));
                }
            }
            else if (_isAttempting)
            {
                if (_timer >= AttemptTimeoutSeconds) HandleLost();
            }
            else if (_timer >= _retryDelay)
            {
                _retryDelay = Mathf.Min(_retryDelay * 2f, MaxRetryDelaySeconds);
                Connect();
            }
        }

        private void Connect()
        {
            _attempts++;
            _timer = 0f;
            _isAttempting = true;
            // http becomes ws, and https becomes wss
            _socket.Open($"ws{_serverUrl.Substring("http".Length)}/ws/queue");
        }

        private void HandleOpened()
        {
            _isOpen = true;
            _isAttempting = false;
            _timer = 0f;
            _silence = 0f;
            _request.waitedMs = Mathf.RoundToInt(Mathf.Min(Waited, 3600f) * 1000f);
            _socket.Send(JsonUtility.ToJson(_request));
        }

        private void HandleLost()
        {
            if (!IsSearching) return;
            _isOpen = false;
            _isAttempting = false;
            _timer = 0f;
            _socket.Close();
            // Somewhere that doesn't pair strangers, this would otherwise go on forever.
            if (!_wasAccepted && _attempts >= MaxFirstAttempts) Fail(null, "Can't look for an opponent right now. Please try again later.");
        }

        private void HandleMessage(string json)
        {
            _silence = 0f;
            QueueEnvelope message;
            try
            {
                message = JsonUtility.FromJson<QueueEnvelope>(json);
            }
            catch (ArgumentException)
            {
                return;
            }

            switch (message?.type)
            {
                case "searching":
                    _wasAccepted = true;
                    _retryDelay = 0.5f;
                    break;

                case "opponent_found":
                    Stop();
                    OnFound?.Invoke(new FoundOpponent
                    {
                        RoomCode = message.roomCode,
                        SeatToken = message.seatToken,
                        Name = string.IsNullOrEmpty(message.opponentName) ? "an opponent" : message.opponentName,
                        MatchLength = message.matchLength
                    });
                    break;

                case "error":
                    Fail(message.code, string.IsNullOrEmpty(message.message) ? "Something went wrong. Please try again." : message.message);
                    break;
            }
        }

        private void Fail(string code, string message)
        {
            Stop();
            OnFailed?.Invoke(code, message);
        }
    }
}
