using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Signing in with Google, so that the player has their matches on every device (docs/DESIGN.md, section 3.9). The
    /// browser leaves the game for Google's page, and comes back to a game that starts anew.
    /// </summary>
    public partial class GameController
    {
        private const string GoogleProvider = "google";
        private const string SigningIn = "Signing you in...";

        /// <summary>Set when the page was opened by coming back from signing in.</summary>
        private SignInReturn _signInReturn;

        /// <summary>Meanwhile the player can turn into another one, so nothing else asks the server as the old one.</summary>
        private bool _isSigningIn;

        // ------------------------------------------------------------------
        // Leaving for Google
        // ------------------------------------------------------------------

        private void HandleSignInClicked()
        {
            _audio.PlayUiClick();
            if (_session is OnlineSession || _sessionBehindReplay is OnlineSession)
            {
                _hud.SetProfileStatus("Please leave your online match first. You can go on with it afterwards.");
                return;
            }
            _hud.ShowQuestion("SIGN IN WITH GOOGLE?",
                "The online matches and games on this device join your account for good, and you see them wherever you sign in. Google doesn't tell us your name or e-mail address.",
                "GO TO GOOGLE", LeaveToSignIn, "CANCEL", null);
        }

        private void LeaveToSignIn()
        {
            if (!CanChangePlayer) return;
            StopSearching(); // It belongs to the player from before.
            SetSigningIn(true);
            _hud.SetProfileStatus("Opening Google...");
            string server = _net.ServerUrl;
            StartCoroutine(MatchApi.StartSignIn(server, start =>
            {
                // Coming back with the browser's button can show this same game again, so it has to go on working.
                SetSigningIn(false);
                PlayerAccount.KeepTicket(server, start.ticket);
                WebPage.Open(start.url);
            }, message =>
            {
                SetSigningIn(false);
                if (_hud.IsProfileOpen) _hud.SetProfileStatus(message);
                else _hud.ShowToast(message, 4f);
            }));
        }

        // ------------------------------------------------------------------
        // Coming back
        // ------------------------------------------------------------------

        /// <summary>Takes the code out of the address, before anything asks the server as the player from before.</summary>
        private void TakeSignInReturn()
        {
            _signInReturn = SignInReturn.FromUrl(WebPage.Url);
            if (_signInReturn == null) return;
            WebPage.ShowHomeUrl();
            _isSigningIn = true;
        }

        private void FinishSignIn()
        {
            string code = _signInReturn.Code;
            _signInReturn = null;
            string server = _net.ServerUrl;
            string ticket = PlayerAccount.TakeTicket(server);
            if (code == null || ticket == null)
            {
                EndSignIn("Signing in didn't work. You can try again any time.");
                return;
            }

            SetSigningIn(true);
            OpenProfile();
            string before = PlayerAccount.Load(server)?.playerId;
            StartCoroutine(MatchApi.FinishSignIn(server, ticket, code, () =>
            {
                if (PlayerAccount.Load(server).playerId != before)
                {
                    OnlineGameStore.Clear();
                    _onlineHistory = null;
                }
                EndSignIn(null);
            }, EndSignIn));
        }

        /// <param name="problem">Words for the player, or null when they are signed in.</param>
        private void EndSignIn(string problem)
        {
            SetSigningIn(false);
            OpenProfile(problem);
            RefreshOnlineMatches();
        }

        private void SetSigningIn(bool isSigningIn)
        {
            _isSigningIn = isSigningIn;
            _hud.SetProfileBusy(isSigningIn);
        }

        // ------------------------------------------------------------------
        // Signing out
        // ------------------------------------------------------------------

        private void HandleSignOutClicked()
        {
            _audio.PlayUiClick();
            _hud.ShowQuestion("SIGN OUT?",
                "Your online matches and games leave this device, and stay in your account. Matches with a clock go on without you.",
                "SIGN OUT", SignOut, "CANCEL", null);
        }

        private void SignOut()
        {
            if (!CanChangePlayer) return;
            PlayerAccount.Forget(_net.ServerUrl);
            ForgetOnlinePlay();
            if (_hud.IsProfileOpen) OpenProfile("You're signed out on this device.");
            else _hud.ShowToast("You're signed out on this device.", 4f);
        }
    }
}
