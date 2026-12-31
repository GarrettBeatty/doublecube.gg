using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;
using DoubleCube.AI;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    public enum GameMode
    {
        VsAI,
        LocalPassAndPlay,
        OnlineMultiplayer
    }

    /// <summary>
    /// Orchestrates the full DoubleCube game loop across VsAI, Local Pass & Play,
    /// and Online Multiplayer modes, coordinating BoardView2D, GameHUD, ProceduralAudio,
    /// BackgammonAI, BackgammonNetClient, and Services.
    /// </summary>
    public class GameController : MonoBehaviour
    {
        public GameMode CurrentMode { get; private set; } = GameMode.VsAI;
        public AIDifficulty CurrentDifficulty { get; private set; } = AIDifficulty.Medium;
        public BoardState State => _state;

        private BoardView2D _boardView;
        private GameHUD _hud;
        private ProceduralAudio _audio;
        private BackgammonNetClient _net;

        private readonly BoardState _state = new BoardState();
        private readonly TurnHistory _turnHistory = new TurnHistory();
        private List<Move> _legalMoves = new List<Move>();
        private int? _selectedFrom;
        private bool _inMatch;
        private int _totalMovesInMatch;
        private Coroutine _aiCoroutine;
        private Coroutine _autoPassCoroutine;

        // Online pending lobby request
        private Action _pendingOnlineAction;
        private string _opponentName = "Opponent";

        private void Awake()
        {
            AnalyticsService.Instance.Initialize();
            DonationService.Instance.Initialize();
            AdsService.Instance.Initialize();

            _audio = GetComponent<ProceduralAudio>() ?? FindFirstObjectByType<ProceduralAudio>() ?? gameObject.AddComponent<ProceduralAudio>();
            _boardView = GetComponent<BoardView2D>() ?? FindFirstObjectByType<BoardView2D>() ?? gameObject.AddComponent<BoardView2D>();
            _hud = GetComponent<GameHUD>() ?? FindFirstObjectByType<GameHUD>() ?? gameObject.AddComponent<GameHUD>();
            _net = GetComponent<BackgammonNetClient>() ?? FindFirstObjectByType<BackgammonNetClient>() ?? gameObject.AddComponent<BackgammonNetClient>();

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
            _state.ResetStandard();
            _boardView.SyncBoard(_state, animate: false);
            _hud.ShowTitleScreen();
        }

        private void Update()
        {
            HandleKeyboardShortcuts();
        }

        // ------------------------------------------------------------------
        // Public Verification Helpers
        // ------------------------------------------------------------------

        public void StartQuickDemoVsAI(AIDifficulty difficulty = AIDifficulty.Medium)
        {
            StartVsAIMatch(difficulty);
        }

        public void RollAndAutoMoveForTest()
        {
            if (!_inMatch || _state.Phase == TurnPhase.GameOver) return;

            if (_state.Phase == TurnPhase.WaitingForRoll && IsLocalControlActive())
            {
                HandleRollClicked();
            }

            if (_state.Phase == TurnPhase.Moving && IsLocalControlActive())
            {
                var moves = BackgammonRules.GetLegalMoves(_state);
                if (moves.Count > 0)
                {
                    ExecuteLocalMove(moves[0]);
                }
            }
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
                    _boardView.OnDiceClicked += HandleRollClicked;
                }
                else
                {
                    _boardView.OnLocationClicked -= HandleBoardLocationClicked;
                    _boardView.OnDiceClicked -= HandleRollClicked;
                }
            }

            if (_hud != null)
            {
                if (subscribe)
                {
                    _hud.OnPlayVsAIClicked += HandlePlayVsAI;
                    _hud.OnPlayLocalClicked += HandlePlayLocal;
                    _hud.OnOpenOnlineLobbyClicked += HandleOpenOnlineLobby;
                    _hud.OnQuickMatchClicked += HandleQuickMatch;
                    _hud.OnCreateRoomClicked += HandleCreateRoom;
                    _hud.OnJoinRoomClicked += HandleJoinRoom;
                    _hud.OnOnlineBackClicked += HandleOnlineBack;

                    _hud.OnRollClicked += HandleRollClicked;
                    _hud.OnUndoClicked += HandleUndoClicked;
                    _hud.OnEndTurnClicked += HandleEndTurnClicked;
                    _hud.OnDoubleClicked += HandleDoubleClicked;
                    _hud.OnMenuClicked += HandleReturnToMenu;

                    _hud.OnDoubleResponseClicked += HandleDoubleResponse;
                    _hud.OnOpenSettingsClicked += HandleOpenSettings;
                    _hud.OnSfxVolumeChanged += HandleSfxVolumeChanged;
                    _hud.OnAnalyticsConsentChanged += HandleAnalyticsConsentChanged;
                    _hud.OnServerUrlChanged += HandleServerUrlChanged;
                    _hud.OnCloseSettingsClicked += HandleCloseSettings;

                    _hud.OnOpenSupportClicked += HandleOpenSupport;
                    _hud.OnDonationOptionClicked += HandleDonationOptionClicked;
                    _hud.OnSupporterToggleChanged += HandleSupporterToggleChanged;
                    _hud.OnCloseSupportClicked += HandleCloseSupport;

                    _hud.OnRematchClicked += HandleRematch;
                    _hud.OnMainMenuFromGameOverClicked += HandleReturnToMenu;
                }
                else
                {
                    _hud.OnPlayVsAIClicked -= HandlePlayVsAI;
                    _hud.OnPlayLocalClicked -= HandlePlayLocal;
                    _hud.OnOpenOnlineLobbyClicked -= HandleOpenOnlineLobby;
                    _hud.OnQuickMatchClicked -= HandleQuickMatch;
                    _hud.OnCreateRoomClicked -= HandleCreateRoom;
                    _hud.OnJoinRoomClicked -= HandleJoinRoom;
                    _hud.OnOnlineBackClicked -= HandleOnlineBack;

                    _hud.OnRollClicked -= HandleRollClicked;
                    _hud.OnUndoClicked -= HandleUndoClicked;
                    _hud.OnEndTurnClicked -= HandleEndTurnClicked;
                    _hud.OnDoubleClicked -= HandleDoubleClicked;
                    _hud.OnMenuClicked -= HandleReturnToMenu;

                    _hud.OnDoubleResponseClicked -= HandleDoubleResponse;
                    _hud.OnOpenSettingsClicked -= HandleOpenSettings;
                    _hud.OnSfxVolumeChanged -= HandleSfxVolumeChanged;
                    _hud.OnAnalyticsConsentChanged -= HandleAnalyticsConsentChanged;
                    _hud.OnServerUrlChanged -= HandleServerUrlChanged;
                    _hud.OnCloseSettingsClicked -= HandleCloseSettings;

                    _hud.OnOpenSupportClicked -= HandleOpenSupport;
                    _hud.OnDonationOptionClicked -= HandleDonationOptionClicked;
                    _hud.OnSupporterToggleChanged -= HandleSupporterToggleChanged;
                    _hud.OnCloseSupportClicked -= HandleCloseSupport;

                    _hud.OnRematchClicked -= HandleRematch;
                    _hud.OnMainMenuFromGameOverClicked -= HandleReturnToMenu;
                }
            }

            if (_net != null)
            {
                if (subscribe)
                {
                    _net.OnConnected += HandleNetConnected;
                    _net.OnDisconnected += HandleNetDisconnected;
                    _net.OnRoomCreated += HandleNetRoomCreated;
                    _net.OnMatchStarted += HandleNetMatchStarted;
                    _net.OnStateUpdated += HandleNetStateUpdated;
                    _net.OnDoubleOffered += HandleNetDoubleOffered;
                    _net.OnGameOver += HandleNetGameOver;
                    _net.OnOpponentDisconnected += HandleNetOpponentDisconnected;
                    _net.OnServerError += HandleNetServerError;
                }
                else
                {
                    _net.OnConnected -= HandleNetConnected;
                    _net.OnDisconnected -= HandleNetDisconnected;
                    _net.OnRoomCreated -= HandleNetRoomCreated;
                    _net.OnMatchStarted -= HandleNetMatchStarted;
                    _net.OnStateUpdated -= HandleNetStateUpdated;
                    _net.OnDoubleOffered -= HandleNetDoubleOffered;
                    _net.OnGameOver -= HandleNetGameOver;
                    _net.OnOpponentDisconnected -= HandleNetOpponentDisconnected;
                    _net.OnServerError -= HandleNetServerError;
                }
            }
        }

        // ------------------------------------------------------------------
        // Mode Launchers
        // ------------------------------------------------------------------

        private void HandlePlayVsAI(AIDifficulty difficulty)
        {
            _audio.PlayUiClick();
            StartVsAIMatch(difficulty);
        }

        private void StartVsAIMatch(AIDifficulty difficulty)
        {
            StopActiveCoroutines();
            CurrentMode = GameMode.VsAI;
            CurrentDifficulty = difficulty;
            StartLocalMatch("vs_ai", difficulty.ToString());
        }

        private void HandlePlayLocal()
        {
            _audio.PlayUiClick();
            StopActiveCoroutines();
            CurrentMode = GameMode.LocalPassAndPlay;
            StartLocalMatch("local_pass_and_play", "none");
        }

        private void StartLocalMatch(string analyticsMode, string difficultyLabel)
        {
            _inMatch = true;
            _totalMovesInMatch = 0;
            _selectedFrom = null;
            _state.ResetStandard();

            var (wDie, bDie, starter) = BackgammonRules.RollOpening();
            _state.CurrentTurn = starter;
            BackgammonRules.SetDice(_state, wDie, bDie);
            _turnHistory.BeginTurn(_state);

            _hud.ShowMatchHUD();
            _boardView.SyncBoard(_state, animate: false);
            _boardView.PlayDiceRollAnimation(wDie, bDie);
            _audio.PlayDiceRoll();

            string starterStr = starter == PlayerColor.White ? "White" : "Black";
            _hud.ShowToast($"Opening roll {wDie}-{bDie}: {starterStr} moves first!", 2.8f);

            AnalyticsService.Instance.TrackMatchStart(analyticsMode, difficultyLabel);
            RefreshTurnState();

            if (CurrentMode == GameMode.VsAI && _state.CurrentTurn == PlayerColor.Black)
            {
                _aiCoroutine = StartCoroutine(RunAITurnCoroutine(alreadyRolled: true));
            }
        }

        private void HandleOpenOnlineLobby()
        {
            _audio.PlayUiClick();
            StopActiveCoroutines();
            _inMatch = false;
            CurrentMode = GameMode.OnlineMultiplayer;
            _hud.ShowOnlineLobby(_net.ServerUrl, _net.IsConnected ? "Connected to server." : "Enter name & choose Quick Match or Room.");
        }

        private void HandleOnlineBack()
        {
            _audio.PlayUiClick();
            _pendingOnlineAction = null;
            _net.Disconnect();
            _hud.ShowTitleScreen();
        }

        private void HandleReturnToMenu()
        {
            _audio.PlayUiClick();
            StopActiveCoroutines();
            _inMatch = false;
            _selectedFrom = null;
            if (CurrentMode == GameMode.OnlineMultiplayer && _net.IsConnected)
            {
                _net.Disconnect();
            }
            _boardView.SetHighlights(null, null, PlayerColor.White);
            _hud.HideGameOver();
            _hud.HideDoubleOffer();
            _hud.ShowTitleScreen();
        }

        private void HandleRematch()
        {
            _audio.PlayUiClick();
            _hud.HideGameOver();
            if (CurrentMode == GameMode.VsAI)
            {
                StartVsAIMatch(CurrentDifficulty);
            }
            else if (CurrentMode == GameMode.LocalPassAndPlay)
            {
                StartLocalMatch("local_pass_and_play", "none");
            }
            else if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _net.SendRematch();
                _hud.ShowToast("Rematch requested — waiting for opponent...", 3f);
            }
        }

        // ------------------------------------------------------------------
        // Match Input & Gameplay Actions
        // ------------------------------------------------------------------

        private void HandleRollClicked()
        {
            if (!_inMatch || !IsLocalControlActive() || _state.Phase != TurnPhase.WaitingForRoll) return;

            if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _audio.PlayDiceRoll();
                _net.SendRollDice();
                return;
            }

            BackgammonRules.RollDice(_state);
            _turnHistory.BeginTurn(_state);
            _selectedFrom = null;

            _audio.PlayDiceRoll();
            _boardView.PlayDiceRollAnimation(_state.Dice[0], _state.Dice[1]);
            RefreshTurnState();

            if (_legalMoves.Count == 0)
            {
                _hud.ShowToast($"Rolled {_state.Dice[0]}-{_state.Dice[1]}: No legal moves — passing turn.", 2.2f);
                _autoPassCoroutine = StartCoroutine(AutoPassAfterDelay(1.35f));
            }
        }

        private void HandleBoardLocationClicked(int location)
        {
            if (!_inMatch || !IsLocalControlActive() || _state.Phase != TurnPhase.Moving) return;
            if (_hud.IsAnyModalOpen()) return;

            // Smart Quick-Move UX: clicking an already-selected source executes the highest-die legal move from it
            if (_selectedFrom.HasValue && _selectedFrom.Value == location)
            {
                Move? quickMove = FindHighestDieMoveFrom(location);
                if (quickMove.HasValue)
                {
                    DispatchPlayerMove(quickMove.Value);
                    return;
                }

                _selectedFrom = null;
                _audio.PlayUiClick();
                _boardView.SetHighlights(null, _legalMoves, _state.CurrentTurn);
                return;
            }

            // If a source is selected, check if clicked location is a valid destination
            if (_selectedFrom.HasValue)
            {
                Move? chosen = FindMatchingMove(_selectedFrom.Value, location);
                if (chosen.HasValue)
                {
                    DispatchPlayerMove(chosen.Value);
                    return;
                }
            }

            // Otherwise, check if clicked location is a valid source
            if (HasMoveFrom(location))
            {
                _selectedFrom = location;
                _audio.PlayUiClick();
                _boardView.SetHighlights(_selectedFrom, _legalMoves, _state.CurrentTurn);
            }
            else if (_selectedFrom.HasValue)
            {
                _selectedFrom = null;
                _boardView.SetHighlights(null, _legalMoves, _state.CurrentTurn);
            }
        }

        private void DispatchPlayerMove(Move move)
        {
            if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _selectedFrom = null;
                _net.SendMove(move.From, move.To);
            }
            else
            {
                ExecuteLocalMove(move);
            }
        }

        private void ExecuteLocalMove(Move move)
        {
            BackgammonRules.ApplyMove(_state, move);
            _turnHistory.PushState(_state);
            _totalMovesInMatch++;
            _selectedFrom = null;

            PlayMoveSound(move);
            _boardView.SyncBoard(_state, animate: true);

            if (_state.Phase == TurnPhase.GameOver && _state.Winner.HasValue)
            {
                HandleMatchFinished(_state.Winner.Value);
                return;
            }

            RefreshTurnState();

            if (_legalMoves.Count == 0 && _state.RemainingDice.Count > 0)
            {
                _hud.ShowToast("No remaining legal moves — click End Turn.", 2.2f);
            }
        }

        private void HandleUndoClicked()
        {
            if (!_inMatch || !IsLocalControlActive() || _state.Phase != TurnPhase.Moving) return;

            if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _audio.PlayUiClick();
                _net.SendUndoTurn();
                return;
            }

            if (!_turnHistory.CanUndo) return;

            BoardState prev = _turnHistory.UndoOne();
            if (prev != null)
            {
                CopyState(prev, _state);
                _selectedFrom = null;
                _audio.PlayUiClick();
                _boardView.SyncBoard(_state, animate: true);
                RefreshTurnState();
            }
        }

        private void HandleEndTurnClicked()
        {
            if (!_inMatch || !IsLocalControlActive() || _state.Phase != TurnPhase.Moving) return;

            if (_legalMoves.Count > 0)
            {
                _hud.ShowToast("You must play all legal dice before ending your turn.", 2.0f);
                return;
            }

            if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _audio.PlayTurnChime();
                _net.SendEndTurn();
                return;
            }

            CompleteLocalTurn();
        }

        private void CompleteLocalTurn()
        {
            BackgammonRules.EndTurn(_state);
            _turnHistory.Clear();
            _selectedFrom = null;
            _audio.PlayTurnChime();
            _boardView.SyncBoard(_state, animate: true);
            RefreshTurnState();

            if (CurrentMode == GameMode.VsAI && _state.CurrentTurn == PlayerColor.Black && _state.Phase != TurnPhase.GameOver)
            {
                _aiCoroutine = StartCoroutine(RunAITurnCoroutine(alreadyRolled: false));
            }
        }

        private void HandleDoubleClicked()
        {
            if (!_inMatch || !IsLocalControlActive()) return;
            if (!BackgammonRules.CanOfferDouble(_state, _state.CurrentTurn)) return;

            if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _audio.PlayUiClick();
                _net.SendOfferDouble();
                return;
            }

            if (!BackgammonRules.OfferDouble(_state)) return;

            _audio.PlayUiClick();
            RefreshTurnState();

            if (CurrentMode == GameMode.VsAI)
            {
                StartCoroutine(AIRespondToDoubleCoroutine());
            }
            else
            {
                _hud.ShowDoubleOffer(_state.CurrentTurn, _state.DoublingCube * 2);
            }
        }

        private void HandleDoubleResponse(bool accept)
        {
            _audio.PlayUiClick();
            _hud.HideDoubleOffer();

            if (CurrentMode == GameMode.OnlineMultiplayer)
            {
                _net.SendRespondDouble(accept);
                return;
            }

            BackgammonRules.RespondDouble(_state, accept);
            _boardView.SyncBoard(_state, animate: true);

            if (_state.Phase == TurnPhase.GameOver && _state.Winner.HasValue)
            {
                HandleMatchFinished(_state.Winner.Value);
                return;
            }

            _hud.ShowToast($"Double accepted! Stakes are now {_state.DoublingCube}x.", 2.4f);
            RefreshTurnState();

            if (CurrentMode == GameMode.VsAI && _state.CurrentTurn == PlayerColor.Black)
            {
                _aiCoroutine = StartCoroutine(RunAITurnCoroutine(alreadyRolled: false));
            }
        }

        // ------------------------------------------------------------------
        // AI Coroutines
        // ------------------------------------------------------------------

        private IEnumerator RunAITurnCoroutine(bool alreadyRolled)
        {
            yield return new WaitForSeconds(0.55f);

            if (!_inMatch || _state.Phase == TurnPhase.GameOver || _state.CurrentTurn != PlayerColor.Black)
                yield break;

            if (!alreadyRolled && _state.Phase == TurnPhase.WaitingForRoll)
            {
                if (BackgammonAI.ShouldOfferDouble(_state, PlayerColor.Black, CurrentDifficulty))
                {
                    if (BackgammonRules.OfferDouble(_state))
                    {
                        _audio.PlayTurnChime();
                        RefreshTurnState();
                        _hud.ShowDoubleOffer(PlayerColor.Black, _state.DoublingCube * 2);
                        yield break;
                    }
                }

                BackgammonRules.RollDice(_state);
                _audio.PlayDiceRoll();
                _boardView.PlayDiceRollAnimation(_state.Dice[0], _state.Dice[1]);
                RefreshTurnState();
                yield return new WaitForSeconds(0.68f);
            }

            List<Move> plannedMoves = BackgammonAI.ChooseTurnMoves(_state, CurrentDifficulty);
            if (plannedMoves == null || plannedMoves.Count == 0)
            {
                _hud.ShowToast($"Computer rolled {_state.Dice[0]}-{_state.Dice[1]}: No legal moves.", 2.0f);
                yield return new WaitForSeconds(0.95f);
                if (_inMatch && _state.Phase != TurnPhase.GameOver)
                {
                    CompleteLocalTurn();
                }
                yield break;
            }

            for (int i = 0; i < plannedMoves.Count; i++)
            {
                if (!_inMatch || _state.Phase == TurnPhase.GameOver) yield break;

                Move m = plannedMoves[i];
                BackgammonRules.ApplyMove(_state, m);
                _totalMovesInMatch++;
                PlayMoveSound(m);
                _boardView.SyncBoard(_state, animate: true);
                RefreshTurnState();

                if (_state.Phase == TurnPhase.GameOver && _state.Winner.HasValue)
                {
                    yield return new WaitForSeconds(0.4f);
                    HandleMatchFinished(_state.Winner.Value);
                    yield break;
                }

                yield return new WaitForSeconds(0.45f);
            }

            yield return new WaitForSeconds(0.3f);
            if (_inMatch && _state.Phase != TurnPhase.GameOver)
            {
                CompleteLocalTurn();
            }
        }

        private IEnumerator AIRespondToDoubleCoroutine()
        {
            _hud.ShowToast("Computer is considering your double...", 1.5f);
            yield return new WaitForSeconds(0.75f);

            bool accept = BackgammonAI.ShouldAcceptDouble(_state, PlayerColor.Black, CurrentDifficulty);
            BackgammonRules.RespondDouble(_state, accept);
            _boardView.SyncBoard(_state, animate: true);

            if (!accept && _state.Winner.HasValue)
            {
                _hud.ShowToast("Computer dropped the double!", 2.2f);
                HandleMatchFinished(_state.Winner.Value);
            }
            else
            {
                _hud.ShowToast($"Computer accepted! Cube is now {_state.DoublingCube}x.", 2.4f);
                RefreshTurnState();
            }
        }

        private IEnumerator AutoPassAfterDelay(float delay)
        {
            yield return new WaitForSeconds(delay);
            if (_inMatch && _state.Phase == TurnPhase.Moving && BackgammonRules.GetLegalMoves(_state).Count == 0)
            {
                CompleteLocalTurn();
            }
        }

        // ------------------------------------------------------------------
        // Online Multiplayer Handlers
        // ------------------------------------------------------------------

        private void HandleQuickMatch(string playerName, string serverUrl)
        {
            _audio.PlayUiClick();
            ConnectAndRun(serverUrl, () =>
            {
                _hud.SetOnlineStatus("Searching for an opponent...");
                _net.QuickMatch(playerName);
            });
        }

        private void HandleCreateRoom(string playerName, string serverUrl)
        {
            _audio.PlayUiClick();
            ConnectAndRun(serverUrl, () =>
            {
                _hud.SetOnlineStatus("Creating private room...");
                _net.CreateRoom(playerName);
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
            if (_inMatch && CurrentMode == GameMode.OnlineMultiplayer)
            {
                _hud.ShowToast($"Disconnected: {reason}", 3.5f);
            }
            else
            {
                _hud.SetOnlineStatus($"Disconnected: {reason}");
            }
        }

        private void HandleNetRoomCreated(string roomCode, PlayerColor color)
        {
            _hud.SetOnlineStatus($"Room created! Share code: {roomCode}  (Waiting for opponent...)");
        }

        private void HandleNetMatchStarted(string roomCode, PlayerColor localColor, string opponentName, SerializedBoardState serialized)
        {
            CurrentMode = GameMode.OnlineMultiplayer;
            _opponentName = string.IsNullOrEmpty(opponentName) ? "Opponent" : opponentName;
            _inMatch = true;
            _totalMovesInMatch = 0;
            _selectedFrom = null;

            serialized?.ApplyTo(_state);
            _hud.ShowMatchHUD();
            _boardView.SyncBoard(_state, animate: false);
            if (_state.Dice[0] > 0 && _state.Dice[1] > 0)
            {
                _boardView.PlayDiceRollAnimation(_state.Dice[0], _state.Dice[1]);
                _audio.PlayDiceRoll();
            }

            string youStr = localColor == PlayerColor.White ? "White (Ivory)" : "Black (Ebony)";
            _hud.ShowToast($"Match vs {_opponentName} started! You are {youStr}.", 3.0f);
            AnalyticsService.Instance.TrackMatchStart("online", "multiplayer");
            RefreshTurnState();
        }

        private void HandleNetStateUpdated(SerializedBoardState serialized, string lastEvent)
        {
            if (!_inMatch || CurrentMode != GameMode.OnlineMultiplayer || serialized == null) return;

            int prevD0 = _state.Dice[0];
            int prevD1 = _state.Dice[1];
            serialized.ApplyTo(_state);
            _selectedFrom = null;

            bool diceChanged = _state.Dice[0] > 0 && (_state.Dice[0] != prevD0 || _state.Dice[1] != prevD1);
            _boardView.SyncBoard(_state, animate: true);

            if (diceChanged && (lastEvent == "roll_dice" || string.IsNullOrEmpty(lastEvent)))
            {
                _boardView.PlayDiceRollAnimation(_state.Dice[0], _state.Dice[1]);
                _audio.PlayDiceRoll();
            }
            else if (lastEvent == "make_move")
            {
                _audio.PlayCheckerMove();
            }

            if (!string.IsNullOrEmpty(lastEvent))
            {
                _hud.ShowToast(lastEvent.Replace('_', ' '), 1.6f);
            }

            RefreshTurnState();
        }

        private void HandleNetDoubleOffered(PlayerColor by, int newValue)
        {
            if (!_inMatch || CurrentMode != GameMode.OnlineMultiplayer) return;
            _audio.PlayTurnChime();
            if (by != _net.LocalColor)
            {
                _hud.ShowDoubleOffer(by, newValue);
            }
            else
            {
                _hud.ShowToast($"Offered double to {newValue}x — waiting for {_opponentName}...", 3.0f);
            }
        }

        private void HandleNetGameOver(PlayerColor winner, string winTypeStr, int points, SerializedBoardState serialized)
        {
            if (serialized != null)
            {
                serialized.ApplyTo(_state);
                _boardView.SyncBoard(_state, animate: true);
            }
            WinType wt = NetProtocol.ParseWinType(winTypeStr);
            if (wt == WinType.None) wt = WinType.Normal;
            var info = new WinInfo(winner, wt, Mathf.Max(1, points));
            _state.Winner = info;
            _state.Phase = TurnPhase.GameOver;
            HandleMatchFinished(info);
        }

        private void HandleNetOpponentDisconnected()
        {
            _hud.ShowToast($"{_opponentName} disconnected from the match.", 4.0f);
        }

        private void HandleNetServerError(string code, string message)
        {
            if (_inMatch && CurrentMode == GameMode.OnlineMultiplayer)
            {
                _hud.ShowToast($"Server: {message}", 3.0f);
            }
            else
            {
                _hud.SetOnlineStatus($"Error ({code}): {message}");
            }
        }

        // ------------------------------------------------------------------
        // Settings & Support Modal Handlers
        // ------------------------------------------------------------------

        private void HandleOpenSettings()
        {
            _audio.PlayUiClick();
            _hud.ShowSettingsModal(_audio.SfxVolume, AnalyticsService.Instance.ConsentEnabled, _net.ServerUrl);
        }

        private void HandleSfxVolumeChanged(float v)
        {
            _audio.SetSfxVolume(v);
        }

        private void HandleAnalyticsConsentChanged(bool enabled)
        {
            AnalyticsService.Instance.ConsentEnabled = enabled;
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

        // ------------------------------------------------------------------
        // Helpers
        // ------------------------------------------------------------------

        private void HandleMatchFinished(WinInfo win)
        {
            StopActiveCoroutines();
            _selectedFrom = null;
            _legalMoves.Clear();
            _boardView.SetHighlights(null, null, _state.CurrentTurn);
            _audio.PlayVictory();
            _hud.ShowGameOver(win);

            string modeStr = CurrentMode == GameMode.VsAI ? "vs_ai"
                           : CurrentMode == GameMode.LocalPassAndPlay ? "local"
                           : "online";
            AnalyticsService.Instance.TrackMatchEnd(modeStr, win.Winner.ToString(), win.Type.ToString(), _totalMovesInMatch);
            AdsService.Instance.ShowPostMatchInterstitialIfAllowed();
        }

        private void RefreshTurnState()
        {
            bool localTurn = IsLocalControlActive();
            _legalMoves = (_state.Phase == TurnPhase.Moving && localTurn)
                ? BackgammonRules.GetLegalMoves(_state)
                : new List<Move>();

            _boardView.SetHighlights(_selectedFrom, _legalMoves, _state.CurrentTurn);

            bool canUndo = _state.Phase == TurnPhase.Moving &&
                           (CurrentMode == GameMode.OnlineMultiplayer ? _state.RemainingDice.Count < (_state.Dice[0] == _state.Dice[1] ? 4 : 2) : _turnHistory.CanUndo);
            bool canEndTurn = _state.Phase == TurnPhase.Moving && _legalMoves.Count == 0;
            bool canDouble = BackgammonRules.CanOfferDouble(_state, _state.CurrentTurn);

            string modeLabel = CurrentMode == GameMode.VsAI ? $"vs AI ({CurrentDifficulty})"
                             : CurrentMode == GameMode.LocalPassAndPlay ? "Local 2P"
                             : $"Online ({_net.CurrentRoomCode ?? "Match"})";

            _hud.UpdateMatchHUD(_state, localTurn, canUndo, canEndTurn, canDouble, modeLabel);
        }

        private bool IsLocalControlActive()
        {
            if (!_inMatch || _state.Phase == TurnPhase.GameOver || _state.Phase == TurnPhase.DoubleOffered)
                return false;

            switch (CurrentMode)
            {
                case GameMode.VsAI:
                    return _state.CurrentTurn == PlayerColor.White;
                case GameMode.LocalPassAndPlay:
                    return true;
                case GameMode.OnlineMultiplayer:
                    return _net.IsConnected && _state.CurrentTurn == _net.LocalColor;
                default:
                    return false;
            }
        }

        private bool HasMoveFrom(int from)
        {
            for (int i = 0; i < _legalMoves.Count; i++)
            {
                if (_legalMoves[i].From == from) return true;
            }
            return false;
        }

        private Move? FindMatchingMove(int from, int to)
        {
            Move? fallback = null;
            for (int i = 0; i < _legalMoves.Count; i++)
            {
                Move m = _legalMoves[i];
                if (m.From == from && m.To == to)
                {
                    if (!fallback.HasValue || m.DieUsed < fallback.Value.DieUsed)
                        fallback = m;
                }
            }
            return fallback;
        }

        private Move? FindHighestDieMoveFrom(int from)
        {
            Move? best = null;
            for (int i = 0; i < _legalMoves.Count; i++)
            {
                Move m = _legalMoves[i];
                if (m.From == from)
                {
                    if (!best.HasValue || m.DieUsed > best.Value.DieUsed)
                        best = m;
                }
            }
            return best;
        }

        private void PlayMoveSound(Move move)
        {
            if (move.IsHit) _audio.PlayHit();
            else if (move.IsBearOff) _audio.PlayBearOff();
            else _audio.PlayCheckerMove();
        }

        private void StopActiveCoroutines()
        {
            if (_aiCoroutine != null)
            {
                StopCoroutine(_aiCoroutine);
                _aiCoroutine = null;
            }
            if (_autoPassCoroutine != null)
            {
                StopCoroutine(_autoPassCoroutine);
                _autoPassCoroutine = null;
            }
        }

        private void HandleKeyboardShortcuts()
        {
            Keyboard kb = Keyboard.current;
            if (kb == null) return;

            if (kb.escapeKey.wasPressedThisFrame && _hud.IsAnyModalOpen())
            {
                _hud.CloseNonBlockingModals();
                return;
            }

            if (!_inMatch || _hud.IsAnyModalOpen()) return;

            if (kb.spaceKey.wasPressedThisFrame)
            {
                HandleRollClicked();
            }
            else if (kb.zKey.wasPressedThisFrame)
            {
                HandleUndoClicked();
            }
            else if (kb.enterKey.wasPressedThisFrame || kb.numpadEnterKey.wasPressedThisFrame)
            {
                HandleEndTurnClicked();
            }
        }

        private static void CopyState(BoardState src, BoardState dst)
        {
            Array.Copy(src.Points, dst.Points, 24);
            dst.WhiteBar = src.WhiteBar;
            dst.BlackBar = src.BlackBar;
            dst.WhiteOff = src.WhiteOff;
            dst.BlackOff = src.BlackOff;
            dst.CurrentTurn = src.CurrentTurn;
            dst.Dice[0] = src.Dice[0];
            dst.Dice[1] = src.Dice[1];
            dst.RemainingDice.Clear();
            dst.RemainingDice.AddRange(src.RemainingDice);
            dst.DoublingCube = src.DoublingCube;
            dst.CubeOwner = src.CubeOwner;
            dst.Phase = src.Phase;
            dst.Winner = src.Winner;
        }
    }
}
