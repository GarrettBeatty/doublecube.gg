using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// The link to a match, which leads to the same one for good: the address bar shows it while the match or one of its
    /// games is open, and after the match it opens the recordings, for anyone who has it.
    /// </summary>
    public partial class GameController
    {
        private const int LastGameTries = 5;

        /// <summary>The match whose games the list shows, or null for the player's own history.</summary>
        private string _sharedCode;
        private List<HistoryGame> _sharedGames;

        /// <summary>The end of the link to the recording on screen, or null when it has none.</summary>
        private string _replayPath;

        private string _addressShown;
        private bool _isFetchingLastGame;

        private void UpdateAddress()
        {
            string path = PathOnScreen();
            if (path == _addressShown) return;
            _addressShown = path;
            if (path == null) WebPage.ShowHomeUrl();
            else WebPage.ShowMatchUrl(path);
        }

        private string PathOnScreen()
        {
            if (_session is ReplaySession) return _replayPath;
            if (_session is ServerSession server) return server.RoomCode;
            if (_session != null) return null;
            if (_hud.IsHistoryOpen && _sharedCode != null) return _sharedCode;
            return _net.RoomCode ?? _hud.InvitationOnScreen;
        }

        // ------------------------------------------------------------------
        // Opening a finished match from its link
        // ------------------------------------------------------------------

        private void ShowSharedMatch(string code, SharedGame[] games)
        {
            _returnsHome = WebPage.HasHomePage;
            _sharedCode = code;
            KeepSharedGames(code, games);
            ShowSharedGames();
            if (_sharedGames.Count == 1) HandleSharedGameClicked(_sharedGames[0]);
        }

        private void KeepSharedGames(string code, SharedGame[] games)
        {
            if (_sharedCode != code || games == null || games.Length == 0) return;
            _sharedGames = new List<HistoryGame>();
            foreach (SharedGame game in games) _sharedGames.Add(HistoryGame.Shared(game.record, game.number));
            if (_hud.IsHistoryOpen && _openingGame == null) ShowSharedGames();
        }

        private void ShowSharedGames()
        {
            // The player's own games may still be loading, and don't belong in this list.
            _onlineHistory = null;
            _isLoadingHistory = false;
            _historyProblem = null;
            _openingGame = null;
            GameRecord last = _sharedGames[_sharedGames.Count - 1].Record;
            _hud.ShowHistory(_sharedGames, $"{last.whiteName} vs {last.blackName}");
            ShowHistoryStatus();
        }

        private void HandleSharedGameClicked(HistoryGame game)
        {
            string code = _sharedCode;
            string id = $"{code}:{game.SharedNumber}";
            _openingGame = id;
            _historyProblem = null;
            ShowHistoryStatus();
            StartCoroutine(MatchApi.LoadSharedGame(_net.ServerUrl, code, game.SharedNumber, loaded =>
            {
                if (_openingGame != id) return;
                _openingGame = null;
                ShowHistoryStatus();
                if (_hud.IsHistoryOpen) OpenSharedGame(code, game.SharedNumber, loaded.record);
            }, message =>
            {
                if (_openingGame != id) return;
                _openingGame = null;
                _historyProblem = message;
                ShowHistoryStatus();
            }));
        }

        private void OpenSharedGame(string code, int number, GameRecord record)
        {
            OpenReplay(record, OwnColorIn($"{code}:{number}"), $"{code}/{number}");
        }

        /// <summary>The color this player had in a game, or null when it was someone else's or isn't known here.</summary>
        private PlayerColor? OwnColorIn(string gameId)
        {
            PlayerCredentials player = PlayerAccount.Load(_net.ServerUrl);
            if (player == null) return null;
            foreach (OnlineGame game in OnlineGameStore.LoadHistory(player.playerId).Games)
            {
                if (game.id == gameId) return game.Color;
            }
            return null;
        }

        // ------------------------------------------------------------------
        // Replaying an online match that was just decided
        // ------------------------------------------------------------------

        /// <summary>The server needs a moment to store a game, so this asks more than once.</summary>
        private IEnumerator FetchLastGame(ServerSession session, bool playing)
        {
            _isFetchingLastGame = true;
            string path = session.LastGamePath;
            int number = int.Parse(path.Substring(path.IndexOf('/') + 1));
            GameRecord record = null;
            _hud.ShowToast("Loading the game...", 2f);
            for (int i = 0; i < LastGameTries && record == null; i++)
            {
                if (i > 0) yield return new WaitForSecondsRealtime(1f);
                yield return MatchApi.LoadSharedGame(_net.ServerUrl, session.RoomCode, number, game => record = game.record, _ => { });
            }
            _isFetchingLastGame = false;
            if (_session != session || session.LastGamePath != path) yield break;

            ReplaySession replay = record == null ? null
                : ReplaySession.Create(record, session is OnlineSession ? session.NearSide : (PlayerColor?)null);
            if (replay == null) _hud.ShowToast("This game couldn't be loaded. It will be in your game history.", 3f);
            else OpenReplayOfSession(replay, path, playing);
        }
    }
}
