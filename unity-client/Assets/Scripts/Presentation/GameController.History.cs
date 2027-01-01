using System.Collections.Generic;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// The list of finished games, and opening one of them. Games played on this device are there at once, and online
    /// games are added as the server lists them.
    /// </summary>
    public partial class GameController
    {
        // Null when the player has never been online
        private OnlineHistory _onlineHistory;
        private List<HistoryGame> _historyGames = new List<HistoryGame>();
        private bool _isLoadingHistory;
        /// <summary>Set once the server couldn't be asked. The next try is when the history is opened again.</summary>
        private bool _hasHistoryFailed;
        /// <summary>What went wrong last, or null.</summary>
        private string _historyProblem;

        /// <summary>The online game whose moves are being fetched to open it.</summary>
        private string _openingGame;

        private void HandleOpenHistory()
        {
            _audio.PlayUiClick();
            _sharedCode = null;
            PlayerCredentials player = PlayerAccount.Load(_net.ServerUrl);
            _onlineHistory = player == null ? null : OnlineGameStore.LoadHistory(player.playerId);
            _isLoadingHistory = false;
            _hasHistoryFailed = false;
            ShowHistory();
            LoadOnlineGames();
        }

        /// <summary>Shows what is known so far.</summary>
        private void ShowHistory()
        {
            if (_sharedCode != null)
            {
                ShowSharedGames();
                return;
            }
            _historyProblem = null;
            _openingGame = null;
            RefreshHistory();
        }

        private void RefreshHistory()
        {
            _historyGames = HistoryGame.Merge(LocalGameStore.LoadGames(), _onlineHistory?.Games ?? new OnlineGame[0]);
            _hud.ShowHistory(_historyGames);
            ShowHistoryStatus();
        }

        private void ShowHistoryStatus()
        {
            _hud.SetHistoryStatus(_openingGame != null ? "Loading the game..."
                : _historyProblem ?? (_isLoadingHistory ? "Loading your online games..." : ""));
        }

        /// <summary>Asks the server for the newest online games, or the ones before those it has listed.</summary>
        private void LoadOnlineGames()
        {
            OnlineHistory history = _onlineHistory;
            if (history == null || _isLoadingHistory || !history.HasMore) return;
            _isLoadingHistory = true;
            ShowHistoryStatus();
            StartCoroutine(MatchApi.ListGames(_net.ServerUrl, history.ListedUntil, page =>
            {
                if (!PlayerAccount.Exists(_net.ServerUrl)) return; // The profile was deleted in the meantime.
                history.Add(page);
                OnlineGameStore.SaveHistory(history);
                if (_onlineHistory != history) return; // Opened again in the meantime
                _isLoadingHistory = false;
                if (_hud.IsHistoryOpen) RefreshHistory();
            }, message =>
            {
                if (_onlineHistory != history) return;
                _isLoadingHistory = false;
                _hasHistoryFailed = true;
                _historyProblem = message;
                ShowHistoryStatus();
            }));
        }

        /// <param name="shown">How many games the list has up to the end of the page on screen.</param>
        private void HandleHistoryPageShown(int shown)
        {
            if (_onlineHistory?.ListedUntil == null || _hasHistoryFailed) return;
            // Older games have to be there before the next page is opened.
            int listed = _historyGames.FindIndex(game => game.Online?.id == _onlineHistory.ListedUntil);
            if (listed < shown + GameHUD.HistoryRowsPerPage) LoadOnlineGames();
        }

        private void HandleHistoryGameClicked(HistoryGame game)
        {
            _audio.PlayUiClick();
            if (game.SharedNumber > 0)
            {
                HandleSharedGameClicked(game);
                return;
            }
            OnlineGame online = game.Online;
            GameRecord record = online == null ? game.Record : OnlineGameStore.LoadGame(online);
            if (record != null)
            {
                OpenReplay(record, online?.Color, InviteCode.GamePath(online?.id));
                return;
            }

            _openingGame = online.id;
            _historyProblem = null;
            ShowHistoryStatus();
            StartCoroutine(MatchApi.LoadGame(_net.ServerUrl, online.id, loaded =>
            {
                if (!PlayerAccount.Exists(_net.ServerUrl)) return;
                bool isPlayable = loaded.record != null && loaded.record.IsPlayable;
                if (isPlayable) OnlineGameStore.SaveGame(loaded);
                if (_openingGame != online.id) return;
                _openingGame = null;
                ShowHistoryStatus();
                if (!_hud.IsHistoryOpen) return;
                if (isPlayable) OpenReplay(loaded.record, loaded.Color, InviteCode.GamePath(online.id));
                else ShowDamagedRecording();
            }, message =>
            {
                if (_openingGame != online.id) return;
                _openingGame = null;
                _historyProblem = message;
                ShowHistoryStatus();
            }));
        }

        /// <param name="viewer">Whose game this was, if the recording doesn't say.</param>
        /// <param name="path">The end of the link to it, or null when it has none.</param>
        private void OpenReplay(GameRecord record, PlayerColor? viewer, string path)
        {
            ReplaySession replay = record != null && record.IsPlayable ? ReplaySession.Create(record, viewer) : null;
            if (replay == null)
            {
                ShowDamagedRecording();
                return;
            }
            // In browsers the history also opens from the menu of a match.
            AskBeforeLeaving("WATCH", () =>
            {
                OpenSession(replay);
                _replayPath = path;
                replay.Begin();
            });
        }

        private void ShowDamagedRecording()
        {
            _hud.ShowHistoryMessage("This recording is damaged and can't be played.");
        }
    }
}
