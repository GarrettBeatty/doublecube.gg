using System;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Runs the menus and starts matches. The other half of this class, in GameController.Match.cs,
    /// shows whichever match is on and passes the player's input to it.
    /// </summary>
    public partial class GameController : MonoBehaviour
    {
        private BoardView2D _boardView;
        private GameHUD _hud;
        private ProceduralAudio _audio;
        private BackgammonNetClient _net;

        private bool _flipBoardForBlack;
        private WinCelebration _celebration;

        private const string FlipBoardPrefKey = "obg_flip_board";

        private void Awake()
        {
#if (UNITY_IOS || UNITY_ANDROID) && !UNITY_EDITOR
            // Phones otherwise run at 30 frames per second, which makes dragging feel sticky.
            Application.targetFrameRate = 60;
#endif

            AnalyticsService.Instance.Initialize();
            DonationService.Instance.Initialize();
            AdsService.Instance.Initialize();

            _audio = GetComponent<ProceduralAudio>() ?? FindFirstObjectByType<ProceduralAudio>() ?? gameObject.AddComponent<ProceduralAudio>();
            _boardView = GetComponent<BoardView2D>() ?? FindFirstObjectByType<BoardView2D>() ?? gameObject.AddComponent<BoardView2D>();
            _hud = GetComponent<GameHUD>() ?? FindFirstObjectByType<GameHUD>() ?? gameObject.AddComponent<GameHUD>();
            _net = GetComponent<BackgammonNetClient>() ?? FindFirstObjectByType<BackgammonNetClient>() ?? gameObject.AddComponent<BackgammonNetClient>();

            _flipBoardForBlack = PlayerPrefs.GetInt(FlipBoardPrefKey, 1) == 1;

            _celebration = new GameObject("WinCelebration").AddComponent<WinCelebration>();
            _celebration.transform.SetParent(transform, false);

            LoadTheme();
            _audio.EnsureInitialized();
            _boardView.BuildBoardIfNeeded();
            _hud.BuildUIIfNeeded();
        }

        private void OnEnable()
        {
            WireEvents(true);
        }

        private void OnDisable()
        {
            WireEvents(false);
        }

        private void Start()
        {
            _idleState.ResetStandard();
            _boardView.SyncBoard(_idleState, animate: false);
            PlayerAccount.TellWebsite(_net.ServerUrl);
            _hud.TakeNameFromWebsite();
            TakeSignInReturn();
            ShowTitleScreen();
            TellHomePageAboutMatch();
            TellWebsiteAboutGames();
            OpenFromAddress();
        }

        private void Update()
        {
            HandleKeyboardShortcuts();
            UpdateTheme();
            UpdateSession();
            UpdatePuzzle();
            UpdateReturnHome();
            UpdateAddress();
            UpdateOnline(Time.unscaledDeltaTime);
        }

        private void LateUpdate()
        {
            _boardView.FitToScreenRect(_hud.GetBoardScreenRect(), _hud.IsCubeOnBar);
        }

        // ------------------------------------------------------------------
        // Public Verification Helpers
        // ------------------------------------------------------------------

        public void StartQuickDemoVsAI(int opponentIndex = 2)
        {
            StartVsAIMatch(opponentIndex);
        }

        public void RollAndAutoMoveForTest()
        {
            if (!CanAct) return;
            if (State.Phase == TurnPhase.WaitingForRoll) HandleRollClicked();
            if (_legalMoves.Count > 0) PlayRoute(new List<Move> { _legalMoves[0] });
        }

        // ------------------------------------------------------------------
        // Event Wiring
        // ------------------------------------------------------------------

        private void WireEvents(bool subscribe)
        {
            if (_boardView != null)
            {
                if (subscribe)
                {
                    _boardView.OnLocationClicked += HandleBoardLocationClicked;
                    _boardView.OnDiceClicked += HandleDiceClicked;
                    _boardView.OnCubeClicked += HandleDoubleClicked;
                    _boardView.OnDragStarted += HandleDragStarted;
                    _boardView.OnCheckerDropped += HandleCheckerDropped;
                }
                else
                {
                    _boardView.OnLocationClicked -= HandleBoardLocationClicked;
                    _boardView.OnDiceClicked -= HandleDiceClicked;
                    _boardView.OnCubeClicked -= HandleDoubleClicked;
                    _boardView.OnDragStarted -= HandleDragStarted;
                    _boardView.OnCheckerDropped -= HandleCheckerDropped;
                }
            }

            if (_hud != null)
            {
                if (subscribe)
                {
                    _hud.OnPlayVsAIClicked += HandlePlayVsAI;
                    _hud.OnPlayLocalClicked += HandlePlayLocal;
                    _hud.OnResumeClicked += HandleResume;

                    _hud.OnRollClicked += HandleRollClicked;
                    _hud.OnUndoClicked += HandleUndoClicked;
                    _hud.OnEndTurnClicked += HandleEndTurnClicked;
                    _hud.OnDoubleClicked += HandleDoubleClicked;
                    _hud.OnHintClicked += HandleHintClicked;
                    _hud.OnLeaveMatchRequested += HandleLeaveRequested;
                    _hud.OnConnectionDialogDismissed += HandleReturnToMenu;
                    _hud.OnResignRequested += HandleResignRequested;

                    _hud.OnDoubleResponseClicked += HandleDoubleResponse;
                    _hud.OnOpenSettingsClicked += HandleOpenSettings;
                    _hud.OnSfxVolumeChanged += HandleSfxVolumeChanged;
                    _hud.OnAnalyticsConsentChanged += HandleAnalyticsConsentChanged;
                    _hud.OnFlipBoardChanged += HandleFlipBoardChanged;
                    _hud.OnServerUrlChanged += HandleServerUrlChanged;
                    _hud.OnCloseSettingsClicked += HandleCloseSettings;

                    _hud.OnOpenSupportClicked += HandleOpenSupport;
                    _hud.OnDonationOptionClicked += HandleDonationOptionClicked;
                    _hud.OnSupporterToggleChanged += HandleSupporterToggleChanged;
                    _hud.OnCloseSupportClicked += HandleCloseSupport;

                    _hud.OnContinueClicked += HandleContinueClicked;
                    _hud.OnMainMenuFromGameOverClicked += HandleNewGame;

                    _hud.OnOpenHistoryClicked += HandlePastGames;
                    _hud.OnHistoryGameClicked += HandleHistoryGameClicked;
                    _hud.OnHistoryPageShown += HandleHistoryPageShown;
                    _hud.OnWatchLastGameClicked += HandleWatchLastGame;
                    _hud.OnReviewLastGameClicked += HandleReviewLastGame;
                    _hud.OnReviewRowClicked += HandleReviewRowClicked;
                    _hud.OnReplayStep += HandleReplayStep;
                    _hud.OnReplayPlayPause += HandleReplayPlayPause;
                    _hud.OnReplaySeek += HandleReplaySeek;
                }
                else
                {
                    _hud.OnPlayVsAIClicked -= HandlePlayVsAI;
                    _hud.OnPlayLocalClicked -= HandlePlayLocal;
                    _hud.OnResumeClicked -= HandleResume;

                    _hud.OnRollClicked -= HandleRollClicked;
                    _hud.OnUndoClicked -= HandleUndoClicked;
                    _hud.OnEndTurnClicked -= HandleEndTurnClicked;
                    _hud.OnDoubleClicked -= HandleDoubleClicked;
                    _hud.OnHintClicked -= HandleHintClicked;
                    _hud.OnLeaveMatchRequested -= HandleLeaveRequested;
                    _hud.OnConnectionDialogDismissed -= HandleReturnToMenu;
                    _hud.OnResignRequested -= HandleResignRequested;

                    _hud.OnDoubleResponseClicked -= HandleDoubleResponse;
                    _hud.OnOpenSettingsClicked -= HandleOpenSettings;
                    _hud.OnSfxVolumeChanged -= HandleSfxVolumeChanged;
                    _hud.OnAnalyticsConsentChanged -= HandleAnalyticsConsentChanged;
                    _hud.OnFlipBoardChanged -= HandleFlipBoardChanged;
                    _hud.OnServerUrlChanged -= HandleServerUrlChanged;
                    _hud.OnCloseSettingsClicked -= HandleCloseSettings;

                    _hud.OnOpenSupportClicked -= HandleOpenSupport;
                    _hud.OnDonationOptionClicked -= HandleDonationOptionClicked;
                    _hud.OnSupporterToggleChanged -= HandleSupporterToggleChanged;
                    _hud.OnCloseSupportClicked -= HandleCloseSupport;

                    _hud.OnContinueClicked -= HandleContinueClicked;
                    _hud.OnMainMenuFromGameOverClicked -= HandleNewGame;

                    _hud.OnOpenHistoryClicked -= HandlePastGames;
                    _hud.OnHistoryGameClicked -= HandleHistoryGameClicked;
                    _hud.OnHistoryPageShown -= HandleHistoryPageShown;
                    _hud.OnWatchLastGameClicked -= HandleWatchLastGame;
                    _hud.OnReviewLastGameClicked -= HandleReviewLastGame;
                    _hud.OnReviewRowClicked -= HandleReviewRowClicked;
                    _hud.OnReplayStep -= HandleReplayStep;
                    _hud.OnReplayPlayPause -= HandleReplayPlayPause;
                    _hud.OnReplaySeek -= HandleReplaySeek;
                }
            }

            WireTutorialEvents(subscribe);
            WirePuzzleEvents(subscribe);
            WireOnlineEvents(subscribe);
            WireThemeEvents(subscribe);

            if (subscribe)
            {
                _hud.OnHomePageClicked += HandleHomePage;
                LocalGameStore.MatchChanged += TellHomePageAboutMatch;
                LocalGameStore.GamesChanged += TellWebsiteAboutGames;
                // The home page may still have what an earlier version told it.
                TellHomePageAboutMatch();
                WebPage.TellHomePage(GameHUD.LevelKey, (_hud.SelectedLevel + 1).ToString());
            }
            else
            {
                if (_hud != null) _hud.OnHomePageClicked -= HandleHomePage;
                LocalGameStore.MatchChanged -= TellHomePageAboutMatch;
                LocalGameStore.GamesChanged -= TellWebsiteAboutGames;
            }
        }

        // ------------------------------------------------------------------
        // Mode Launchers
        // ------------------------------------------------------------------

        private void ShowTitleScreen()
        {
            SavedMatch saved = LocalGameStore.LoadMatch();
            _hud.ShowTitleScreen(saved == null ? null : Describe(saved));
            ShowTutorialEntry(hasSavedMatch: saved != null);
            ShowPuzzleEntry();
            RefreshOnlineMatches();
            if (AnalyticsService.Instance.ShouldAskForConsent) AskForConsent();
        }

        private void AskForConsent(Action andThen = null)
        {
            _hud.ShowQuestion("HELP IMPROVE DOUBLECUBE?",
                "Share what you play, how matches end, and your type of device and country, using Google Analytics. You can change this in Settings.",
                "SHARE", () => Answer(true),
                "NO THANKS", () => Answer(false));

            void Answer(bool isYes)
            {
                AnalyticsService.Instance.ConsentEnabled = isYes;
                andThen?.Invoke();
            }
        }

        private void HandlePlayVsAI(int opponentIndex)
        {
            _audio.PlayUiClick();
            ConfirmReplacingSavedMatch(() => StartVsAIMatch(opponentIndex));
        }

        private void ConfirmReplacingSavedMatch(Action start)
        {
            if (LocalGameStore.LoadMatch() == null) start();
            else _hud.ShowConfirm("START A NEW MATCH?", "Your unfinished match will be lost.", "START NEW", start);
        }

        private void StartVsAIMatch(int opponentIndex)
        {
            StartLocalSession(new ComputerSession(this, new MatchState(_hud.SelectedMatchLength), opponentIndex));
        }

        private void HandlePlayLocal()
        {
            _audio.PlayUiClick();
            ConfirmReplacingSavedMatch(StartPassAndPlay);
        }

        private void StartPassAndPlay()
        {
            StartLocalSession(new LocalSession(this, new MatchState(_hud.SelectedMatchLength)));
        }

        private void HandleResume()
        {
            _audio.PlayUiClick();
            ResumeSavedMatch();
        }

        private void ResumeSavedMatch()
        {
            SavedMatch saved = LocalGameStore.LoadMatch();
            if (saved != null) StartLocalSession(LocalSession.FromSave(this, saved));
        }

        private void StartLocalSession(LocalSession session)
        {
            StayInGame();
            OpenSession(session);
            session.Begin();
        }

        private void OnApplicationPause(bool paused)
        {
            if (paused) PlayerPrefs.Save();
        }

        // ------------------------------------------------------------------
        // Settings & Support Modal Handlers
        // ------------------------------------------------------------------

        private void HandleOpenSettings()
        {
            _audio.PlayUiClick();
            _hud.ShowSettingsModal(_audio.SfxVolume, AnalyticsService.Instance.ConsentEnabled, _flipBoardForBlack, _net.ServerUrl);
        }

        private void HandleSfxVolumeChanged(float v)
        {
            _audio.SetSfxVolume(v);
        }

        private void HandleAnalyticsConsentChanged(bool enabled)
        {
            AnalyticsService.Instance.ConsentEnabled = enabled;
        }

        private void HandleFlipBoardChanged(bool enabled)
        {
            _flipBoardForBlack = enabled;
            PlayerPrefs.SetInt(FlipBoardPrefKey, enabled ? 1 : 0);
            PlayerPrefs.Save();

            if (_session == null) return;
            SyncBoard(animate: false);
            RefreshTurnState();
        }

        private void HandleServerUrlChanged(string url)
        {
            _net.ServerUrl = url;
        }

        private void HandleCloseSettings()
        {
            _audio.PlayUiClick();
            _hud.HideSettingsModal();
        }

        private void HandleOpenSupport()
        {
            _audio.PlayUiClick();
            _hud.ShowSupportModal(DonationService.Instance.Options, DonationService.Instance.IsSupporter);
        }

        private void HandleDonationOptionClicked(string optionId)
        {
            _audio.PlayUiClick();
            DonationService.Instance.OpenDonationLink(optionId);
            _hud.ShowToast("Thank you for supporting DoubleCube!", 2.5f);
        }

        private void HandleSupporterToggleChanged(bool isSupporter)
        {
            DonationService.Instance.IsSupporter = isSupporter;
        }

        private void HandleCloseSupport()
        {
            _audio.PlayUiClick();
            _hud.HideSupportModal();
        }
    }
}
