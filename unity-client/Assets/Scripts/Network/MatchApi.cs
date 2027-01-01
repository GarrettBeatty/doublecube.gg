using System;
using System.Collections;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;
using DoubleCube.Core;

namespace DoubleCube.Network
{
    /// <summary>
    /// The server's HTTP API, for the player's matches and getting a seat in new ones. Playing happens over
    /// <see cref="BackgammonNetClient"/>. Every call is a coroutine that ends in either done, or failed with words to
    /// show the player.
    /// </summary>
    public static class MatchApi
    {
        private const int TimeoutSeconds = 12;

        public static IEnumerator Create(string server, string playerName, int matchLength, bool hasClock, Action<SeatGrant> done, Action<string> failed)
        {
            return SendAsPlayer(server, "matches", new CreateMatchRequest { playerName = playerName, matchLength = matchLength, hasClock = hasClock }, done, failed);
        }

        public static IEnumerator LookUp(string server, string code, Action<MatchInfo> done, Action<string> failed)
        {
            return Send(server, $"matches/{code}", null, null, done, (_, message) => failed(message));
        }

        public static IEnumerator Join(string server, string code, string playerName, string diceHash, Action<SeatGrant> done, Action<string> failed)
        {
            var request = new JoinMatchRequest { playerName = playerName };
            if (!string.IsNullOrEmpty(diceHash))
            {
                request.diceHash = diceHash;
                request.diceSeed = DiceNotes.SeedFor(diceHash);
            }
            return SendAsPlayer(server, $"matches/{code}/join", request, done, failed);
        }

        /// <summary>The player's own matches.</summary>
        public static IEnumerator List(string server, Action<MatchList> done, Action<string> failed)
        {
            return SendAsPlayer(server, "matches", null, done, failed);
        }

        /// <summary>Takes a match that is over off the player's list.</summary>
        public static IEnumerator Clear(string server, string code, Action<MatchList> done, Action<string> failed)
        {
            return SendAsPlayer(server, $"matches/{code}/clear", new EmptyRequest(), done, failed);
        }

        /// <summary>The player's results in finished online games.</summary>
        public static IEnumerator LoadResults(string server, Action<PlayerResults> done, Action<string> failed)
        {
            return SendAsPlayer(server, "profile", null, done, failed);
        }

        /// <summary>Deletes the player from the server for good, and then from this device.</summary>
        public static IEnumerator DeletePlayer(string server, Action done, Action<string> failed)
        {
            PlayerCredentials player = PlayerAccount.Load(server);
            return Send<EmptyRequest>(server, "players", null, player, _ => Finish(), (code, message) =>
            {
                // Already gone, such as when the answer to an earlier try got lost
                if (code == "UNKNOWN_PLAYER") Finish();
                else failed(message);
            }, "DELETE");

            void Finish()
            {
                PlayerAccount.Forget(server);
                done();
            }
        }

        /// <summary>Asks for a sign-in. It goes on at the address in the answer.</summary>
        public static IEnumerator StartSignIn(string server, Action<SignInStart> done, Action<string> failed)
        {
            return Send(server, "sign-in", new EmptyRequest(), null, done, (_, message) => failed(message));
        }

        /// <summary>
        /// Finishes a sign-in, and keeps who this device plays as from now on. That can be another player than before,
        /// who then has this device's matches too.
        /// </summary>
        public static IEnumerator FinishSignIn(string server, string ticket, string code, Action done, Action<string> failed)
        {
            var request = new FinishSignInRequest { ticket = ticket, code = code };
            PlayerCredentials player = PlayerAccount.Load(server);
            bool isUnknown = false;
            yield return Send<PlayerCredentials>(server, "sign-in/finish", request, player, Finish, (error, message) =>
            {
                isUnknown = error == "UNKNOWN_PLAYER" && player != null;
                if (!isUnknown) failed(message);
            });
            // The player from before is gone, such as after deleting the profile on another device. That's no obstacle.
            if (isUnknown) yield return Send<PlayerCredentials>(server, "sign-in/finish", request, null, Finish, (_, message) => failed(message));

            void Finish(PlayerCredentials signedIn)
            {
                PlayerAccount.Save(server, signedIn);
                done();
            }
        }

        /// <summary>The player's finished games, newest first and without their moves.</summary>
        /// <param name="after">The ID of the last game on the page before, or null for the first page.</param>
        public static IEnumerator ListGames(string server, string after, Action<OnlineGameList> done, Action<string> failed)
        {
            return SendAsPlayer(server, after == null ? "games" : $"games?after={after}", null, done, failed);
        }

        /// <summary>One of the player's finished games, with its moves.</summary>
        public static IEnumerator LoadGame(string server, string id, Action<OnlineGame> done, Action<string> failed)
        {
            return SendAsPlayer(server, $"games/{id}", null, done, failed);
        }

        /// <summary>The finished games of a match, for anyone with its link.</summary>
        public static IEnumerator ListSharedGames(string server, string code, Action<SharedGameList> done, Action<string> failed)
        {
            return Send(server, $"matches/{code}/games", null, null, done, (_, message) => failed(message));
        }

        /// <summary>One of them, with its moves.</summary>
        public static IEnumerator LoadSharedGame(string server, string code, int number, Action<SharedGame> done, Action<string> failed)
        {
            return Send(server, $"matches/{code}/games/{number}", null, null, done, (_, message) => failed(message));
        }

        /// <summary>Tells the server that a game is open, and gets how many are.</summary>
        /// <param name="session">A random ID that is only used until the game closes.</param>
        public static IEnumerator CheckIn(string server, string session, Action<PresenceInfo> done)
        {
            return Send(server, "presence", new PresenceRequest { session = session }, null, done, (_, __) => { });
        }

        /// <summary>Makes sure that the server knows who this is, for whatever isn't a request to this API.</summary>
        public static IEnumerator EnsurePlayer(string server, Action<PlayerCredentials> done, Action<string> failed)
        {
            PlayerCredentials player = PlayerAccount.Load(server);
            if (player == null)
            {
                string problem = null;
                yield return Send<PlayerCredentials>(server, "players", new EmptyRequest(), null,
                    created => PlayerAccount.Save(server, player = created), (_, message) => problem = message);
                if (player == null)
                {
                    failed(problem);
                    yield break;
                }
            }
            done(player);
        }

        /// <summary>Sends a request that needs a player, who is made up the first time.</summary>
        private static IEnumerator SendAsPlayer<T>(string server, string path, object body, Action<T> done, Action<string> failed) where T : class
        {
            bool isRetry = false;
            for (;;)
            {
                PlayerCredentials player = null;
                yield return EnsurePlayer(server, known => player = known, failed);
                if (player == null) yield break;

                bool isUnknown = false;
                yield return Send(server, path, body, player, done, (code, message) =>
                {
                    isUnknown = code == "UNKNOWN_PLAYER" && !isRetry;
                    if (!isUnknown) failed(message);
                });
                if (!isUnknown) yield break;
                if (!PlayerAccount.Exists(server))
                {
                    // The player deleted their profile while this was on its way, so it mustn't make them a new one.
                    failed("Your profile was deleted.");
                    yield break;
                }

                // The server has never heard of this player, such as a local one that was restarted. Start over, unless
                // the player has signed in as another one meanwhile.
                if (PlayerAccount.Load(server).playerId == player.playerId) PlayerAccount.Forget(server);
                isRetry = true;
            }
        }

        /// <param name="failed">Gets the server's error code, or null when there was none, and words for the player.</param>
        private static IEnumerator Send<T>(string server, string path, object body, PlayerCredentials player,
            Action<T> done, Action<string, string> failed, string method = null) where T : class
        {
            using (var request = new UnityWebRequest($"{server}/api/{path}", method ?? (body == null ? "GET" : "POST"), new DownloadHandlerBuffer(), null))
            {
                request.timeout = TimeoutSeconds;
                if (player != null) request.SetRequestHeader("Authorization", $"Bearer {player.playerId}.{player.secret}");
                if (body != null)
                {
                    request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(JsonUtility.ToJson(body))) { contentType = "application/json" };
                }
                yield return request.SendWebRequest();

                string text = request.downloadHandler.text;
                if (request.result == UnityWebRequest.Result.Success)
                {
                    T answer = Read<T>(text);
                    if (answer != null) done(answer);
                    else failed(null, "The server gave an unexpected answer. Please try again.");
                }
                else if (request.result == UnityWebRequest.Result.ProtocolError)
                {
                    ApiError error = Read<ApiError>(text);
                    failed(error?.code, string.IsNullOrEmpty(error?.message)
                        ? "Online play isn't available right now. Please try again later."
                        : error.message);
                }
                else
                {
                    failed(null, "Can't reach the server. Check your connection and try again.");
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
