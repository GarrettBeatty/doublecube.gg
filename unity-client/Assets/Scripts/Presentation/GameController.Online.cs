using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Playing and watching online: inviting a friend, joining from a link or code, and going back and forth between matches. One
    /// match is open at a time. The server keeps the others, and is asked now and then whether anything happened there.
    /// </summary>
    public partial class GameController
    {
        private const float MatchRefreshSeconds = 15f;
        private const float CheckInSeconds = 30f;

        private Coroutine _onlineRequest;

        // The player's matches, or null until the server has been asked
        private OnlineMatch[] _onlineMatches;
        private bool _isRefreshingMatches;
        private float _matchRefreshTimer = MatchRefreshSeconds;

        // Matches this player has ended, which the server may not know yet when it is asked for the list
        private readonly HashSet<string> _givenUp = new HashSet<string>();

        // The match that was open most recently, whose state is no news to the player
        private string _lastOpened;

        private readonly string _checkInSession = Guid.NewGuid().ToString();
        private float _checkInTimer;

        /// <summary>The hash of the first game's dice in the match that the player is invited to.</summary>
        private string _invitationDiceHash;

        private void WireOnlineEvents(bool subscribe)
        {
            WireChatEvents(subscribe);
            WireProfileEvents(subscribe);
            WireOpponentEvents(subscribe);
            if (subscribe)
            {
                _hud.OnPlayOnlineClicked += HandlePlayOnline;
                _hud.OnInviteClicked += HandleInvite;
                _hud.OnCodeEntered += HandleCodeEntered;
                _hud.OnJoinInviteClicked += HandleJoinInvite;
                _hud.OnCopyInviteClicked += HandleCopyInvite;
                _hud.OnShareInviteClicked += HandleShareInvite;
                _hud.OnCloseInviteClicked += HandleCloseInvite;
                _hud.OnOnlineBackClicked += HandleOnlineBack;
                _hud.OnMatchClicked += HandleMatchClicked;
                _hud.OnNewOnlineMatchClicked += HandleNewOnlineMatch;
                _hud.OnEndMatchRequested += HandleEndMatchRequested;
                _hud.OnWatchMatchClicked += HandleWatchMatch;
                _hud.OnShareWatchLinkClicked += HandleShareWatchLink;

                _net.OnInviteChanged += HandleInviteChanged;
                _net.OnMatchStarted += HandleNetMatchStarted;
                _net.OnMatchResumed += HandleNetMatchResumed;
                _net.OnReconnectFailed += HandleNetReconnectFailed;
                _net.OnWatching += HandleNetWatching;
            }
            else
            {
                _hud.OnPlayOnlineClicked -= HandlePlayOnline;
                _hud.OnInviteClicked -= HandleInvite;
                _hud.OnCodeEntered -= HandleCodeEntered;
                _hud.OnJoinInviteClicked -= HandleJoinInvite;
                _hud.OnCopyInviteClicked -= HandleCopyInvite;
                _hud.OnShareInviteClicked -= HandleShareInvite;
                _hud.OnCloseInviteClicked -= HandleCloseInvite;
                _hud.OnOnlineBackClicked -= HandleOnlineBack;
                _hud.OnMatchClicked -= HandleMatchClicked;
                _hud.OnNewOnlineMatchClicked -= HandleNewOnlineMatch;
                _hud.OnEndMatchRequested -= HandleEndMatchRequested;
                _hud.OnWatchMatchClicked -= HandleWatchMatch;
                _hud.OnShareWatchLinkClicked -= HandleShareWatchLink;

                _net.OnInviteChanged -= HandleInviteChanged;
                _net.OnMatchStarted -= HandleNetMatchStarted;
                _net.OnMatchResumed -= HandleNetMatchResumed;
                _net.OnReconnectFailed -= HandleNetReconnectFailed;
                _net.OnWatching -= HandleNetWatching;
            }
        }

        private void UpdateOnline(float deltaTime)
        {
            UpdateOpponent();

            _matchRefreshTimer -= deltaTime;
            if (_matchRefreshTimer <= 0f)
            {
                _matchRefreshTimer = MatchRefreshSeconds;
                if (_onlineMatches == null || _onlineMatches.Length > 0) RefreshOnlineMatches();
            }

            _checkInTimer -= deltaTime;
            if (_checkInTimer <= 0f)
            {
                _checkInTimer = CheckInSeconds;
                StartCoroutine(MatchApi.CheckIn(_net.ServerUrl, _checkInSession, HandleCheckedIn));
            }
        }

        private void HandleCheckedIn(PresenceInfo info)
        {
            _hud.SetPlayersOnline(info.playersOnline);
            _hud.OffersOpponents = info.findsOpponents;
            _hud.OffersSignIn = WebPage.CanComeBack && info.signInWith != null && Array.IndexOf(info.signInWith, GoogleProvider) >= 0;
        }

        // ------------------------------------------------------------------
        // The player's matches
        // ------------------------------------------------------------------

        private void RefreshOnlineMatches()
        {
            if (_isRefreshingMatches || _isSigningIn || !PlayerAccount.Exists(_net.ServerUrl)) return;
            _isRefreshingMatches = true;
            _matchRefreshTimer = MatchRefreshSeconds;
            StartCoroutine(MatchApi.List(_net.ServerUrl, HandleMatchesLoaded, _ => _isRefreshingMatches = false));
        }

        private void ClearMatch(string code)
        {
            StartCoroutine(MatchApi.Clear(_net.ServerUrl, code, HandleMatchesLoaded, _ => { }));
        }

        private void HandleMatchesLoaded(MatchList list)
        {
            _isRefreshingMatches = false;
            if (!PlayerAccount.Exists(_net.ServerUrl)) return; // Deleted in the meantime
            OnlineMatch[] matches = Array.FindAll(list.matches, match => !_givenUp.Contains(match.roomCode));
            Array.Sort(matches, OnlineMatch.Compare);
            OnlineMatchNews news = OnlineMatchNews.Between(_onlineMatches ?? matches, matches,
                code => code == _net.RoomCode || code == _lastOpened);
            _onlineMatches = matches;
            _lastOpened = _net.RoomCode;
            _hud.SetOnlineMatches(matches);
            TellNews(news);
        }

        private void TellNews(OnlineMatchNews news)
        {
            if (news.Joined.Count == 0 && news.YourTurn.Count == 0) return;
            _audio.PlayTurnChime();

            if (news.Joined.Count > 0)
            {
                OnlineMatch match = news.Joined[0];
                // Don't interrupt a match against someone else, or whatever is being answered right now.
                if (_session is ServerSession || _hud.IsAnyModalOpen()) _hud.ShowToast($"{match.opponentName} joined your match.", 4f);
                else AskToOpenMatch(match);
                return;
            }
            _hud.ShowToast(news.YourTurn.Count == 1
                ? $"It's your turn against {news.YourTurn[0].opponentName}."
                : $"It's your turn in {news.YourTurn.Count} matches.", 4f);
        }

        private void AskToOpenMatch(OnlineMatch match)
        {
            string saved = _session is LocalSession ? "\nYour game here is saved for later."
                : _session is TutorialSession ? "\nYou can finish the lesson later." : "";
            _hud.ShowQuestion("YOUR FRIEND IS HERE", $"{match.opponentName} joined your match.{saved}",
                "PLAY", () => OpenMatch(match), "LATER", null);
        }

        private void HandleMatchClicked(OnlineMatch match)
        {
            _audio.PlayUiClick();
            if (match.IsClosed) ClearMatch(match.roomCode);
            else OpenMatch(match);
        }

        private void OpenMatch(OnlineMatch match)
        {
            OpenSeat(match.roomCode, match.seatToken, hasStarted: !match.IsWaiting);
        }

        private void OpenSeat(string code, string seatToken, bool hasStarted)
        {
            StayInGame();
            // Nobody can play two people at once, but an invite can stay open during a search.
            if (hasStarted) StopSearching();
            CloseSession();
            _lastOpened = code;
            _net.TakeSeat(code, seatToken, hasStarted);
            if (hasStarted) _hud.ShowConnectionDialog("OPENING YOUR MATCH", "Connecting...", LeaveLabel);
            else ShowInvite();
        }

        private void HandleEndMatchRequested()
        {
            var session = _session as OnlineSession;
            if (session == null) return;
            bool isLoss = session.IsLostByLeaving;
            string opponent = session.NameOf(_net.LocalColor.Opponent());
            string effect = isLoss ? $"You lose it, and {opponent} wins."
                          : session.Match.IsOver ? "It's already decided, so this only closes it."
                          : session.Clock != null && session.Clock.IsStarting ? "It hasn't really begun, so nobody loses."
                          : $"{opponent} hasn't been here yet, so nobody loses.";
            string advice = session.IsTimed ? "" : "\nTo take a break, just leave without giving up.";
            _hud.ShowConfirm("GIVE UP THIS MATCH?", effect + advice, "GIVE UP", () =>
            {
                if (_session != session) return;
                if (session.IsLostByLeaving != isLoss)
                {
                    // The opponent arrived while the question was open.
                    HandleEndMatchRequested();
                    return;
                }
                if (!_net.IsConnected)
                {
                    _hud.ShowToast("There's no connection right now. Please try again.", 3f);
                    return;
                }
                _givenUp.Add(session.RoomCode);
                session.GiveUp();
                HandleReturnToMenu();
            });
        }

        // ------------------------------------------------------------------
        // The online screen
        // ------------------------------------------------------------------

        private void HandlePlayOnline()
        {
            _audio.PlayUiClick();
            _net.Disconnect();
            if (IsSearching) ShowSearch(_wasToldItsQuiet ? QuietNews : SearchNews);
            else if (_onlineMatches != null && _onlineMatches.Length > 0) _hud.ShowMatchList();
            else _hud.ShowNewMatchMenu();
        }

        private void HandleNewOnlineMatch()
        {
            _audio.PlayUiClick();
            _hud.ShowNewMatchMenu();
        }

        private void HandleInvite(string playerName)
        {
            _audio.PlayUiClick();
            int length = _hud.SelectedMatchLength;
            RunOnlineRequest("Making your invite...", MatchApi.Create(_net.ServerUrl, playerName, length, _hud.WantsClock,
                grant => TakeSeat(grant, hasStarted: false), HandleRequestFailed));
        }

        private void HandleCodeEntered(string text)
        {
            _audio.PlayUiClick();
            string code = InviteCode.Parse(text);
            if (code == null) _hud.SetOnlineStatus("A code has 8 letters and numbers, like ABCD2345.");
            else OpenInvite(code, InviteCode.GameNumberFromLink(text));
        }

        /// <param name="gameNumber">Opens that finished game of the match, unless it is 0.</param>
        private void OpenInvite(string code, int gameNumber)
        {
            _hud.ShowOnlineMenu();
            RunOnlineRequest("Looking for the match...", gameNumber > 0 ? FindGame(code, gameNumber) : FindMatch(code));
        }

        private IEnumerator FindGame(string code, int number)
        {
            yield return MatchApi.LoadSharedGame(_net.ServerUrl, code, number, game =>
            {
                FinishOnlineRequest();
                _returnsHome = WebPage.HasHomePage;
                // Afterwards, the list of this match's games comes up.
                _sharedCode = code;
                _sharedGames = new List<HistoryGame> { HistoryGame.Shared(game.record, number) };
                OpenSharedGame(code, number, game.record);
                _isOnlyReplay = WebPage.CameFromGames && _session is ReplaySession;
            }, HandleRequestFailed);
            if (_sharedCode == code) yield return MatchApi.ListSharedGames(_net.ServerUrl, code, list => KeepSharedGames(code, list.games), _ => { });
        }

        private IEnumerator FindMatch(string code)
        {
            // Following the link to your own match just brings you back to it.
            if (PlayerAccount.Exists(_net.ServerUrl)) yield return MatchApi.List(_net.ServerUrl, HandleMatchesLoaded, _ => { });
            OnlineMatch mine = _onlineMatches == null ? null : Array.Find(_onlineMatches, match => match.roomCode == code && !match.IsClosed);
            if (mine != null)
            {
                FinishOnlineRequest();
                OpenMatch(mine);
                yield break;
            }

            MatchInfo info = null;
            string problem = null;
            yield return MatchApi.LookUp(_net.ServerUrl, code, found => info = found, message => problem = message);
            if (info == null || info.isOver)
            {
                SharedGame[] games = null;
                yield return MatchApi.ListSharedGames(_net.ServerUrl, code, list => games = list.games, _ => { });
                if (games != null && games.Length > 0)
                {
                    FinishOnlineRequest();
                    ShowSharedMatch(code, games);
                    yield break;
                }
            }
            if (info == null)
            {
                HandleRequestFailed(problem);
                yield break;
            }
            FinishOnlineRequest();
            _invitationDiceHash = info.nextDiceHash;
            if (info.isOpen) _hud.ShowInvitation(info.roomCode, info.hostName, info.matchLength, info.hasClock);
            else _hud.ShowWatchOffer(info.roomCode, info.hostName, info.guestName, info.matchLength);
        }

        private void HandleJoinInvite(string code, string playerName)
        {
            _audio.PlayUiClick();
            RunOnlineRequest("Joining...", MatchApi.Join(_net.ServerUrl, code, playerName, _invitationDiceHash,
                grant => TakeSeat(grant, hasStarted: true), HandleRequestFailed));
        }

        private void HandleWatchMatch(string code)
        {
            _audio.PlayUiClick();
            StopSearching();
            CloseSession();
            _net.Watch(code);
            _hud.ShowConnectionDialog("OPENING THE MATCH", "Connecting...", LeaveLabel);
        }

        /// <summary>The link that invited the friend lets everyone else watch, now that both seats are taken.</summary>
        private void HandleShareWatchLink()
        {
            if (WebPage.CanShare)
            {
                WebPage.Share("Watch this backgammon match on DoubleCube!", _net.InviteLink);
                return;
            }
            WebPage.Copy(_net.InviteLink);
            _hud.ShowToast("Link copied. Anyone who has it can watch.", 3f);
        }

        private void TakeSeat(SeatGrant grant, bool hasStarted)
        {
            FinishOnlineRequest();
            // Somebody who plays a friend doesn't need asking whether they know the game.
            TutorialStore.WasWelcomed = true;
            OpenSeat(grant.roomCode, grant.seatToken, hasStarted);
            RefreshOnlineMatches();
        }

        private void HandleCopyInvite()
        {
            WebPage.Copy(_net.InviteLink);
            _hud.SetOnlineStatus("Link copied. Send it to your friend.");
        }

        private void HandleShareInvite()
        {
            WebPage.Share("Play backgammon with me on DoubleCube!", _net.InviteLink);
        }

        private void HandleCloseInvite()
        {
            _audio.PlayUiClick();
            _hud.ShowConfirm("CANCEL THIS INVITE?", "The link will stop working.", "CANCEL IT", CloseInvite);
        }

        private void CloseInvite()
        {
            // The friend may have joined while the question was open.
            if (!_net.HasInvite) return;
            if (!_net.IsConnected)
            {
                _hud.SetOnlineStatus("There's no connection right now. Please try again.");
                return;
            }
            _givenUp.Add(_net.RoomCode);
            _net.Leave();
            RefreshOnlineMatches();
            _hud.ShowOnlineMenu();
        }

        /// <summary>Invites stay open: the player can do something else while they wait.</summary>
        private void HandleOnlineBack()
        {
            _audio.PlayUiClick();
            if (_onlineRequest != null) StopCoroutine(_onlineRequest);
            FinishOnlineRequest();
            WebPage.ShowHomeUrl();
            _net.Disconnect();
            // Leaving the page would end a search.
            if (_friendReturnsHome && !IsSearching) WebPage.OpenHomePage();
            else ShowTitleScreen();
        }

        private void RunOnlineRequest(string status, IEnumerator request)
        {
            if (_onlineRequest != null) return;
            _hud.SetOnlineStatus(status);
            _hud.SetOnlineBusy(true);
            _onlineRequest = StartCoroutine(request);
        }

        private void FinishOnlineRequest()
        {
            _onlineRequest = null;
            _hud.SetOnlineBusy(false);
        }

        private void HandleRequestFailed(string message)
        {
            FinishOnlineRequest();
            _hud.SetOnlineStatus(message);
        }

        private void ShowInvite()
        {
            _hud.ShowOpenInvite(_net.RoomCode, _net.InviteLink, WebPage.CanShare);
            HandleInviteChanged();
        }

        // ------------------------------------------------------------------
        // News from the server
        // ------------------------------------------------------------------

        private void HandleInviteChanged()
        {
            if (!_net.HasInvite || !_hud.IsShowingOpenInvite) return;
            _hud.SetOnlineStatus(_net.IsReconnecting ? "Connecting..." : "Waiting for your friend to open the link...");
        }

        private void HandleNetReconnectFailed(string reason)
        {
            _awaited = null;
            // Once a match is on, its session deals with this.
            if (_session is ServerSession || _sessionBehindReplay is ServerSession) return;
            _hud.HideConnectionDialog();
            if (_hud.IsShowingOpenInvite)
            {
                _hud.ShowOnlineMenu(reason);
                return;
            }
            ShowTitleScreen();
            _hud.ShowToast(reason, 4f);
        }

        private void HandleNetMatchStarted(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            OpenOnlineSession().StartGame(opponentName, serialized, match);
        }

        private void HandleNetMatchResumed(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            OpenOnlineSession().RestoreGame(opponentName, serialized, match);
        }

        private void HandleNetWatching(string whiteName, string blackName, bool isNewGame, SerializedBoardState serialized, SerializedMatchState match)
        {
            WatchSession session = _session as WatchSession ?? _sessionBehindReplay as WatchSession;
            if (session == null)
            {
                session = new WatchSession(_net);
                OpenSession(session);
            }
            session.ShowGame(whiteName, blackName, isNewGame, serialized, match);
        }

        private OnlineSession OpenOnlineSession()
        {
            if (_session is OnlineSession current) return current;
            if (_sessionBehindReplay is OnlineSession behind) return behind;
            if (_onlineRequest != null) StopCoroutine(_onlineRequest);
            FinishOnlineRequest();
            _lastOpened = _net.RoomCode;
            _awaited = null;
            var session = new OnlineSession(_net);
            OpenSession(session);
            _hud.ClearChat();
            return session;
        }
    }
}
