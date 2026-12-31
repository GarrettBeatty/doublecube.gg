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

        // Online pending lobby request
        private Action _pendingOnlineAction;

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
            ShowTitleScreen();
            _net.TryRejoinSavedMatch();
        }

        private void Update()
        {
            HandleKeyboardShortcuts();
            UpdateSession();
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
                    _hud.OnOpenOnlineLobbyClicked += HandleOpenOnlineLobby;
                    _hud.OnQuickMatchClicked += HandleQuickMatch;
                    _hud.OnCreateRoomClicked += HandleCreateRoom;
                    _hud.OnJoinRoomClicked += HandleJoinRoom;
                    _hud.OnOnlineBackClicked += HandleOnlineBack;

                    _hud.OnRollClicked += HandleRollClicked;
                    _hud.OnUndoClicked += HandleUndoClicked;
                    _hud.OnEndTurnClicked += HandleEndTurnClicked;
                    _hud.OnDoubleClicked += HandleDoubleClicked;
                    _hud.OnHintClicked += HandleHintClicked;
                    _hud.OnLeaveMatchRequested += HandleLeaveMatchRequested;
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
                    _hud.OnMainMenuFromGameOverClicked += HandleReturnToMenu;

                    _hud.OnOpenHistoryClicked += HandleOpenHistory;
                    _hud.OnHistoryGameClicked += HandleWatchGame;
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
                    _hud.OnOpenOnlineLobbyClicked -= HandleOpenOnlineLobby;
                    _hud.OnQuickMatchClicked -= HandleQuickMatch;
                    _hud.OnCreateRoomClicked -= HandleCreateRoom;
                    _hud.OnJoinRoomClicked -= HandleJoinRoom;
                    _hud.OnOnlineBackClicked -= HandleOnlineBack;

                    _hud.OnRollClicked -= HandleRollClicked;
                    _hud.OnUndoClicked -= HandleUndoClicked;
                    _hud.OnEndTurnClicked -= HandleEndTurnClicked;
                    _hud.OnDoubleClicked -= HandleDoubleClicked;
                    _hud.OnHintClicked -= HandleHintClicked;
                    _hud.OnLeaveMatchRequested -= HandleLeaveMatchRequested;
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
                    _hud.OnMainMenuFromGameOverClicked -= HandleReturnToMenu;

                    _hud.OnOpenHistoryClicked -= HandleOpenHistory;
                    _hud.OnHistoryGameClicked -= HandleWatchGame;
                    _hud.OnWatchLastGameClicked -= HandleWatchLastGame;
                    _hud.OnReviewLastGameClicked -= HandleReviewLastGame;
                    _hud.OnReviewRowClicked -= HandleReviewRowClicked;
                    _hud.OnReplayStep -= HandleReplayStep;
                    _hud.OnReplayPlayPause -= HandleReplayPlayPause;
                    _hud.OnReplaySeek -= HandleReplaySeek;
                }
            }

            WireTutorialEvents(subscribe);

            if (_net != null)
            {
                if (subscribe)
                {
                    _net.OnConnected += HandleNetConnected;
                    _net.OnDisconnected += HandleNetDisconnected;
                    _net.OnRoomCreated += HandleNetRoomCreated;
                    _net.OnMatchStarted += HandleNetMatchStarted;
                    _net.OnConnectionLost += HandleNetConnectionLost;
                    _net.OnMatchResumed += HandleNetMatchResumed;
                    _net.OnReconnectFailed += HandleNetReconnectFailed;
                    _net.OnServerError += HandleNetServerError;
                }
                else
                {
                    _net.OnConnected -= HandleNetConnected;
                    _net.OnDisconnected -= HandleNetDisconnected;
                    _net.OnRoomCreated -= HandleNetRoomCreated;
                    _net.OnMatchStarted -= HandleNetMatchStarted;
                    _net.OnConnectionLost -= HandleNetConnectionLost;
                    _net.OnMatchResumed -= HandleNetMatchResumed;
                    _net.OnReconnectFailed -= HandleNetReconnectFailed;
                    _net.OnServerError -= HandleNetServerError;
                }
            }
        }

        // ------------------------------------------------------------------
        // Mode Launchers
        // ------------------------------------------------------------------

        private void ShowTitleScreen()
        {
            SavedMatch saved = LocalGameStore.LoadMatch();
            string summary = null;
            if (saved != null)
            {
                string opponent = (GameMode)saved.mode == GameMode.VsAI ? $"vs {Opponent.FromIndex(saved.opponent).Name}" : "Pass & Play";
                string score = saved.matchLength > 1 ? $"  ·  {saved.whiteScore}-{saved.blackScore}" : "";
                summary = opponent + score;
            }
            _hud.ShowTitleScreen(summary);
            ShowTutorialEntry(hasSavedMatch: saved != null);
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
            ConfirmReplacingSavedMatch(() => StartLocalSession(new LocalSession(this, new MatchState(_hud.SelectedMatchLength))));
        }

        private void HandleResume()
        {
            _audio.PlayUiClick();
            SavedMatch saved = LocalGameStore.LoadMatch();
            if (saved != null) StartLocalSession(LocalSession.FromSave(this, saved));
        }

        private void StartLocalSession(LocalSession session)
        {
            _net.CancelRejoin();
            OpenSession(session);
            session.Begin();
        }

        private void OnApplicationPause(bool paused)
        {
            if (paused) PlayerPrefs.Save();
        }

        private void HandleOpenOnlineLobby()
        {
            _audio.PlayUiClick();
            _net.CancelRejoin();
            _hud.ShowOnlineLobby(_net.ServerUrl, _net.IsConnected ? "Connected to server." : "Enter name & choose Quick Match or Room.");
        }

        private void HandleOnlineBack()
        {
            _audio.PlayUiClick();
            _pendingOnlineAction = null;
            _net.Disconnect();
            ShowTitleScreen();
        }

        // ------------------------------------------------------------------
        // Online Multiplayer Handlers
        // ------------------------------------------------------------------

        private void HandleQuickMatch(string playerName, string serverUrl)
        {
            _audio.PlayUiClick();
            ConnectAndRun(serverUrl, () =>
            {
                _hud.SetOnlineStatus($"Searching for an opponent ({_hud.SelectedMatchLength}-point match)...");
                _net.QuickMatch(playerName, _hud.SelectedMatchLength);
            });
        }

        private void HandleCreateRoom(string playerName, string serverUrl)
        {
            _audio.PlayUiClick();
            ConnectAndRun(serverUrl, () =>
            {
                _hud.SetOnlineStatus("Creating private room...");
                _net.CreateRoom(playerName, _hud.SelectedMatchLength);
            });
        }

        private void HandleJoinRoom(string roomCode, string playerName, string serverUrl)
        {
            _audio.PlayUiClick();
            if (string.IsNullOrWhiteSpace(roomCode))
            {
                _hud.SetOnlineStatus("Please enter a room code first.");
                return;
            }
            ConnectAndRun(serverUrl, () =>
            {
                _hud.SetOnlineStatus($"Joining room {roomCode.Trim().ToUpperInvariant()}...");
                _net.JoinRoom(roomCode, playerName);
            });
        }

        private void ConnectAndRun(string serverUrl, Action action)
        {
            if (!string.IsNullOrWhiteSpace(serverUrl))
            {
                _net.ServerUrl = serverUrl.Trim();
            }

            if (_net.IsConnected)
            {
                action?.Invoke();
            }
            else
            {
                _pendingOnlineAction = action;
                _hud.SetOnlineStatus($"Connecting to {_net.ServerUrl}...");
                _net.Connect(_net.ServerUrl);
            }
        }

        private void HandleNetConnected()
        {
            _hud.SetOnlineStatus("Connected!");
            Action act = _pendingOnlineAction;
            _pendingOnlineAction = null;
            act?.Invoke();
        }

        private void HandleNetDisconnected(string reason)
        {
            _pendingOnlineAction = null;
            _hud.SetOnlineStatus($"Disconnected: {reason}");
        }

        // Once a match is on, its session deals with connection problems.

        private void HandleNetConnectionLost()
        {
            if (_session == null) _hud.SetOnlineStatus("Connection lost. Reconnecting; your room code still works...");
        }

        private void HandleNetReconnectFailed(string reason)
        {
            if (_session == null) _hud.SetOnlineStatus(reason);
        }

        private void HandleNetServerError(string code, string message)
        {
            if (_session == null) _hud.SetOnlineStatus($"Error ({code}): {message}");
        }

        private void HandleNetRoomCreated(string roomCode, PlayerColor color)
        {
            _hud.SetOnlineStatus($"Room created! Share code: {roomCode}  (Waiting for opponent...)");
        }

        private void HandleNetMatchStarted(string roomCode, PlayerColor localColor, string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            OpenOnlineSession().StartGame(opponentName, serialized, match);
        }

        private void HandleNetMatchResumed(PlayerColor localColor, string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            OpenOnlineSession().RestoreGame(opponentName, serialized, match);
        }

        private OnlineSession OpenOnlineSession()
        {
            if (_session is OnlineSession current) return current;
            var session = new OnlineSession(_net);
            OpenSession(session);
            return session;
        }

        // ------------------------------------------------------------------
        // Game History
        // ------------------------------------------------------------------

        private void HandleOpenHistory()
        {
            _audio.PlayUiClick();
            _hud.ShowHistory(LocalGameStore.LoadGames());
        }

        private void HandleWatchGame(GameRecord record)
        {
            _audio.PlayUiClick();
            ReplaySession replay = ReplaySession.Create(record);
            if (replay == null)
            {
                _hud.ShowHistoryMessage("This recording is damaged and can't be played.");
                return;
            }
            OpenSession(replay);
            replay.Begin();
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
            if (!string.IsNullOrWhiteSpace(url))
            {
                _net.ServerUrl = url.Trim();
            }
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
