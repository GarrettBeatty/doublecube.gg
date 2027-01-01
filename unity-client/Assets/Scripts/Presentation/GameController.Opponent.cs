using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Finding an opponent among strangers (docs/MATCHMAKING.md, section 3). The player can do anything else meanwhile,
    /// except play someone online. A match only counts once both have played, so one that comes to nothing leads back
    /// to the search.
    /// </summary>
    public partial class GameController
    {
        private const string SearchNews = "Play something while you wait.";
        private const string QuietNews = "Nobody else is looking right now.\nWe'll keep trying while you play.";

        private OpponentFinder _finder;
        private bool _wasToldItsQuiet;
        private bool _wasGivenNewAccount;

        /// <summary>The opponent who was just found, until the match opens.</summary>
        private FoundOpponent _found;
        private float _opensAt;

        /// <summary>The opponent who hasn't come to the open match yet, and until when they can.</summary>
        private string _awaited;
        private float _awaitedUntil;

        private OpponentFinder Finder
        {
            get
            {
                if (_finder != null) return _finder;
                _finder = gameObject.AddComponent<OpponentFinder>();
                _finder.OnFound += HandleOpponentFound;
                _finder.OnFailed += HandleSearchFailed;
                return _finder;
            }
        }

        private bool IsSearching => _finder != null && _finder.IsSearching;

        private void WireOpponentEvents(bool subscribe)
        {
            if (subscribe)
            {
                _hud.OnFindOpponentClicked += HandleFindOpponent;
                _hud.OnPlayFriendClicked += HandlePlayFriend;
                _hud.OnPlayWhileWaitingClicked += HandlePlayWhileWaiting;
                _hud.OnCancelSearchClicked += HandleCancelSearch;
                _net.OnOpponentAwaited += HandleOpponentAwaited;
                _net.OnCalledOff += HandleCalledOff;
            }
            else
            {
                _hud.OnFindOpponentClicked -= HandleFindOpponent;
                _hud.OnPlayFriendClicked -= HandlePlayFriend;
                _hud.OnPlayWhileWaitingClicked -= HandlePlayWhileWaiting;
                _hud.OnCancelSearchClicked -= HandleCancelSearch;
                _net.OnOpponentAwaited -= HandleOpponentAwaited;
                _net.OnCalledOff -= HandleCalledOff;
            }
        }

        private void UpdateOpponent()
        {
            float now = Time.realtimeSinceStartup;
            _hud.SetSearch(IsSearching ? _finder.Waited : (float?)null);

            if (IsSearching && !_wasToldItsQuiet && _finder.Waited >= OpponentSearch.QuietAfter)
            {
                _wasToldItsQuiet = true;
                if (_hud.IsShowingSearch) _hud.SetSearchNews(QuietNews);
                else if (_session != null) _hud.ShowToast(QuietNews.Replace('\n', ' '), 5f);
            }

            if (_found != null)
            {
                if (now < _opensAt) ShowFoundOpponent(now);
                else OpenFoundMatch();
            }
            else if (_awaited != null)
            {
                ShowAwaitedOpponent(now);
            }
        }

        // ------------------------------------------------------------------
        // Searching
        // ------------------------------------------------------------------

        private void HandlePlayFriend()
        {
            _audio.PlayUiClick();
            _hud.ShowOnlineMenu();
        }

        private void HandleFindOpponent(string playerName)
        {
            _audio.PlayUiClick();
            TutorialStore.WasWelcomed = true;
            _wasGivenNewAccount = false;
            Search(playerName, 0f, SearchNews);
        }

        /// <param name="waited">How long the player has waited before, which keeps their place in line.</param>
        private void Search(string playerName, float waited, string news)
        {
            string server = _net.ServerUrl;
            RunOnlineRequest("Connecting...", MatchApi.EnsurePlayer(server, player =>
            {
                FinishOnlineRequest();
                _wasToldItsQuiet = false;
                Finder.Begin(server, player, playerName, _hud.SearchLengths, waited);
                _hud.SetSearch(waited);
                ShowSearch(news);
            }, HandleRequestFailed));
        }

        private void ShowSearch(string news)
        {
            _hud.ShowSearch(news, LocalGameStore.LoadMatch() == null ? "PLAY THE COMPUTER" : "GO ON WITH YOUR MATCH");
        }

        private void StopSearching()
        {
            if (_finder != null) _finder.Stop();
            _found = null;
            _awaited = null;
            _hud.SetSearch(null);
        }

        /// <summary>An unfinished match comes first, because starting another one would lose it.</summary>
        private void HandlePlayWhileWaiting()
        {
            _audio.PlayUiClick();
            if (LocalGameStore.LoadMatch() == null) StartVsAIMatch(_hud.SelectedLevel);
            else ResumeSavedMatch();
        }

        private void HandleCancelSearch()
        {
            _audio.PlayUiClick();
            StopSearching();
            if (_hud.IsShowingSearch) _hud.ShowNewMatchMenu();
        }

        private void HandleSearchFailed(string code, string message)
        {
            _hud.SetSearch(null);
            if (code == "UNKNOWN_PLAYER" && !_wasGivenNewAccount && _hud.IsShowingSearch)
            {
                // The server has never heard of this player, such as a local one that was restarted. Start over.
                _wasGivenNewAccount = true;
                PlayerAccount.Forget(_net.ServerUrl);
                Search(_hud.PlayerName, 0f, SearchNews);
                return;
            }
            if (_hud.IsShowingSearch) _hud.ShowNewMatchMenu(message);
            else _hud.ShowToast(message, 4f);
        }

        // ------------------------------------------------------------------
        // Someone was found
        // ------------------------------------------------------------------

        private void HandleOpponentFound(FoundOpponent opponent)
        {
            _audio.PlayTurnChime();
            _hud.SetSearch(null);
            _hud.CloseNonBlockingModals();
            _lastOpened = opponent.RoomCode;
            _found = opponent;
            _opensAt = Time.realtimeSinceStartup + OpponentSearch.CountdownSeconds;
            ShowFoundOpponent(Time.realtimeSinceStartup);
        }

        private void ShowFoundOpponent(float now)
        {
            string points = _found.MatchLength == 1 ? "1 point" : $"{_found.MatchLength} points";
            string saved = _session is LocalSession ? "\nYour game here is saved for later." : "";
            _hud.ShowConnectionDialog($"FOUND {_found.Name.ToUpperInvariant()}!",
                $"Your match to {points} opens in {MatchClock.WholeSeconds(_opensAt - now)}...{saved}", "NOT NOW");
        }

        private void OpenFoundMatch()
        {
            FoundOpponent opponent = _found;
            _found = null;
            OpenSeat(opponent.RoomCode, opponent.SeatToken, hasStarted: true);
        }

        private void HandleOpponentAwaited(string name, float seconds)
        {
            _awaited = name;
            _awaitedUntil = Time.realtimeSinceStartup + seconds;
            ShowAwaitedOpponent(Time.realtimeSinceStartup);
        }

        private void ShowAwaitedOpponent(float now)
        {
            int left = Mathf.Max(0, MatchClock.WholeSeconds(_awaitedUntil - now));
            _hud.ShowConnectionDialog("ALMOST THERE", $"Waiting for {_awaited} to open the match...  {MatchClock.Format(left)}", LeaveLabel);
        }

        /// <summary>The player doesn't want the match that is about to open, and goes on with what they were doing.</summary>
        private bool TurnDownOpponent()
        {
            if (_found == null) return false;
            _givenUp.Add(_found.RoomCode);
            _found = null;
            _hud.HideConnectionDialog();
            if (_hud.IsShowingSearch) _hud.ShowNewMatchMenu();
            return true;
        }

        /// <summary>The player leaves before the opponent has come, which the opponent finds out at once.</summary>
        private void StopAwaiting()
        {
            if (_awaited != null) _net.Leave();
            _awaited = null;
        }

        private void HandleCalledOff(bool opponentWasAway)
        {
            string opponent = _awaited ?? (_session as OnlineSession)?.OpponentName ?? "Your opponent";
            _awaited = null;
            CloseSession();
            _hud.SetNotice(null);
            _hud.CloseNonBlockingModals();
            _hud.HideConnectionDialog();
            ClearMoveTrail();
            _hud.ShowTitleScreen();
            _audio.PlayTurnChime();

            if (opponentWasAway)
            {
                float waited = _finder != null ? _finder.Waited : 0f;
                _hud.ShowNewMatchMenu();
                Search(_hud.PlayerName, waited, $"{opponent} wasn't there, so nobody loses.\nWe're looking for someone else.");
                return;
            }
            _hud.ShowConnectionDialog("MATCH CALLED OFF", "You didn't play in time, so the match was called off.\nNobody loses.", "OK");
        }
    }
}
