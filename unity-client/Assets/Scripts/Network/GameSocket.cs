using System;
using UnityEngine;

#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#else
using System.Collections.Concurrent;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
#endif

namespace DoubleCube.Network
{
    /// <summary>
    /// One WebSocket, on every platform: through WebSocketBridge.jslib in browsers, and ClientWebSocket elsewhere.
    /// Events are raised on the main thread, and never for a connection that has been closed or replaced from here.
    /// </summary>
    public sealed class GameSocket : MonoBehaviour
    {
        public event Action Opened;
        public event Action<string> Received;
        /// <summary>The connection ended, or couldn't be made.</summary>
        public event Action Lost;

        /// <param name="name">Has to be different for every socket, because browsers find them by it.</param>
        public static GameSocket Create(Transform parent, string name)
        {
            var socket = new GameObject(name).AddComponent<GameSocket>();
            socket.transform.SetParent(parent, false);
            return socket;
        }

        private void RaiseOpened() => Opened?.Invoke();
        private void RaiseLost() => Lost?.Invoke();

        private void OnDestroy() => Close();

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void OB_WS_Connect(string url, string gameObjectName);

        [DllImport("__Internal")]
        private static extern void OB_WS_Send(string gameObjectName, string message);

        [DllImport("__Internal")]
        private static extern void OB_WS_Close(string gameObjectName);

        public void Open(string url) => OB_WS_Connect(url, name);
        public void Send(string json) => OB_WS_Send(name, json);
        public void Close() => OB_WS_Close(name);

        // Called by WebSocketBridge.jslib
        public void OnWebGLOpen(string _) => RaiseOpened();
        public void OnWebGLMessage(string json) => Received?.Invoke(json);
        public void OnWebGLClose(string _) => RaiseLost();
        public void OnWebGLError(string _) => RaiseLost();
#else
        private readonly ConcurrentQueue<Action> _mainThreadQueue = new ConcurrentQueue<Action>();
        private Task _lastSend = Task.CompletedTask;
        private ClientWebSocket _socket;
        private CancellationTokenSource _cts;

        public void Open(string url)
        {
            Close();
            ConnectNativeAsync(url);
        }

        public void Send(string json) => SendNativeAsync(json);

        public void Close()
        {
            ClientWebSocket socket = _socket;
            CancellationTokenSource cts = _cts;
            _socket = null;
            _cts = null;
            if (socket != null) CloseAfterSendsAsync(_lastSend, socket, cts);
            _lastSend = Task.CompletedTask;
        }

        private void Update()
        {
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
        }

        private void ConnectNativeAsync(string targetUrl)
        {
            if (!Uri.TryCreate(targetUrl, UriKind.Absolute, out Uri uri) ||
                (uri.Scheme != "ws" && uri.Scheme != "wss"))
            {
                RaiseLost();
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
                    EnqueueForSocket(socket, RaiseOpened);
                    await ReceiveLoopAsync(socket, cts.Token).ConfigureAwait(false);
                }
                catch (Exception)
                {
                    // Closing the transport ourselves also ends up here, but by then the socket is no longer current.
                }
                EnqueueForSocket(socket, RaiseLost);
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

        /// <summary>Receives until the connection ends.</summary>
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
                        EnqueueForSocket(socket, () => Received?.Invoke(text));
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
