using System;
using System.Collections;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// How the game works together with the website in browsers, whose home page is the main menu: it opens what the
    /// address asks for, tells the home page what is unfinished, and goes back there.
    /// </summary>
    public partial class GameController
    {
        // The website's list of games shows these (site/landing/games.html).
        private const string UnfinishedMatchKey = "match";
        private const string FinishedGamesKey = "games";

        // The website opened a list or the settings, so closing them goes back there.
        private bool _returnsHome;
        private bool _wasIdle;

        // The website's list of games opened the recording on screen, so the game's own list stays away afterwards.
        private bool _isOnlyReplay;

        // The same for the screen for playing a friend, which has a button for it.
        private bool _friendReturnsHome;

        private static string LeaveLabel => WebPage.HasHomePage ? "LEAVE" : "MAIN MENU";

        /// <summary>Opens what the page's address asks for, or else whatever is unfinished.</summary>
        private void OpenFromAddress()
        {
            if (_signInReturn != null)
            {
                _returnsHome = WebPage.HasHomePage;
                FinishSignIn();
                return;
            }

            string code = InviteCode.FromLink(WebPage.Url);
            if (code != null)
            {
                OpenInvite(code, InviteCode.GameNumberFromLink(WebPage.Url));
                return;
            }

            PlayRequest request = PlayRequest.FromUrl(WebPage.Url);
            if (request.Mode == WebMode.Any)
            {
                if (!_net.TryRejoinSavedSeat() && WebPage.HasHomePage) ResumeSavedMatch();
                return;
            }

            // From here on, reloading goes on with the game instead of starting another one.
            WebPage.ShowHomeUrl();
            Open(request);
        }

        private void Open(PlayRequest request)
        {
            _hud.ChooseSetup(request.Level, request.Length);
            switch (request.Mode)
            {
                case WebMode.Resume:
                    ResumeSavedMatch();
                    break;
                case WebMode.Computer:
                    StartUnlessUnfinished(() => StartVsAIMatch(_hud.SelectedLevel));
                    break;
                case WebMode.Local:
                    StartUnlessUnfinished(StartPassAndPlay);
                    break;
                case WebMode.Friend:
                    _friendReturnsHome = true;
                    _net.Disconnect();
                    _hud.ShowOnlineMenu();
                    if (PlayerAccount.Exists(_net.ServerUrl)) RunOnlineRequest("Looking for your matches...", FindOwnMatches());
                    break;
                case WebMode.Opponent:
                    _friendReturnsHome = true;
                    _net.Disconnect();
                    _hud.OffersOpponents = true; // The home page has asked the server.
                    _hud.ShowNewMatchMenu();
                    break;
                case WebMode.Puzzle:
                    HandlePuzzleClicked();
                    break;
                case WebMode.Learn:
                    foreach (Lesson lesson in Lessons.All)
                    {
                        if (lesson.Id != request.Lesson) continue;
                        StartLesson(lesson);
                        return;
                    }
                    _returnsHome = true;
                    ShowLessonList();
                    break;
                case WebMode.History:
                    _returnsHome = true;
                    if (request.Game.HasValue) OpenFinishedGame(request.Game.Value);
                    else HandleOpenHistory();
                    break;
                case WebMode.Settings:
                    _returnsHome = true;
                    HandleOpenSettings();
                    break;
                case WebMode.Profile:
                    _returnsHome = true;
                    HandleOpenProfile();
                    break;
                case WebMode.Support:
                    _returnsHome = true;
                    HandleOpenSupport();
                    break;
            }
        }

        private void StartUnlessUnfinished(Action start)
        {
            SavedMatch saved = LocalGameStore.LoadMatch();
            if (saved == null)
            {
                start();
                return;
            }
            _hud.ShowQuestion("START A NEW MATCH?", $"Your unfinished match will be lost.\n{Describe(saved)}",
                "START NEW", start, "RESUME IT", ResumeSavedMatch);
        }

        private IEnumerator FindOwnMatches()
        {
            yield return MatchApi.List(_net.ServerUrl, HandleMatchesLoaded, _ => { });
            FinishOnlineRequest();
            _hud.SetOnlineStatus("");
            if (_onlineMatches != null && _onlineMatches.Length > 0) _hud.ShowMatchList();
        }

        /// <summary>Two frames in a row with nothing open, because one list often makes way for another.</summary>
        private void UpdateReturnHome()
        {
            if (!_returnsHome) return;
            bool isIdle = _session == null && !_hud.IsAnyModalOpen();
            if (isIdle && _wasIdle)
            {
                _returnsHome = false;
                WebPage.GoBack();
            }
            _wasIdle = isIdle;
        }

        /// <summary>The player went on to play, so the game's own card is the place to return to.</summary>
        private void StayInGame()
        {
            _returnsHome = false;
            _friendReturnsHome = false;
        }

        private void HandleHomePage()
        {
            AskBeforeLeaving("LEAVE", () => LeaveFor(WebPage.HomePage));
        }

        /// <summary>In browsers, the website has the page for a new game.</summary>
        private void HandleNewGame()
        {
            bool isMatch = _session is LocalSession || _session is OnlineSession;
            if (WebPage.HasHomePage && isMatch && !IsSearching) LeaveFor(WebPage.NewGamePage);
            else HandleReturnToMenu();
        }

        private void HandlePastGames()
        {
            // Leaving the page would end a search.
            if (WebPage.HasHomePage && !IsSearching) AskBeforeLeaving("LEAVE", () => LeaveFor(WebPage.GamesPage));
            else HandleOpenHistory();
        }

        /// <summary>Goes to a page of the website. An unfinished match can be continued from there.</summary>
        private void LeaveFor(string page)
        {
            _audio.PlayUiClick();
            StopAwaiting();
            StopSearching();
            CloseSession();
            _net.Disconnect();
            if (!AnalyticsService.Instance.ShouldAskForConsent)
            {
                WebPage.Open(page);
                return;
            }
            // Players who always leave this way would otherwise never be asked.
            _hud.ShowTitleScreen();
            AskForConsent(() => WebPage.Open(page));
        }

        private void TellHomePageAboutMatch()
        {
            SavedMatch saved = LocalGameStore.LoadMatch();
            WebPage.TellHomePage(UnfinishedMatchKey, saved == null ? "" : Describe(saved));
        }

        private void TellWebsiteAboutGames()
        {
            WebPage.TellHomePage(FinishedGamesKey, GameRecord.ListToJson(LocalGameStore.LoadGames()));
        }

        /// <summary>Opens a game played on this device, or the list when it isn't there anymore.</summary>
        private void OpenFinishedGame(long finishedAt)
        {
            GameRecord record = LocalGameStore.LoadGames().Find(game => game.finishedAt == finishedAt);
            if (record == null || !record.IsPlayable)
            {
                HandleOpenHistory();
                return;
            }
            OpenReplay(record, null, null);
            _isOnlyReplay = true;
        }

        private static string Describe(SavedMatch saved)
        {
            string opponent = (GameMode)saved.mode == GameMode.VsAI ? $"vs {ComputerLevel.FullName(saved.opponent)}" : "Pass & Play";
            return opponent + (saved.matchLength > 1 ? $"  ·  {saved.whiteScore}-{saved.blackScore}" : "");
        }
    }
}
