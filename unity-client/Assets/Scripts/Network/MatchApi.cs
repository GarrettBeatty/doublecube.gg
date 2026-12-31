using System;
using System.Collections;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

namespace DoubleCube.Network
{
    /// <summary>
    /// The server's HTTP API, for getting a seat in a match. Playing happens over <see cref="BackgammonNetClient"/>.
    /// Every call is a coroutine that ends in either done, or failed with words to show the player.
    /// </summary>
    public static class MatchApi
    {
        private const int TimeoutSeconds = 12;

        public static IEnumerator Create(string server, string playerName, int matchLength, Action<SeatGrant> done, Action<string> failed)
        {
            return Send(server, "", new CreateMatchRequest { playerName = playerName, matchLength = matchLength }, done, failed);
        }

        public static IEnumerator LookUp(string server, string code, Action<MatchInfo> done, Action<string> failed)
        {
            return Send(server, "/" + code, null, done, failed);
        }

        public static IEnumerator Join(string server, string code, string playerName, Action<SeatGrant> done, Action<string> failed)
        {
            return Send(server, $"/{code}/join", new JoinMatchRequest { playerName = playerName }, done, failed);
        }

        private static IEnumerator Send<T>(string server, string path, object body, Action<T> done, Action<string> failed) where T : class
        {
            string url = server + "/api/matches" + path;
            using (var request = new UnityWebRequest(url, body == null ? "GET" : "POST", new DownloadHandlerBuffer(), null))
            {
                request.timeout = TimeoutSeconds;
                if (body != null)
                {
                    // Plain text, because browsers ask the server for permission first when it's called JSON.
                    request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(JsonUtility.ToJson(body))) { contentType = "text/plain" };
                }
                yield return request.SendWebRequest();

                string text = request.downloadHandler.text;
                if (request.result == UnityWebRequest.Result.Success)
                {
                    T answer = Read<T>(text);
                    if (answer != null) done(answer);
                    else failed("The server gave an unexpected answer. Please try again.");
                }
                else if (request.result == UnityWebRequest.Result.ProtocolError)
                {
                    string message = Read<ApiError>(text)?.message;
                    failed(string.IsNullOrEmpty(message) ? "Online play isn't available right now. Please try again later." : message);
                }
                else
                {
                    failed("Can't reach the server. Check your connection and try again.");
                }
            }
        }

        private static T Read<T>(string json) where T : class
        {
            try
            {
                return JsonUtility.FromJson<T>(json);
            }
            catch (ArgumentException)
            {
                return null; // Not JSON, such as an error page from something in between.
            }
        }
    }
}
