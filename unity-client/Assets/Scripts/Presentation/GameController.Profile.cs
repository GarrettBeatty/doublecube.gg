using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>The player's profile: their online results, and deleting everything the server knows about them.</summary>
    public partial class GameController
    {
        private bool _isDeletingProfile;

        private void WireProfileEvents(bool subscribe)
        {
            if (subscribe)
            {
                _hud.OnOpenProfileClicked += HandleOpenProfile;
                _hud.OnDeleteProfileClicked += HandleDeleteProfileClicked;
            }
            else
            {
                _hud.OnOpenProfileClicked -= HandleOpenProfile;
                _hud.OnDeleteProfileClicked -= HandleDeleteProfileClicked;
            }
        }

        private void HandleOpenProfile()
        {
            _audio.PlayUiClick();
            if (_isDeletingProfile)
            {
                _hud.ShowProfile(canDelete: true, "Deleting your profile...");
                return;
            }
            PlayerCredentials player = PlayerAccount.Load(_net.ServerUrl);
            if (player == null)
            {
                _hud.ShowProfile(canDelete: false, "Your results appear here once you have played online.");
                return;
            }

            _hud.ShowProfile(canDelete: true, "Loading your results...");
            StartCoroutine(MatchApi.LoadResults(_net.ServerUrl, results =>
            {
                if (!IsStillAbout(player)) return;
                _hud.SetProfileResults(results);
                _hud.SetProfileStatus("");
            }, message =>
            {
                if (IsStillAbout(player)) _hud.SetProfileStatus(message);
            }));
        }

        private bool IsStillAbout(PlayerCredentials player)
        {
            return !_isDeletingProfile && PlayerAccount.Load(_net.ServerUrl)?.playerId == player.playerId;
        }

        private void HandleDeleteProfileClicked()
        {
            _audio.PlayUiClick();
            _hud.ShowConfirm("DELETE YOUR PROFILE?",
                "You give up your online matches, and lose your online games and results. Opponents keep the games, without your name. This can't be undone.",
                "DELETE", DeleteProfile);
        }

        private void DeleteProfile()
        {
            if (_isDeletingProfile || !PlayerAccount.Exists(_net.ServerUrl)) return;
            _isDeletingProfile = true;
            _hud.SetProfileBusy(true);
            _hud.SetProfileStatus("Deleting your profile...");
            StartCoroutine(MatchApi.DeletePlayer(_net.ServerUrl, () =>
            {
                FinishDeleting();
                ForgetOnlinePlay();
                if (_hud.IsProfileOpen) _hud.ShowProfile(canDelete: false, "Your profile is deleted. If you play online again, you start a new one.");
                else _hud.ShowToast("Your profile is deleted.", 4f);
            }, message =>
            {
                FinishDeleting();
                if (_hud.IsProfileOpen) _hud.SetProfileStatus(message);
                else _hud.ShowToast($"Your profile wasn't deleted. {message}", 5f);
            }));
        }

        private void FinishDeleting()
        {
            _isDeletingProfile = false;
            _hud.SetProfileBusy(false);
        }

        /// <summary>Removes what this device knows about the player's online matches, and closes the one that is open.</summary>
        private void ForgetOnlinePlay()
        {
            StopSearching();
            OnlineGameStore.Clear();
            _hud.ForgetPlayerName();
            _onlineHistory = null;
            _openingGame = null;
            _onlineMatches = null;
            _hud.SetOnlineMatches(new OnlineMatch[0]);
            TellHomePageAboutOnlineMatches();

            if (_session is OnlineSession || _sessionBehindReplay is OnlineSession)
            {
                _sessionBehindReplay?.Close();
                _sessionBehindReplay = null;
                HandleReturnToMenu();
            }
            else if (!(_session is WatchSession))
            {
                _net.Disconnect(); // From a match that is still being opened
            }
        }
    }
}
