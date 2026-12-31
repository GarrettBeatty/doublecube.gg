using System.Collections;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Finding someone to play online: inviting a friend, and joining from a link or code. An open invite waits in
    /// the background while its owner does something else.
    /// </summary>
    public partial class GameController
    {
        private Coroutine _onlineRequest;

        private void WireOnlineEvents(bool subscribe)
        {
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

                _net.OnInviteChanged += HandleInviteChanged;
                _net.OnMatchStarted += HandleNetMatchStarted;
                _net.OnMatchResumed += HandleNetMatchResumed;
                _net.OnReconnectFailed += HandleNetReconnectFailed;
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

                _net.OnInviteChanged -= HandleInviteChanged;
                _net.OnMatchStarted -= HandleNetMatchStarted;
                _net.OnMatchResumed -= HandleNetMatchResumed;
                _net.OnReconnectFailed -= HandleNetReconnectFailed;
            }
        }

        /// <summary>Goes back to a match or invite from last time, and opens the link the page was opened with.</summary>
        private void StartOnline()
        {
            _net.TryRejoinSavedSeat();
            string code = InviteCode.FromLink(WebPage.Url);
            if (code != null) OpenInvite(code);
        }

        // ------------------------------------------------------------------
        // The online screen
        // ------------------------------------------------------------------

        private void HandlePlayOnline()
        {
            _audio.PlayUiClick();
            _net.CancelRejoin();
            if (_net.HasInvite) ShowInvite();
            else _hud.ShowOnlineMenu();
        }

        private void HandleInvite(string playerName)
        {
            _audio.PlayUiClick();
            int length = _hud.SelectedMatchLength;
            RunOnlineRequest("Making your invite...", MatchApi.Create(_net.ServerUrl, playerName, length,
                grant => TakeSeat(grant, isHost: true, length), HandleRequestFailed));
        }

        private void HandleCodeEntered(string text)
        {
            _audio.PlayUiClick();
            string code = InviteCode.Parse(text);
            if (code == null) _hud.SetOnlineStatus("A code has 6 letters and numbers, like ABC234.");
            else OpenInvite(code);
        }

        private void OpenInvite(string code)
        {
            // Following the link to your own match just brings you back to it.
            if (code == _net.InviteCode)
            {
                if (_net.HasInvite) ShowInvite();
                return;
            }

            _hud.ShowOnlineMenu();
            RunOnlineRequest("Looking for the match...", MatchApi.LookUp(_net.ServerUrl, code, info =>
            {
                FinishOnlineRequest();
                if (info.isOpen) _hud.ShowInvitation(info.roomCode, info.hostName, info.matchLength);
                else _hud.ShowOnlineMenu("That match already has two players.");
            }, HandleRequestFailed));
        }

        private void HandleJoinInvite(string code, int matchLength, string playerName)
        {
            _audio.PlayUiClick();
            RunOnlineRequest("Joining...", MatchApi.Join(_net.ServerUrl, code, playerName,
                grant => TakeSeat(grant, isHost: false, matchLength), HandleRequestFailed));
        }

        private void TakeSeat(SeatGrant grant, bool isHost, int matchLength)
        {
            FinishOnlineRequest();
            // Somebody who plays a friend doesn't need asking whether they know the game.
            TutorialStore.WasWelcomed = true;
            _net.TakeSeat(grant, isHost, matchLength);
            ShowInvite();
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
            if (_net.IsInviteHost)
            {
                _hud.ShowConfirm("CANCEL THIS INVITE?", "The link will stop working.", "CANCEL IT", CloseInvite);
            }
            else CloseInvite();
        }

        private void CloseInvite()
        {
            _net.Leave();
            WebPage.ShowHomeUrl();
            _hud.ShowOnlineMenu();
        }

        /// <summary>Invites stay open: the player can do something else while they wait.</summary>
        private void HandleOnlineBack()
        {
            _audio.PlayUiClick();
            if (_onlineRequest != null) StopCoroutine(_onlineRequest);
            FinishOnlineRequest();
            WebPage.ShowHomeUrl();
            ShowTitleScreen();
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
            WebPage.ShowHomeUrl();
            _hud.ShowOpenInvite(_net.InviteCode, _net.InviteLink, _net.IsInviteHost, WebPage.CanShare);
            HandleInviteChanged();
        }

        // ------------------------------------------------------------------
        // News from the server
        // ------------------------------------------------------------------

        private void HandleInviteChanged()
        {
            _hud.SetOpenInvite(_net.HasInvite ? _net.InviteCode : null);
            if (!_net.HasInvite || !_hud.IsShowingOpenInvite) return;

            string opponent = _net.InviteOpponent;
            _hud.SetOnlineStatus(
                _net.IsReconnecting ? "Connecting..."
                : opponent.Length == 0 ? "Waiting for your friend to open the link..."
                : $"You're in! Waiting for {opponent} to come back...");
        }

        private void HandleNetReconnectFailed(string reason)
        {
            // Once a match is on, its session deals with this.
            if (_hud.IsShowingOpenInvite) _hud.ShowOnlineMenu(reason);
            else if (!(_session is OnlineSession)) _hud.ShowToast(reason, 4f);
        }

        private void HandleNetMatchStarted(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            if (_session == null || _session is OnlineSession) OpenOnlineSession().StartGame(opponentName, serialized, match);
            else AskToLeaveForOnlineMatch(opponentName);
        }

        private void HandleNetMatchResumed(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            if (_session == null || _session is OnlineSession) OpenOnlineSession().RestoreGame(opponentName, serialized, match);
            else AskToLeaveForOnlineMatch(opponentName);
        }

        /// <summary>The friend turned up while the player was busy with something else.</summary>
        private void AskToLeaveForOnlineMatch(string opponentName)
        {
            _audio.PlayTurnChime();
            string saved = _session is LocalSession ? "\nYour game here is saved for later."
                : _session is TutorialSession ? "\nYou can finish the lesson later." : "";
            _hud.ShowQuestion("YOUR FRIEND IS HERE", $"{opponentName} is ready to play.{saved}",
                "PLAY", () =>
                {
                    // The match may have moved on in the meantime, so have the server describe it again.
                    CloseSession();
                    _net.Reload();
                },
                "NOT NOW", () => _net.Leave());
        }

        private OnlineSession OpenOnlineSession()
        {
            if (_session is OnlineSession current) return current;
            if (_onlineRequest != null) StopCoroutine(_onlineRequest);
            FinishOnlineRequest();
            var session = new OnlineSession(_net);
            OpenSession(session);
            return session;
        }
    }
}
