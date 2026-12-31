using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using OpenBackgammon.AI;
using OpenBackgammon.Core;
using OpenBackgammon.Services;

namespace OpenBackgammon.UI
{
    /// <summary>
    /// Responsive uGUI Canvas (ScreenSpaceCamera) styled strictly with OpenBackgammon.Core.Palette
    /// and LegacyRuntime.ttf so text renders crisply without requiring TMP Essentials.
    /// </summary>
    public class GameHUD : MonoBehaviour
    {
        public event Action<AIDifficulty> OnPlayVsAIClicked;
        public event Action OnPlayLocalClicked;
        public event Action OnOpenOnlineLobbyClicked;
        public event Action<string, string> OnQuickMatchClicked;
        public event Action<string, string> OnCreateRoomClicked;
        public event Action<string, string, string> OnJoinRoomClicked;
        public event Action OnOnlineBackClicked;

        public event Action OnRollClicked;
        public event Action OnUndoClicked;
        public event Action OnEndTurnClicked;
        public event Action OnDoubleClicked;
        public event Action OnMenuClicked;

        public event Action<bool> OnDoubleResponseClicked;
        public event Action OnOpenSettingsClicked;
        public event Action<float> OnSfxVolumeChanged;
        public event Action<bool> OnAnalyticsConsentChanged;
        public event Action<string> OnServerUrlChanged;
        public event Action OnCloseSettingsClicked;

        public event Action OnOpenSupportClicked;
        public event Action<string> OnDonationOptionClicked;
        public event Action<bool> OnSupporterToggleChanged;
        public event Action OnCloseSupportClicked;

        public event Action OnRematchClicked;
        public event Action OnMainMenuFromGameOverClicked;

        private bool _built;
        private Canvas _canvas;
        private Font _font;
        private Sprite _emblemSprite;
        private Sprite _panelBgSprite;
        private readonly List<Sprite> _runtimeSprites = new List<Sprite>();

        // Root panels
        private GameObject _titlePanel;
        private GameObject _onlinePanel;
        private GameObject _matchHudRoot;
        private GameObject _doubleModal;
        private GameObject _settingsModal;
        private GameObject _supportModal;
        private GameObject _gameOverModal;

        // Title difficulty selector
        private AIDifficulty _selectedDifficulty = AIDifficulty.Medium;
        private Image _diffEasyBg;
        private Image _diffMediumBg;
        private Image _diffHardBg;

        // Online lobby widgets
        private InputField _onlineNameInput;
        private InputField _onlineServerInput;
        private InputField _onlineRoomCodeInput;
        private Text _onlineStatusText;

        // Match HUD widgets
        private Text _whiteStatsText;
        private Text _turnBannerText;
        private Text _blackStatsText;
        private Text _diceReadoutText;
        private Button _rollButton;
        private Button _undoButton;
        private Button _endTurnButton;
        private Button _doubleButton;
        private GameObject _toastContainer;
        private Text _toastText;
        private float _toastTimer;

        // Double modal widgets
        private Text _doubleOfferBody;

        // Settings modal widgets
        private Slider _sfxSlider;
        private Text _sfxValueText;
        private Toggle _analyticsToggle;
        private InputField _settingsServerInput;
        private bool _suppressCallbacks;

        // Support modal widgets
        private Transform _donationButtonsContainer;
        private Toggle _supporterToggle;

        // Game Over modal widgets
        private Text _gameOverTitle;
        private Text _gameOverSubtitle;

        private void Awake()
        {
            BuildUIIfNeeded();
        }

        private void Update()
        {
            if (_toastTimer > 0f)
            {
                _toastTimer -= Time.unscaledDeltaTime;
                if (_toastTimer <= 0f && _toastContainer != null)
                {
                    _toastContainer.SetActive(false);
                }
            }
        }

        private void OnDestroy()
        {
            for (int i = 0; i < _runtimeSprites.Count; i++)
            {
                if (_runtimeSprites[i] != null)
                {
                    if (Application.isPlaying) Destroy(_runtimeSprites[i]);
                    else DestroyImmediate(_runtimeSprites[i]);
                }
            }
            _runtimeSprites.Clear();
        }

        public void BuildUIIfNeeded()
        {
            if (_built) return;
            _built = true;

            _font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (_font == null)
            {
                _font = Font.CreateDynamicFontFromOSFont("Arial", 24);
            }

            _emblemSprite = LoadArtSprite("Art/title_emblem");
            _panelBgSprite = LoadArtSprite("Art/ui_panel_bg");

            BuildCanvas();
            BuildTitlePanel();
            BuildOnlineLobbyPanel();
            BuildMatchHUD();
            BuildDoubleOfferModal();
            BuildSettingsModal();
            BuildSupportModal();
            BuildGameOverModal();

            ShowTitleScreen();
        }

        // ------------------------------------------------------------------
        // Public Screen / Modal Controls
        // ------------------------------------------------------------------

        public void ShowTitleScreen()
        {
            BuildUIIfNeeded();
            _titlePanel.SetActive(true);
            _onlinePanel.SetActive(false);
            _matchHudRoot.SetActive(false);
            _doubleModal.SetActive(false);
            _gameOverModal.SetActive(false);
            RefreshDifficultyVisuals();
        }

        public void ShowOnlineLobby(string serverUrl, string status = "")
        {
            BuildUIIfNeeded();
            _titlePanel.SetActive(false);
            _onlinePanel.SetActive(true);
            _matchHudRoot.SetActive(false);
            _doubleModal.SetActive(false);
            _gameOverModal.SetActive(false);

            if (_onlineServerInput != null && !string.IsNullOrEmpty(serverUrl))
                _onlineServerInput.text = serverUrl;
            SetOnlineStatus(status);
        }

        public void SetOnlineStatus(string status)
        {
            if (_onlineStatusText != null)
                _onlineStatusText.text = string.IsNullOrEmpty(status) ? "Ready to connect." : status;
        }

        public void ShowMatchHUD()
        {
            BuildUIIfNeeded();
            _titlePanel.SetActive(false);
            _onlinePanel.SetActive(false);
            _matchHudRoot.SetActive(true);
            _doubleModal.SetActive(false);
            _gameOverModal.SetActive(false);
        }

        public void UpdateMatchHUD(
            BoardState state,
            bool isLocalTurn,
            bool canUndo,
            bool canEndTurn,
            bool canDouble,
            string modeLabel)
        {
            BuildUIIfNeeded();
            if (state == null) return;

            int wPips = state.GetPipCount(PlayerColor.White);
            int bPips = state.GetPipCount(PlayerColor.Black);

            _whiteStatsText.text = $"WHITE (Ivory)   Pips: {wPips}   Off: {state.WhiteOff}/15" +
                                   (state.WhiteBar > 0 ? $"   Bar: {state.WhiteBar}" : "");
            _blackStatsText.text = $"BLACK (Ebony)   Pips: {bPips}   Off: {state.BlackOff}/15" +
                                   (state.BlackBar > 0 ? $"   Bar: {state.BlackBar}" : "");

            string turnWho = state.CurrentTurn == PlayerColor.White ? "WHITE'S TURN" : "BLACK'S TURN";
            string cubeStr = $"CUBE {state.DoublingCube}x";
            if (state.CubeOwner.HasValue)
                cubeStr += state.CubeOwner.Value == PlayerColor.White ? " (W)" : " (B)";
            _turnBannerText.text = $"{turnWho}   •   {cubeStr}   •   {modeLabel}";

            if (state.Dice[0] > 0 && state.Dice[1] > 0)
            {
                string rem = state.RemainingDice.Count > 0
                    ? $"  [Left: {string.Join(", ", state.RemainingDice)}]"
                    : "  [Done]";
                _diceReadoutText.text = $"Dice: {state.Dice[0]} - {state.Dice[1]}{rem}";
            }
            else
            {
                _diceReadoutText.text = state.Phase == TurnPhase.WaitingForRoll ? "Dice: Ready to Roll" : "Dice: —";
            }

            bool canRoll = isLocalTurn && state.Phase == TurnPhase.WaitingForRoll;
            SetButtonInteractable(_rollButton, canRoll);
            SetButtonInteractable(_undoButton, isLocalTurn && canUndo);
            SetButtonInteractable(_endTurnButton, isLocalTurn && canEndTurn);
            SetButtonInteractable(_doubleButton, isLocalTurn && canDouble);
        }

        public void ShowToast(string message, float duration = 2.6f)
        {
            BuildUIIfNeeded();
            if (_toastContainer == null || _toastText == null) return;
            _toastText.text = message;
            _toastContainer.SetActive(true);
            _toastTimer = duration;
        }

        public void ShowDoubleOffer(PlayerColor offerer, int newCubeValue)
        {
            BuildUIIfNeeded();
            string who = offerer == PlayerColor.White ? "White" : "Black";
            _doubleOfferBody.text = $"{who} offers to double the stakes to {newCubeValue}x.\nDo you accept the cube or drop the game?";
            _doubleModal.SetActive(true);
        }

        public void HideDoubleOffer()
        {
            if (_doubleModal != null) _doubleModal.SetActive(false);
        }

        public void ShowSettingsModal(float sfxVolume, bool analyticsConsent, string serverUrl)
        {
            BuildUIIfNeeded();
            _suppressCallbacks = true;
            if (_sfxSlider != null) _sfxSlider.value = Mathf.Clamp01(sfxVolume);
            if (_sfxValueText != null) _sfxValueText.text = $"{Mathf.RoundToInt(sfxVolume * 100f)}%";
            if (_analyticsToggle != null) _analyticsToggle.isOn = analyticsConsent;
            if (_settingsServerInput != null) _settingsServerInput.text = serverUrl ?? "ws://localhost:8080/ws";
            _suppressCallbacks = false;
            _settingsModal.SetActive(true);
        }

        public void HideSettingsModal()
        {
            if (_settingsModal != null) _settingsModal.SetActive(false);
        }

        public void ShowSupportModal(IReadOnlyList<DonationOption> options, bool isSupporter)
        {
            BuildUIIfNeeded();
            RebuildDonationButtons(options);
            _suppressCallbacks = true;
            if (_supporterToggle != null) _supporterToggle.isOn = isSupporter;
            _suppressCallbacks = false;
            _supportModal.SetActive(true);
        }

        public void HideSupportModal()
        {
            if (_supportModal != null) _supportModal.SetActive(false);
        }

        public void ShowGameOver(WinInfo win)
        {
            BuildUIIfNeeded();
            string winnerName = win.Winner == PlayerColor.White ? "WHITE (IVORY) WINS!" : "BLACK (EBONY) WINS!";
            _gameOverTitle.text = winnerName;
            string typeLabel = win.Type == WinType.Backgammon ? "Backgammon (3x)"
                             : win.Type == WinType.Gammon ? "Gammon (2x)"
                             : "Standard Win (1x)";
            _gameOverSubtitle.text = $"{typeLabel}   •   {win.Points} Point{(win.Points == 1 ? "" : "s")} Awarded";
            _gameOverModal.SetActive(true);
        }

        public void HideGameOver()
        {
            if (_gameOverModal != null) _gameOverModal.SetActive(false);
        }

        public bool IsAnyModalOpen()
        {
            return (_settingsModal != null && _settingsModal.activeSelf)
                || (_supportModal != null && _supportModal.activeSelf)
                || (_doubleModal != null && _doubleModal.activeSelf)
                || (_gameOverModal != null && _gameOverModal.activeSelf);
        }

        public void CloseNonBlockingModals()
        {
            HideSettingsModal();
            HideSupportModal();
        }

        // ------------------------------------------------------------------
        // Canvas & Panel Builders
        // ------------------------------------------------------------------

        private void BuildCanvas()
        {
            var canvasGo = new GameObject("OpenBackgammonCanvas");
            canvasGo.transform.SetParent(transform, false);

            _canvas = canvasGo.AddComponent<Canvas>();
            _canvas.renderMode = RenderMode.ScreenSpaceCamera;
            _canvas.worldCamera = Camera.main;
            _canvas.planeDistance = 2f;
            _canvas.sortingOrder = 10;

            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920f, 1080f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 0.5f;

            canvasGo.AddComponent<GraphicRaycaster>();
        }

        private void BuildTitlePanel()
        {
            _titlePanel = CreateFullscreenDimmer("TitlePanel", Palette.Hex("#0F1915", 0.72f));

            RectTransform card = CreateCard(_titlePanel.transform, "TitleCard", new Vector2(720f, 820f), Palette.PanelCard, true);

            // Emblem image
            if (_emblemSprite != null)
            {
                var emblemGo = new GameObject("TitleEmblem");
                emblemGo.transform.SetParent(card, false);
                var rt = emblemGo.AddComponent<RectTransform>();
                rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 1f);
                rt.anchoredPosition = new Vector2(0f, -108f);
                rt.sizeDelta = new Vector2(150f, 150f);
                var img = emblemGo.AddComponent<Image>();
                img.sprite = _emblemSprite;
                img.preserveAspect = true;
                var outline = emblemGo.AddComponent<Outline>();
                outline.effectColor = Palette.BrassAccent;
                outline.effectDistance = new Vector2(2f, -2f);
            }

            CreateText(card, "TitleHeading", "OPEN BACKGAMMON", 48, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 185f), new Vector2(640f, 64f), TextAnchor.MiddleCenter);

            CreateText(card, "TitleSubtitle", "Open-Source 3D Parlor Backgammon", 22, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, 132f), new Vector2(620f, 36f), TextAnchor.MiddleCenter);

            // Difficulty segmented selector
            CreateText(card, "DiffLabel", "COMPUTER DIFFICULTY", 16, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 78f), new Vector2(540f, 26f), TextAnchor.MiddleCenter);

            _diffEasyBg = CreateButton(card, "BtnDiffEasy", "Easy", new Vector2(-175f, 34f), new Vector2(165f, 48f),
                Palette.WalnutMid, Palette.TextCream, 20, () => { _selectedDifficulty = AIDifficulty.Easy; RefreshDifficultyVisuals(); }).GetComponent<Image>();
            _diffMediumBg = CreateButton(card, "BtnDiffMed", "Medium", new Vector2(0f, 34f), new Vector2(165f, 48f),
                Palette.BrassAccent, Palette.PanelCard, 20, () => { _selectedDifficulty = AIDifficulty.Medium; RefreshDifficultyVisuals(); }).GetComponent<Image>();
            _diffHardBg = CreateButton(card, "BtnDiffHard", "Hard", new Vector2(175f, 34f), new Vector2(165f, 48f),
                Palette.WalnutMid, Palette.TextCream, 20, () => { _selectedDifficulty = AIDifficulty.Hard; RefreshDifficultyVisuals(); }).GetComponent<Image>();

            // Mode buttons
            CreateButton(card, "BtnPlayAI", "PLAY VS COMPUTER", new Vector2(0f, -48f), new Vector2(520f, 66f),
                Palette.BrassAccent, Palette.PanelCard, 24, () => OnPlayVsAIClicked?.Invoke(_selectedDifficulty));

            CreateButton(card, "BtnPlayLocal", "LOCAL PASS & PLAY (2 PLAYERS)", new Vector2(0f, -130f), new Vector2(520f, 62f),
                Palette.FeltEmerald, Palette.TextCream, 22, () => OnPlayLocalClicked?.Invoke());

            CreateButton(card, "BtnPlayOnline", "ONLINE MULTIPLAYER", new Vector2(0f, -210f), new Vector2(520f, 62f),
                Palette.WalnutLight, Palette.TextCream, 22, () => OnOpenOnlineLobbyClicked?.Invoke());

            // Bottom utility row
            CreateButton(card, "BtnSettings", "Settings", new Vector2(-132f, -312f), new Vector2(246f, 52f),
                Palette.WalnutDark, Palette.TextCream, 20, () => OnOpenSettingsClicked?.Invoke());

            CreateButton(card, "BtnSupport", "Support / Donate", new Vector2(132f, -312f), new Vector2(246f, 52f),
                Palette.WalnutDark, Palette.BrassBright, 20, () => OnOpenSupportClicked?.Invoke());
        }

        private void BuildOnlineLobbyPanel()
        {
            _onlinePanel = CreateFullscreenDimmer("OnlineLobbyPanel", Palette.Hex("#0F1915", 0.78f));
            RectTransform card = CreateCard(_onlinePanel.transform, "OnlineCard", new Vector2(760f, 760f), Palette.PanelCard, true);

            CreateText(card, "OnlineHeading", "ONLINE MULTIPLAYER", 40, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 308f), new Vector2(680f, 56f), TextAnchor.MiddleCenter);

            CreateText(card, "LblName", "Player Name", 18, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-210f, 232f), new Vector2(240f, 28f), TextAnchor.MiddleLeft);
            _onlineNameInput = CreateInputField(card, "InputPlayerName", PlayerPrefs.GetString("obg_player_name", "Player"),
                "Enter display name...", new Vector2(0f, 190f), new Vector2(660f, 48f));

            CreateText(card, "LblServer", "Server WebSocket URL", 18, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-210f, 132f), new Vector2(260f, 28f), TextAnchor.MiddleLeft);
            _onlineServerInput = CreateInputField(card, "InputServerUrl", "ws://localhost:8080/ws",
                "ws://localhost:8080/ws", new Vector2(0f, 90f), new Vector2(660f, 48f));

            CreateButton(card, "BtnQuickMatch", "QUICK MATCH", new Vector2(-168f, 6f), new Vector2(320f, 62f),
                Palette.BrassAccent, Palette.PanelCard, 22, () =>
                {
                    SavePlayerName();
                    OnQuickMatchClicked?.Invoke(_onlineNameInput.text, _onlineServerInput.text);
                });

            CreateButton(card, "BtnCreateRoom", "CREATE PRIVATE ROOM", new Vector2(168f, 6f), new Vector2(320f, 62f),
                Palette.FeltEmerald, Palette.TextCream, 21, () =>
                {
                    SavePlayerName();
                    OnCreateRoomClicked?.Invoke(_onlineNameInput.text, _onlineServerInput.text);
                });

            CreateText(card, "LblRoomCode", "Join by Room Code", 18, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-210f, -66f), new Vector2(260f, 28f), TextAnchor.MiddleLeft);
            _onlineRoomCodeInput = CreateInputField(card, "InputRoomCode", "",
                "6-character room code (e.g. ABC123)", new Vector2(-115f, -110f), new Vector2(430f, 50f));

            CreateButton(card, "BtnJoinRoom", "JOIN ROOM", new Vector2(220f, -110f), new Vector2(220f, 50f),
                Palette.WalnutLight, Palette.TextCream, 20, () =>
                {
                    SavePlayerName();
                    OnJoinRoomClicked?.Invoke(_onlineRoomCodeInput.text, _onlineNameInput.text, _onlineServerInput.text);
                });

            // Status readout box
            var statusBox = CreatePanelBox(card, "StatusBox", new Vector2(0f, -206f), new Vector2(660f, 84f), Palette.PanelBg);
            _onlineStatusText = CreateText(statusBox, "StatusText", "Ready to connect.", 20, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, new Vector2(620f, 70f), TextAnchor.MiddleCenter);

            CreateButton(card, "BtnOnlineBack", "BACK TO MENU", new Vector2(0f, -310f), new Vector2(280f, 54f),
                Palette.WalnutDark, Palette.TextCream, 20, () => OnOnlineBackClicked?.Invoke());
        }

        private void BuildMatchHUD()
        {
            _matchHudRoot = new GameObject("MatchHUD");
            _matchHudRoot.transform.SetParent(_canvas.transform, false);
            var rootRt = _matchHudRoot.AddComponent<RectTransform>();
            StretchFull(rootRt);

            // Compact Top Bar (68px tall)
            var topBar = CreateAnchoredBar(_matchHudRoot.transform, "TopBar", true, 68f, Palette.PanelBg);
            _whiteStatsText = CreateText(topBar, "WhiteStats", "WHITE  Pips: 167  Off: 0/15", 20, FontStyle.Bold, Palette.CheckerIvory,
                new Vector2(-620f, 0f), new Vector2(560f, 44f), TextAnchor.MiddleLeft);

            _turnBannerText = CreateText(topBar, "TurnBanner", "WHITE'S TURN   •   CUBE 1x", 22, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 0f), new Vector2(640f, 44f), TextAnchor.MiddleCenter);

            _blackStatsText = CreateText(topBar, "BlackStats", "BLACK  Pips: 167  Off: 0/15", 20, FontStyle.Bold, Palette.TextMuted,
                new Vector2(465f, 0f), new Vector2(460f, 44f), TextAnchor.MiddleRight);

            CreateButton(topBar, "BtnHudSettings", "Settings", new Vector2(765f, 0f), new Vector2(115f, 42f),
                Palette.WalnutDark, Palette.TextCream, 17, () => OnOpenSettingsClicked?.Invoke());
            CreateButton(topBar, "BtnHudMenu", "Menu", new Vector2(888f, 0f), new Vector2(96f, 42f),
                Palette.WalnutDark, Palette.TextCream, 17, () => OnMenuClicked?.Invoke());

            // Toast notification pill right above bottom bar
            var toastPanel = CreatePanelBox(_matchHudRoot.transform, "ToastBanner", new Vector2(0f, -432f), new Vector2(680f, 44f), Palette.PanelCard);
            _toastText = CreateText(toastPanel, "ToastText", "", 20, FontStyle.Bold, Palette.HighlightSelect,
                Vector2.zero, new Vector2(650f, 38f), TextAnchor.MiddleCenter);
            _toastContainer = toastPanel.gameObject;
            _toastContainer.SetActive(false);

            // Compact Bottom Action Bar (74px tall)
            var bottomBar = CreateAnchoredBar(_matchHudRoot.transform, "BottomBar", false, 74f, Palette.PanelBg);

            var dicePill = CreatePanelBox(bottomBar, "DicePill", new Vector2(-590f, 0f), new Vector2(420f, 48f), Palette.PanelCard);
            _diceReadoutText = CreateText(dicePill, "DiceReadout", "Dice: Ready to Roll", 20, FontStyle.Bold, Palette.TextCream,
                Vector2.zero, new Vector2(396f, 40f), TextAnchor.MiddleCenter);

            _rollButton = CreateButton(bottomBar, "BtnRoll", "ROLL DICE", new Vector2(-150f, 0f), new Vector2(210f, 52f),
                Palette.BrassAccent, Palette.PanelCard, 21, () => OnRollClicked?.Invoke());

            _undoButton = CreateButton(bottomBar, "BtnUndo", "UNDO", new Vector2(75f, 0f), new Vector2(165f, 52f),
                Palette.WalnutMid, Palette.TextCream, 20, () => OnUndoClicked?.Invoke());

            _endTurnButton = CreateButton(bottomBar, "BtnEndTurn", "END TURN", new Vector2(275f, 0f), new Vector2(195f, 52f),
                Palette.FeltEmerald, Palette.TextCream, 20, () => OnEndTurnClicked?.Invoke());

            _doubleButton = CreateButton(bottomBar, "BtnDouble", "DOUBLE", new Vector2(485f, 0f), new Vector2(175f, 52f),
                Palette.WalnutLight, Palette.BrassBright, 20, () => OnDoubleClicked?.Invoke());
        }

        private void BuildDoubleOfferModal()
        {
            _doubleModal = CreateFullscreenDimmer("DoubleOfferModal", Palette.Hex("#0B1210", 0.78f));
            RectTransform card = CreateCard(_doubleModal.transform, "DoubleCard", new Vector2(600f, 340f), Palette.PanelCard, false);

            CreateText(card, "DoubleTitle", "DOUBLING CUBE OFFERED", 32, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 102f), new Vector2(540f, 46f), TextAnchor.MiddleCenter);

            _doubleOfferBody = CreateText(card, "DoubleBody", "Opponent offers to double to 2x.", 22, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 16f), new Vector2(520f, 92f), TextAnchor.MiddleCenter);

            CreateButton(card, "BtnAcceptDouble", "ACCEPT", new Vector2(-130f, -96f), new Vector2(220f, 58f),
                Palette.FeltEmerald, Palette.TextCream, 22, () => OnDoubleResponseClicked?.Invoke(true));

            CreateButton(card, "BtnDropDouble", "DROP", new Vector2(130f, -96f), new Vector2(220f, 58f),
                Palette.PointDark, Palette.TextCream, 22, () => OnDoubleResponseClicked?.Invoke(false));

            _doubleModal.SetActive(false);
        }

        private void BuildSettingsModal()
        {
            _settingsModal = CreateFullscreenDimmer("SettingsModal", Palette.Hex("#0B1210", 0.80f));
            RectTransform card = CreateCard(_settingsModal.transform, "SettingsCard", new Vector2(680f, 560f), Palette.PanelCard, false);

            CreateText(card, "SettingsTitle", "SETTINGS", 36, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 215f), new Vector2(600f, 50f), TextAnchor.MiddleCenter);

            // SFX Volume Slider
            CreateText(card, "SfxLabel", "Sound Effects Volume", 20, FontStyle.Bold, Palette.TextCream,
                new Vector2(-130f, 130f), new Vector2(340f, 34f), TextAnchor.MiddleLeft);
            _sfxValueText = CreateText(card, "SfxValue", "85%", 20, FontStyle.Bold, Palette.BrassBright,
                new Vector2(245f, 130f), new Vector2(100f, 34f), TextAnchor.MiddleRight);
            _sfxSlider = CreateSlider(card, "SfxSlider", new Vector2(0f, 82f), new Vector2(580f, 32f), v =>
            {
                if (_sfxValueText != null) _sfxValueText.text = $"{Mathf.RoundToInt(v * 100f)}%";
                if (!_suppressCallbacks) OnSfxVolumeChanged?.Invoke(v);
            });

            // Analytics opt-in Toggle
            _analyticsToggle = CreateToggle(card, "AnalyticsToggle", "Analytics & Crash Reporting (Privacy-Friendly Opt-In)",
                new Vector2(0f, 6f), new Vector2(580f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnAnalyticsConsentChanged?.Invoke(on);
                });

            // Online Server URL
            CreateText(card, "SettingsServerLabel", "Online Multiplayer Server URL", 19, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-130f, -68f), new Vector2(360f, 30f), TextAnchor.MiddleLeft);
            _settingsServerInput = CreateInputField(card, "SettingsServerInput", "ws://localhost:8080/ws",
                "ws://localhost:8080/ws", new Vector2(0f, -112f), new Vector2(580f, 48f));
            _settingsServerInput.onEndEdit.AddListener(val =>
            {
                if (!_suppressCallbacks) OnServerUrlChanged?.Invoke(val);
            });

            CreateButton(card, "BtnCloseSettings", "CLOSE", new Vector2(0f, -214f), new Vector2(240f, 54f),
                Palette.BrassAccent, Palette.PanelCard, 22, () => OnCloseSettingsClicked?.Invoke());

            _settingsModal.SetActive(false);
        }

        private void BuildSupportModal()
        {
            _supportModal = CreateFullscreenDimmer("SupportModal", Palette.Hex("#0B1210", 0.80f));
            RectTransform card = CreateCard(_supportModal.transform, "SupportCard", new Vector2(700f, 660f), Palette.PanelCard, false);

            CreateText(card, "SupportTitle", "SUPPORT OPEN BACKGAMMON", 34, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 268f), new Vector2(640f, 48f), TextAnchor.MiddleCenter);

            CreateText(card, "SupportBody",
                "OpenBackgammon is 100% free, open-source (MIT), and built for classic parlor play.\n" +
                "Voluntary tips help fund community multiplayer servers and ongoing updates!",
                20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 192f), new Vector2(620f, 82f), TextAnchor.MiddleCenter);

            var listGo = new GameObject("DonationButtons");
            listGo.transform.SetParent(card, false);
            var listRt = listGo.AddComponent<RectTransform>();
            listRt.anchoredPosition = new Vector2(0f, 18f);
            listRt.sizeDelta = new Vector2(580f, 230f);
            _donationButtonsContainer = listRt;

            _supporterToggle = CreateToggle(card, "SupporterToggle", "Mark as Supporter (Disables Optional Ads)",
                new Vector2(0f, -158f), new Vector2(580f, 46f), on =>
                {
                    if (!_suppressCallbacks) OnSupporterToggleChanged?.Invoke(on);
                });

            CreateButton(card, "BtnCloseSupport", "CLOSE", new Vector2(0f, -256f), new Vector2(240f, 54f),
                Palette.BrassAccent, Palette.PanelCard, 22, () => OnCloseSupportClicked?.Invoke());

            _supportModal.SetActive(false);
        }

        private void RebuildDonationButtons(IReadOnlyList<DonationOption> options)
        {
            if (_donationButtonsContainer == null) return;
            for (int i = _donationButtonsContainer.childCount - 1; i >= 0; i--)
            {
                Destroy(_donationButtonsContainer.GetChild(i).gameObject);
            }

            if (options == null || options.Count == 0) return;

            float spacing = 74f;
            float startY = (options.Count - 1) * spacing * 0.5f;
            for (int i = 0; i < options.Count; i++)
            {
                DonationOption opt = options[i];
                string id = opt.Id;
                string caption = $"{opt.Label}  —  {opt.Subtitle}";
                CreateButton(_donationButtonsContainer, $"BtnDonate_{id}", caption,
                    new Vector2(0f, startY - i * spacing), new Vector2(580f, 60f),
                    Palette.FeltEmerald, Palette.TextCream, 19, () => OnDonationOptionClicked?.Invoke(id));
            }
        }

        private void BuildGameOverModal()
        {
            _gameOverModal = CreateFullscreenDimmer("GameOverModal", Palette.Hex("#0B1210", 0.80f));
            RectTransform card = CreateCard(_gameOverModal.transform, "GameOverCard", new Vector2(640f, 460f), Palette.PanelCard, false);

            _gameOverTitle = CreateText(card, "GameOverTitle", "WHITE WINS!", 42, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 140f), new Vector2(580f, 60f), TextAnchor.MiddleCenter);

            _gameOverSubtitle = CreateText(card, "GameOverSubtitle", "Standard Win • 1 Point", 24, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 72f), new Vector2(560f, 44f), TextAnchor.MiddleCenter);

            CreateButton(card, "BtnRematch", "REMATCH", new Vector2(0f, -14f), new Vector2(440f, 60f),
                Palette.BrassAccent, Palette.PanelCard, 23, () => OnRematchClicked?.Invoke());

            CreateButton(card, "BtnGameOverMenu", "MAIN MENU", new Vector2(0f, -92f), new Vector2(440f, 56f),
                Palette.WalnutMid, Palette.TextCream, 21, () => OnMainMenuFromGameOverClicked?.Invoke());

            CreateButton(card, "BtnGameOverSupport", "SUPPORT OPEN BACKGAMMON", new Vector2(0f, -166f), new Vector2(440f, 50f),
                Palette.WalnutDark, Palette.BrassBright, 19, () => OnOpenSupportClicked?.Invoke());

            _gameOverModal.SetActive(false);
        }

        private void RefreshDifficultyVisuals()
        {
            StyleDiffButton(_diffEasyBg, _selectedDifficulty == AIDifficulty.Easy);
            StyleDiffButton(_diffMediumBg, _selectedDifficulty == AIDifficulty.Medium);
            StyleDiffButton(_diffHardBg, _selectedDifficulty == AIDifficulty.Hard);
        }

        private static void StyleDiffButton(Image bg, bool active)
        {
            if (bg == null) return;
            bg.color = active ? Palette.BrassAccent : Palette.WalnutMid;
            var txt = bg.GetComponentInChildren<Text>();
            if (txt != null)
                txt.color = active ? Palette.PanelCard : Palette.TextCream;
        }

        private void SavePlayerName()
        {
            if (_onlineNameInput != null && !string.IsNullOrWhiteSpace(_onlineNameInput.text))
            {
                PlayerPrefs.SetString("obg_player_name", _onlineNameInput.text.Trim());
                PlayerPrefs.Save();
            }
        }

        // ------------------------------------------------------------------
        // uGUI Primitive Helpers
        // ------------------------------------------------------------------

        private Sprite LoadArtSprite(string resourcePath)
        {
            Sprite spr = Resources.Load<Sprite>(resourcePath);
            if (spr != null) return spr;

            Texture2D tex = Resources.Load<Texture2D>(resourcePath);
            if (tex == null) return null;

            spr = Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f);
            _runtimeSprites.Add(spr);
            return spr;
        }

        private GameObject CreateFullscreenDimmer(string name, Color color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_canvas.transform, false);
            var rt = go.AddComponent<RectTransform>();
            StretchFull(rt);
            var img = go.AddComponent<Image>();
            img.color = color;
            return go;
        }

        private RectTransform CreateCard(Transform parent, string name, Vector2 size, Color bgColor, bool usePanelArt)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = size;
            rt.anchoredPosition = Vector2.zero;

            var img = go.AddComponent<Image>();
            img.color = bgColor;
            if (usePanelArt && _panelBgSprite != null)
            {
                img.sprite = _panelBgSprite;
                img.type = Image.Type.Simple;
                img.color = new Color(bgColor.r * 1.45f, bgColor.g * 1.45f, bgColor.b * 1.45f, 0.96f);
            }

            var outline = go.AddComponent<Outline>();
            outline.effectColor = Palette.BrassAccent;
            outline.effectDistance = new Vector2(3f, -3f);

            return rt;
        }

        private RectTransform CreatePanelBox(Transform parent, string name, Vector2 pos, Vector2 size, Color color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var img = go.AddComponent<Image>();
            img.color = color;

            var outline = go.AddComponent<Outline>();
            outline.effectColor = Palette.WalnutLight;
            outline.effectDistance = new Vector2(1.5f, -1.5f);
            return rt;
        }

        private RectTransform CreateAnchoredBar(Transform parent, string name, bool isTop, float height, Color color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            if (isTop)
            {
                rt.anchorMin = new Vector2(0f, 1f);
                rt.anchorMax = new Vector2(1f, 1f);
                rt.pivot = new Vector2(0.5f, 1f);
            }
            else
            {
                rt.anchorMin = new Vector2(0f, 0f);
                rt.anchorMax = new Vector2(1f, 0f);
                rt.pivot = new Vector2(0.5f, 0f);
            }
            rt.anchoredPosition = Vector2.zero;
            rt.sizeDelta = new Vector2(0f, height);

            var img = go.AddComponent<Image>();
            img.color = color;

            var border = new GameObject("BrassBorder");
            border.transform.SetParent(rt, false);
            var brt = border.AddComponent<RectTransform>();
            brt.anchorMin = isTop ? new Vector2(0f, 0f) : new Vector2(0f, 1f);
            brt.anchorMax = isTop ? new Vector2(1f, 0f) : new Vector2(1f, 1f);
            brt.anchoredPosition = Vector2.zero;
            brt.sizeDelta = new Vector2(0f, 2f);
            border.AddComponent<Image>().color = Palette.BrassAccent;

            return rt;
        }

        private Text CreateText(
            Transform parent,
            string name,
            string content,
            int fontSize,
            FontStyle style,
            Color color,
            Vector2 pos,
            Vector2 size,
            TextAnchor align)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var txt = go.AddComponent<Text>();
            txt.font = _font;
            txt.text = content;
            txt.fontSize = fontSize;
            txt.fontStyle = style;
            txt.color = color;
            txt.alignment = align;
            txt.horizontalOverflow = HorizontalWrapMode.Wrap;
            txt.verticalOverflow = VerticalWrapMode.Overflow;
            txt.raycastTarget = false;
            return txt;
        }

        private Button CreateButton(
            Transform parent,
            string name,
            string label,
            Vector2 pos,
            Vector2 size,
            Color bgColor,
            Color textColor,
            int fontSize,
            Action onClick)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var img = go.AddComponent<Image>();
            img.color = bgColor;

            var outline = go.AddComponent<Outline>();
            outline.effectColor = Palette.BrassAccent;
            outline.effectDistance = new Vector2(1.5f, -1.5f);

            var btn = go.AddComponent<Button>();
            var colors = btn.colors;
            colors.normalColor = Palette.TextCream;
            colors.highlightedColor = Palette.BrassBright;
            colors.pressedColor = Palette.TextMuted;
            colors.disabledColor = Palette.Hex("#666666", 0.55f);
            btn.colors = colors;
            btn.targetGraphic = img;

            if (onClick != null)
            {
                btn.onClick.AddListener(() => onClick());
            }

            CreateText(rt, "Label", label, fontSize, FontStyle.Bold, textColor, Vector2.zero, size - new Vector2(16f, 8f), TextAnchor.MiddleCenter);
            return btn;
        }

        private InputField CreateInputField(
            Transform parent,
            string name,
            string initialValue,
            string placeholder,
            Vector2 pos,
            Vector2 size)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var bg = go.AddComponent<Image>();
            bg.color = Palette.PanelBg;
            var outline = go.AddComponent<Outline>();
            outline.effectColor = Palette.WalnutLight;
            outline.effectDistance = new Vector2(1.5f, -1.5f);

            var input = go.AddComponent<InputField>();
            input.targetGraphic = bg;

            var ph = CreateText(rt, "Placeholder", placeholder, 19, FontStyle.Italic, Palette.TextMuted,
                Vector2.zero, size - new Vector2(24f, 8f), TextAnchor.MiddleLeft);
            var txt = CreateText(rt, "Text", initialValue ?? "", 20, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, size - new Vector2(24f, 8f), TextAnchor.MiddleLeft);
            txt.supportRichText = false;

            input.placeholder = ph;
            input.textComponent = txt;
            input.text = initialValue ?? "";
            return input;
        }

        private Slider CreateSlider(Transform parent, string name, Vector2 pos, Vector2 size, Action<float> onChanged)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var slider = go.AddComponent<Slider>();
            slider.minValue = 0f;
            slider.maxValue = 1f;

            var bgGo = new GameObject("Background");
            bgGo.transform.SetParent(rt, false);
            var bgRt = bgGo.AddComponent<RectTransform>();
            bgRt.anchorMin = new Vector2(0f, 0.35f);
            bgRt.anchorMax = new Vector2(1f, 0.65f);
            bgRt.offsetMin = bgRt.offsetMax = Vector2.zero;
            bgGo.AddComponent<Image>().color = Palette.WalnutDark;

            var fillArea = new GameObject("FillArea");
            fillArea.transform.SetParent(rt, false);
            var faRt = fillArea.AddComponent<RectTransform>();
            faRt.anchorMin = new Vector2(0f, 0.35f);
            faRt.anchorMax = new Vector2(1f, 0.65f);
            faRt.offsetMin = faRt.offsetMax = Vector2.zero;

            var fillGo = new GameObject("Fill");
            fillGo.transform.SetParent(faRt, false);
            var fillRt = fillGo.AddComponent<RectTransform>();
            fillRt.anchorMin = Vector2.zero;
            fillRt.anchorMax = Vector2.one;
            fillRt.offsetMin = fillRt.offsetMax = Vector2.zero;
            fillGo.AddComponent<Image>().color = Palette.BrassAccent;

            var handleArea = new GameObject("HandleArea");
            handleArea.transform.SetParent(rt, false);
            var haRt = handleArea.AddComponent<RectTransform>();
            StretchFull(haRt);

            var handleGo = new GameObject("Handle");
            handleGo.transform.SetParent(haRt, false);
            var handleRt = handleGo.AddComponent<RectTransform>();
            handleRt.sizeDelta = new Vector2(26f, 26f);
            var handleImg = handleGo.AddComponent<Image>();
            handleImg.color = Palette.BrassBright;

            slider.fillRect = fillRt;
            slider.handleRect = handleRt;
            slider.targetGraphic = handleImg;
            if (onChanged != null)
            {
                slider.onValueChanged.AddListener(v => onChanged(v));
            }
            return slider;
        }

        private Toggle CreateToggle(Transform parent, string name, string label, Vector2 pos, Vector2 size, Action<bool> onChanged)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var toggle = go.AddComponent<Toggle>();

            var boxGo = new GameObject("Box");
            boxGo.transform.SetParent(rt, false);
            var boxRt = boxGo.AddComponent<RectTransform>();
            boxRt.anchorMin = boxRt.anchorMax = new Vector2(0f, 0.5f);
            boxRt.anchoredPosition = new Vector2(18f, 0f);
            boxRt.sizeDelta = new Vector2(30f, 30f);
            var boxImg = boxGo.AddComponent<Image>();
            boxImg.color = Palette.PanelBg;
            var outline = boxGo.AddComponent<Outline>();
            outline.effectColor = Palette.BrassAccent;
            outline.effectDistance = new Vector2(1.5f, -1.5f);

            var checkGo = new GameObject("Checkmark");
            checkGo.transform.SetParent(boxRt, false);
            var checkRt = checkGo.AddComponent<RectTransform>();
            checkRt.anchorMin = new Vector2(0.18f, 0.18f);
            checkRt.anchorMax = new Vector2(0.82f, 0.82f);
            checkRt.offsetMin = checkRt.offsetMax = Vector2.zero;
            var checkImg = checkGo.AddComponent<Image>();
            checkImg.color = Palette.HighlightValid;

            CreateText(rt, "Label", label, 19, FontStyle.Normal, Palette.TextCream,
                new Vector2(22f, 0f), new Vector2(size.x - 56f, size.y), TextAnchor.MiddleLeft);

            toggle.targetGraphic = boxImg;
            toggle.graphic = checkImg;
            if (onChanged != null)
            {
                toggle.onValueChanged.AddListener(v => onChanged(v));
            }
            return toggle;
        }

        private static void SetButtonInteractable(Button btn, bool interactable)
        {
            if (btn != null) btn.interactable = interactable;
        }

        private static void StretchFull(RectTransform rt)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
        }
    }
}
