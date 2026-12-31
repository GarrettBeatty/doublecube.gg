using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.AI;
using DoubleCube.Core;
using DoubleCube.Presentation;
using DoubleCube.Services;

namespace DoubleCube.UI
{
    /// <summary>
    /// Modern rounded uGUI Canvas (ScreenSpaceCamera) styled strictly with DoubleCube.Core.Palette,
    /// SpriteFactory2D rounded-rect & circle sprites, and LegacyRuntime.ttf so text renders crisply
    /// without overlapping the 2D tabletop board.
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
        private Sprite _roundedSprite;
        private Sprite _circleSprite;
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
        private Outline _whiteCardOutline;
        private Outline _blackCardOutline;
        private Text _whiteStatsText;
        private Text _blackStatsText;
        private Text _turnBannerText;
        private Text _diceReadoutText;
        private Button _rollButton;
        private Text _rollButtonLabel;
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

            _roundedSprite = SpriteFactory2D.GetRoundedRectSprite();
            _circleSprite = SpriteFactory2D.GetCircleSprite();
            _emblemSprite = LoadArtSprite("Art/title_emblem");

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

            _whiteStatsText.text = $"Pips: {wPips}  ·  Off: {state.WhiteOff}/15" +
                                   (state.WhiteBar > 0 ? $"  ·  Bar: {state.WhiteBar}" : "");
            _blackStatsText.text = $"Pips: {bPips}  ·  Off: {state.BlackOff}/15" +
                                   (state.BlackBar > 0 ? $"  ·  Bar: {state.BlackBar}" : "");

            // Active turn glowing gold border on player cards
            bool whiteTurn = state.CurrentTurn == PlayerColor.White;
            if (_whiteCardOutline != null)
            {
                _whiteCardOutline.effectColor = whiteTurn ? Palette.HighlightSelect : Palette.Hex("#5D3820", 0.65f);
                _whiteCardOutline.effectDistance = whiteTurn ? new Vector2(2.5f, -2.5f) : new Vector2(1.2f, -1.2f);
            }
            if (_blackCardOutline != null)
            {
                _blackCardOutline.effectColor = !whiteTurn ? Palette.HighlightSelect : Palette.Hex("#5D3820", 0.65f);
                _blackCardOutline.effectDistance = !whiteTurn ? new Vector2(2.5f, -2.5f) : new Vector2(1.2f, -1.2f);
            }

            string turnWho = whiteTurn ? "WHITE'S TURN" : "BLACK'S TURN";
            string cubeStr = $"CUBE {state.DoublingCube}×";
            if (state.CubeOwner.HasValue)
                cubeStr += state.CubeOwner.Value == PlayerColor.White ? " (W)" : " (B)";
            _turnBannerText.text = $"{turnWho}  ·  {cubeStr}  ·  {modeLabel}";

            if (state.Dice[0] > 0 && state.Dice[1] > 0)
            {
                string rem = state.RemainingDice.Count > 0
                    ? $"  ·  Left: {string.Join(", ", state.RemainingDice)}"
                    : "  ·  Done";
                _diceReadoutText.text = $"Dice: {state.Dice[0]} - {state.Dice[1]}{rem}";
            }
            else
            {
                _diceReadoutText.text = state.Phase == TurnPhase.WaitingForRoll ? "Ready to Roll" : "Dice: —";
            }

            bool canRoll = isLocalTurn && state.Phase == TurnPhase.WaitingForRoll;
            SetButtonInteractable(_rollButton, canRoll);
            if (_rollButtonLabel != null)
                _rollButtonLabel.text = canRoll ? "ROLL DICE (Space)" : "ROLL DICE";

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
            _doubleOfferBody.text = $"{who} offers to double the stakes to {newCubeValue}×.\nDo you accept the cube or drop the game?";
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
            string typeLabel = win.Type == WinType.Backgammon ? "Backgammon (3×)"
                             : win.Type == WinType.Gammon ? "Gammon (2×)"
                             : "Standard Win (1×)";
            _gameOverSubtitle.text = $"{typeLabel}  ·  {win.Points} Point{(win.Points == 1 ? "" : "s")} Awarded";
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
            var canvasGo = new GameObject("DoubleCubeCanvas");
            canvasGo.transform.SetParent(transform, false);

            _canvas = canvasGo.AddComponent<Canvas>();
            _canvas.renderMode = RenderMode.ScreenSpaceCamera;
            _canvas.worldCamera = Camera.main;
            _canvas.planeDistance = 5f;
            _canvas.sortingOrder = 100;

            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920f, 1080f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 0.5f;

            canvasGo.AddComponent<GraphicRaycaster>();
        }

        private void BuildTitlePanel()
        {
            _titlePanel = CreateFullscreenDimmer("TitlePanel", Palette.ScrimDark);

            RectTransform card = CreateRoundedCard(_titlePanel.transform, "TitleCard", new Vector2(560f, 660f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            // Emblem medallion at top
            var badgeGo = new GameObject("EmblemBadge");
            badgeGo.transform.SetParent(card, false);
            var badgeRt = badgeGo.AddComponent<RectTransform>();
            badgeRt.anchorMin = badgeRt.anchorMax = new Vector2(0.5f, 0.5f);
            badgeRt.anchoredPosition = new Vector2(0f, 236f);
            badgeRt.sizeDelta = new Vector2(118f, 118f);
            var badgeImg = badgeGo.AddComponent<Image>();
            ApplyCircleSprite(badgeImg, Palette.WalnutDark);
            AddOutline(badgeGo, Palette.BrassAccent, 2f);
            AddShadow(badgeGo, new Vector2(0f, -4f));

            if (_emblemSprite != null)
            {
                var emblemGo = new GameObject("TitleEmblem");
                emblemGo.transform.SetParent(badgeRt, false);
                var rt = emblemGo.AddComponent<RectTransform>();
                rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
                rt.anchoredPosition = Vector2.zero;
                rt.sizeDelta = new Vector2(96f, 96f);
                var img = emblemGo.AddComponent<Image>();
                img.sprite = _emblemSprite;
                img.preserveAspect = true;
                img.raycastTarget = false;
            }

            CreateText(card, "TitleHeading", "DOUBLECUBE", 42, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 146f), new Vector2(490f, 54f), TextAnchor.MiddleCenter);

            CreateText(card, "TitleSubtitle", "Open-Source 2D Parlor Backgammon  ·  doublecube.beatty.codes", 15, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, 106f), new Vector2(500f, 28f), TextAnchor.MiddleCenter);

            CreateDivider(card, "TitleDividerTop", new Vector2(0f, 78f), 440f);

            // Segmented difficulty selector inside a recessed rounded pill track
            CreateText(card, "DiffLabel", "COMPUTER DIFFICULTY", 13, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 52f), new Vector2(440f, 22f), TextAnchor.MiddleCenter);

            RectTransform diffTrack = CreateRoundedBox(card, "DiffTrack", new Vector2(0f, 14f), new Vector2(446f, 44f), Palette.PanelBg, Palette.WalnutMid, 1.2f, false);

            _diffEasyBg = CreateButton(diffTrack, "BtnDiffEasy", "Easy", new Vector2(-144f, 0f), new Vector2(142f, 36f),
                Palette.WalnutMid, Palette.TextCream, 17, () => { _selectedDifficulty = AIDifficulty.Easy; RefreshDifficultyVisuals(); },
                outlineColor: Color.clear, addShadow: false).GetComponent<Image>();
            _diffMediumBg = CreateButton(diffTrack, "BtnDiffMed", "Medium", new Vector2(0f, 0f), new Vector2(142f, 36f),
                Palette.BrassAccent, Palette.PanelCard, 17, () => { _selectedDifficulty = AIDifficulty.Medium; RefreshDifficultyVisuals(); },
                outlineColor: Color.clear, addShadow: false).GetComponent<Image>();
            _diffHardBg = CreateButton(diffTrack, "BtnDiffHard", "Hard", new Vector2(144f, 0f), new Vector2(142f, 36f),
                Palette.WalnutMid, Palette.TextCream, 17, () => { _selectedDifficulty = AIDifficulty.Hard; RefreshDifficultyVisuals(); },
                outlineColor: Color.clear, addShadow: false).GetComponent<Image>();

            // Primary / Secondary / Tertiary CTAs
            CreateButton(card, "BtnPlayAI", "PLAY VS COMPUTER", new Vector2(0f, -56f), new Vector2(446f, 56f),
                Palette.BrassAccent, Palette.PanelCard, 21, () => OnPlayVsAIClicked?.Invoke(_selectedDifficulty),
                outlineColor: Palette.BrassBright);

            CreateButton(card, "BtnPlayLocal", "LOCAL PASS & PLAY", new Vector2(0f, -124f), new Vector2(446f, 52f),
                Palette.FeltEmerald, Palette.TextCream, 19, () => OnPlayLocalClicked?.Invoke(),
                outlineColor: Palette.HighlightValid);

            CreateButton(card, "BtnPlayOnline", "ONLINE MULTIPLAYER", new Vector2(0f, -188f), new Vector2(446f, 52f),
                Palette.WalnutLight, Palette.TextCream, 19, () => OnOpenOnlineLobbyClicked?.Invoke(),
                outlineColor: Palette.BrassAccent);

            CreateDivider(card, "TitleDividerBottom", new Vector2(0f, -234f), 440f);

            // Compact bottom utility pills
            CreateButton(card, "BtnSettings", "Settings", new Vector2(-115f, -276f), new Vector2(216f, 44f),
                Palette.WalnutDark, Palette.TextCream, 17, () => OnOpenSettingsClicked?.Invoke(),
                outlineColor: Palette.WalnutLight);

            CreateButton(card, "BtnSupport", "Support / Donate", new Vector2(115f, -276f), new Vector2(216f, 44f),
                Palette.WalnutDark, Palette.BrassBright, 17, () => OnOpenSupportClicked?.Invoke(),
                outlineColor: Palette.BrassAccent);
        }

        private void BuildOnlineLobbyPanel()
        {
            _onlinePanel = CreateFullscreenDimmer("OnlineLobbyPanel", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_onlinePanel.transform, "OnlineCard", new Vector2(700f, 700f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "OnlineHeading", "ONLINE MULTIPLAYER", 34, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 294f), new Vector2(620f, 48f), TextAnchor.MiddleCenter);

            CreateDivider(card, "OnlineDividerTop", new Vector2(0f, 258f), 600f);

            CreateText(card, "LblName", "PLAYER NAME", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, 224f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            _onlineNameInput = CreateInputField(card, "InputPlayerName", PlayerPrefs.GetString("obg_player_name", "Player"),
                "Enter display name...", new Vector2(0f, 184f), new Vector2(600f, 46f));

            CreateText(card, "LblServer", "SERVER WEBSOCKET URL", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, 132f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            _onlineServerInput = CreateInputField(card, "InputServerUrl", "ws://localhost:8080/ws",
                "ws://localhost:8080/ws", new Vector2(0f, 92f), new Vector2(600f, 46f));

            CreateButton(card, "BtnQuickMatch", "QUICK MATCH", new Vector2(-154f, 14f), new Vector2(292f, 56f),
                Palette.BrassAccent, Palette.PanelCard, 20, () =>
                {
                    SavePlayerName();
                    OnQuickMatchClicked?.Invoke(_onlineNameInput.text, _onlineServerInput.text);
                }, outlineColor: Palette.BrassBright);

            CreateButton(card, "BtnCreateRoom", "CREATE PRIVATE ROOM", new Vector2(154f, 14f), new Vector2(292f, 56f),
                Palette.FeltEmerald, Palette.TextCream, 19, () =>
                {
                    SavePlayerName();
                    OnCreateRoomClicked?.Invoke(_onlineNameInput.text, _onlineServerInput.text);
                }, outlineColor: Palette.HighlightValid);

            CreateText(card, "LblRoomCode", "JOIN BY ROOM CODE", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, -52f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            _onlineRoomCodeInput = CreateInputField(card, "InputRoomCode", "",
                "6-character code (e.g. ABC123)", new Vector2(-104f, -92f), new Vector2(392f, 48f));

            CreateButton(card, "BtnJoinRoom", "JOIN ROOM", new Vector2(200f, -92f), new Vector2(200f, 48f),
                Palette.WalnutLight, Palette.TextCream, 19, () =>
                {
                    SavePlayerName();
                    OnJoinRoomClicked?.Invoke(_onlineRoomCodeInput.text, _onlineNameInput.text, _onlineServerInput.text);
                }, outlineColor: Palette.BrassAccent);

            // Status readout pill
            RectTransform statusBox = CreateRoundedBox(card, "StatusBox", new Vector2(0f, -184f), new Vector2(600f, 76f), Palette.PanelBg, Palette.WalnutLight, 1.2f, false);
            _onlineStatusText = CreateText(statusBox, "StatusText", "Ready to connect.", 18, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, new Vector2(560f, 64f), TextAnchor.MiddleCenter);

            CreateDivider(card, "OnlineDividerBottom", new Vector2(0f, -246f), 600f);

            CreateButton(card, "BtnOnlineBack", "BACK TO MENU", new Vector2(0f, -292f), new Vector2(260f, 48f),
                Palette.WalnutDark, Palette.TextCream, 18, () => OnOnlineBackClicked?.Invoke(),
                outlineColor: Palette.WalnutLight);
        }

        private void BuildMatchHUD()
        {
            _matchHudRoot = new GameObject("MatchHUD");
            _matchHudRoot.transform.SetParent(_canvas.transform, false);
            var rootRt = _matchHudRoot.AddComponent<RectTransform>();
            StretchFull(rootRt);

            // 1. Top-Left Rounded Player Card (WHITE)
            RectTransform whiteCard = CreateAnchoredRoundedCard(
                _matchHudRoot.transform, "WhitePlayerCard",
                new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(0f, 1f),
                new Vector2(22f, -12f), new Vector2(376f, 56f),
                Palette.PanelBg, Palette.HighlightSelect, 2.2f, out _whiteCardOutline);

            CreatePlayerBadgeCircle(whiteCard, "WhiteIcon", Palette.CheckerIvory, Palette.WalnutDark, new Vector2(28f, 0f));
            CreateTextAnchored(whiteCard, "WhiteLabel", "WHITE", 14, FontStyle.Bold, Palette.CheckerIvory,
                new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f),
                new Vector2(54f, 11f), new Vector2(300f, 22f), TextAnchor.MiddleLeft);
            _whiteStatsText = CreateTextAnchored(whiteCard, "WhiteStats", "Pips: 167  ·  Off: 0/15", 16, FontStyle.Bold, Palette.TextCream,
                new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f),
                new Vector2(54f, -10f), new Vector2(310f, 24f), TextAnchor.MiddleLeft);

            // 2. Top-Center Compact Turn & Cube Pill
            RectTransform centerPill = CreateAnchoredRoundedCard(
                _matchHudRoot.transform, "TurnCenterPill",
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -14f), new Vector2(510f, 50f),
                Palette.PanelCard, Palette.BrassAccent, 1.8f, out _);

            _turnBannerText = CreateText(centerPill, "TurnBanner", "WHITE'S TURN  ·  CUBE 1×  ·  vs AI (Medium)", 18, FontStyle.Bold, Palette.BrassBright,
                Vector2.zero, new Vector2(484f, 40f), TextAnchor.MiddleCenter);

            // 3. Top-Right Rounded Player Card (BLACK)
            RectTransform blackCard = CreateAnchoredRoundedCard(
                _matchHudRoot.transform, "BlackPlayerCard",
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(1f, 1f),
                new Vector2(-236f, -12f), new Vector2(376f, 56f),
                Palette.PanelBg, Palette.WalnutMid, 1.2f, out _blackCardOutline);

            CreatePlayerBadgeCircle(blackCard, "BlackIcon", Palette.CheckerEbony, Palette.TextMuted, new Vector2(28f, 0f));
            CreateTextAnchored(blackCard, "BlackLabel", "BLACK", 14, FontStyle.Bold, Palette.TextCream,
                new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f),
                new Vector2(54f, 11f), new Vector2(300f, 22f), TextAnchor.MiddleLeft);
            _blackStatsText = CreateTextAnchored(blackCard, "BlackStats", "Pips: 167  ·  Off: 0/15", 16, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 0.5f), new Vector2(0f, 0.5f), new Vector2(0f, 0.5f),
                new Vector2(54f, -10f), new Vector2(310f, 24f), TextAnchor.MiddleLeft);

            // 4. Top-Far-Right Compact Utility Pills
            CreateAnchoredButton(_matchHudRoot.transform, "BtnHudSettings", "Settings",
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(1f, 1f),
                new Vector2(-120f, -16f), new Vector2(104f, 46f),
                Palette.WalnutDark, Palette.TextCream, 16, () => OnOpenSettingsClicked?.Invoke(), Palette.WalnutLight);

            CreateAnchoredButton(_matchHudRoot.transform, "BtnHudMenu", "Menu",
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(1f, 1f),
                new Vector2(-22f, -16f), new Vector2(88f, 46f),
                Palette.WalnutDark, Palette.TextCream, 16, () => OnMenuClicked?.Invoke(), Palette.WalnutLight);

            // 5. Non-blocking Toast Pill cleanly below the top-center pill (zero overlap with board!)
            RectTransform toastPanel = CreateAnchoredRoundedCard(
                _matchHudRoot.transform, "ToastBanner",
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -82f), new Vector2(560f, 40f),
                Palette.PanelCard, Palette.BrassAccent, 1.5f, out _);

            _toastText = CreateText(toastPanel, "ToastText", "", 17, FontStyle.Bold, Palette.HighlightSelect,
                Vector2.zero, new Vector2(530f, 34f), TextAnchor.MiddleCenter);
            _toastContainer = toastPanel.gameObject;
            _toastContainer.SetActive(false);

            // 6. Floating Bottom Action Dock (compact 62px height, 14px from bottom)
            RectTransform bottomDock = CreateAnchoredRoundedCard(
                _matchHudRoot.transform, "BottomActionDock",
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0.5f, 0f),
                new Vector2(0f, 14f), new Vector2(1080f, 62f),
                Palette.PanelBg, Palette.BrassAccent, 1.6f, out _);

            RectTransform dicePill = CreateRoundedBox(bottomDock, "DicePill", new Vector2(-368f, 0f), new Vector2(316f, 44f), Palette.PanelCard, Palette.WalnutLight, 1.2f, false);
            _diceReadoutText = CreateText(dicePill, "DiceReadout", "Ready to Roll", 17, FontStyle.Bold, Palette.TextCream,
                Vector2.zero, new Vector2(296f, 36f), TextAnchor.MiddleCenter);

            _rollButton = CreateButton(bottomDock, "BtnRoll", "ROLL DICE (Space)", new Vector2(-78f, 0f), new Vector2(238f, 46f),
                Palette.BrassAccent, Palette.PanelCard, 18, () => OnRollClicked?.Invoke(), outlineColor: Palette.BrassBright);
            _rollButtonLabel = _rollButton.GetComponentInChildren<Text>();

            _undoButton = CreateButton(bottomDock, "BtnUndo", "UNDO", new Vector2(120f, 0f), new Vector2(136f, 46f),
                Palette.WalnutMid, Palette.TextCream, 18, () => OnUndoClicked?.Invoke(), outlineColor: Palette.WalnutLight);

            _endTurnButton = CreateButton(bottomDock, "BtnEndTurn", "END TURN", new Vector2(280f, 0f), new Vector2(162f, 46f),
                Palette.FeltEmerald, Palette.TextCream, 18, () => OnEndTurnClicked?.Invoke(), outlineColor: Palette.HighlightValid);

            _doubleButton = CreateButton(bottomDock, "BtnDouble", "DOUBLE", new Vector2(444f, 0f), new Vector2(144f, 46f),
                Palette.WalnutLight, Palette.BrassBright, 18, () => OnDoubleClicked?.Invoke(), outlineColor: Palette.BrassAccent);
        }

        private void BuildDoubleOfferModal()
        {
            _doubleModal = CreateFullscreenDimmer("DoubleOfferModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_doubleModal.transform, "DoubleCard", new Vector2(560f, 320f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "DoubleTitle", "DOUBLING CUBE OFFERED", 28, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 104f), new Vector2(500f, 42f), TextAnchor.MiddleCenter);

            CreateDivider(card, "DoubleDivider", new Vector2(0f, 70f), 460f);

            _doubleOfferBody = CreateText(card, "DoubleBody", "Opponent offers to double to 2×.", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 8f), new Vector2(480f, 84f), TextAnchor.MiddleCenter);

            CreateButton(card, "BtnAcceptDouble", "ACCEPT", new Vector2(-120f, -92f), new Vector2(210f, 52f),
                Palette.FeltEmerald, Palette.TextCream, 20, () => OnDoubleResponseClicked?.Invoke(true), outlineColor: Palette.HighlightValid);

            CreateButton(card, "BtnDropDouble", "DROP", new Vector2(120f, -92f), new Vector2(210f, 52f),
                Palette.PointDark, Palette.TextCream, 20, () => OnDoubleResponseClicked?.Invoke(false), outlineColor: Palette.HighlightDanger);

            _doubleModal.SetActive(false);
        }

        private void BuildSettingsModal()
        {
            _settingsModal = CreateFullscreenDimmer("SettingsModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_settingsModal.transform, "SettingsCard", new Vector2(640f, 540f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "SettingsTitle", "SETTINGS", 32, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 212f), new Vector2(560f, 46f), TextAnchor.MiddleCenter);

            CreateDivider(card, "SettingsDividerTop", new Vector2(0f, 176f), 540f);

            // SFX Volume Slider
            CreateText(card, "SfxLabel", "Sound Effects Volume", 18, FontStyle.Bold, Palette.TextCream,
                new Vector2(-115f, 130f), new Vector2(310f, 30f), TextAnchor.MiddleLeft);
            _sfxValueText = CreateText(card, "SfxValue", "85%", 18, FontStyle.Bold, Palette.BrassBright,
                new Vector2(220f, 130f), new Vector2(100f, 30f), TextAnchor.MiddleRight);
            _sfxSlider = CreateSlider(card, "SfxSlider", new Vector2(0f, 84f), new Vector2(540f, 32f), v =>
            {
                if (_sfxValueText != null) _sfxValueText.text = $"{Mathf.RoundToInt(v * 100f)}%";
                if (!_suppressCallbacks) OnSfxVolumeChanged?.Invoke(v);
            });

            // Analytics opt-in Toggle
            _analyticsToggle = CreateToggle(card, "AnalyticsToggle", "Analytics & Crash Reporting (Privacy-Friendly Opt-In)",
                new Vector2(0f, 12f), new Vector2(540f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnAnalyticsConsentChanged?.Invoke(on);
                });

            // Online Server URL
            CreateText(card, "SettingsServerLabel", "ONLINE MULTIPLAYER SERVER URL", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-115f, -56f), new Vector2(320f, 26f), TextAnchor.MiddleLeft);
            _settingsServerInput = CreateInputField(card, "SettingsServerInput", "ws://localhost:8080/ws",
                "ws://localhost:8080/ws", new Vector2(0f, -98f), new Vector2(540f, 48f));
            _settingsServerInput.onEndEdit.AddListener(val =>
            {
                if (!_suppressCallbacks) OnServerUrlChanged?.Invoke(val);
            });

            CreateDivider(card, "SettingsDividerBottom", new Vector2(0f, -156f), 540f);

            CreateButton(card, "BtnCloseSettings", "CLOSE", new Vector2(0f, -206f), new Vector2(220f, 50f),
                Palette.BrassAccent, Palette.PanelCard, 20, () => OnCloseSettingsClicked?.Invoke(), outlineColor: Palette.BrassBright);

            _settingsModal.SetActive(false);
        }

        private void BuildSupportModal()
        {
            _supportModal = CreateFullscreenDimmer("SupportModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_supportModal.transform, "SupportCard", new Vector2(660f, 620f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "SupportTitle", "SUPPORT DOUBLECUBE", 30, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 252f), new Vector2(600f, 44f), TextAnchor.MiddleCenter);

            CreateDivider(card, "SupportDividerTop", new Vector2(0f, 218f), 560f);

            CreateText(card, "SupportBody",
                "DoubleCube is 100% free, open-source (MIT), and built for classic parlor play.\n" +
                "Voluntary tips help fund community multiplayer servers and ongoing updates!",
                18, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 162f), new Vector2(580f, 76f), TextAnchor.MiddleCenter);

            var listGo = new GameObject("DonationButtons");
            listGo.transform.SetParent(card, false);
            var listRt = listGo.AddComponent<RectTransform>();
            listRt.anchoredPosition = new Vector2(0f, 8f);
            listRt.sizeDelta = new Vector2(560f, 216f);
            _donationButtonsContainer = listRt;

            _supporterToggle = CreateToggle(card, "SupporterToggle", "Mark as Supporter (Disables Optional Ads)",
                new Vector2(0f, -144f), new Vector2(560f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnSupporterToggleChanged?.Invoke(on);
                });

            CreateDivider(card, "SupportDividerBottom", new Vector2(0f, -190f), 560f);

            CreateButton(card, "BtnCloseSupport", "CLOSE", new Vector2(0f, -240f), new Vector2(220f, 50f),
                Palette.BrassAccent, Palette.PanelCard, 20, () => OnCloseSupportClicked?.Invoke(), outlineColor: Palette.BrassBright);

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

            float spacing = 68f;
            float startY = (options.Count - 1) * spacing * 0.5f;
            for (int i = 0; i < options.Count; i++)
            {
                DonationOption opt = options[i];
                string id = opt.Id;
                string caption = $"{opt.Label}  —  {opt.Subtitle}";
                CreateButton(_donationButtonsContainer, $"BtnDonate_{id}", caption,
                    new Vector2(0f, startY - i * spacing), new Vector2(560f, 54f),
                    Palette.FeltEmerald, Palette.TextCream, 18, () => OnDonationOptionClicked?.Invoke(id),
                    outlineColor: Palette.HighlightValid);
            }
        }

        private void BuildGameOverModal()
        {
            _gameOverModal = CreateFullscreenDimmer("GameOverModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_gameOverModal.transform, "GameOverCard", new Vector2(580f, 440f), Palette.PanelCard, Palette.BrassAccent, 2.5f);

            _gameOverTitle = CreateText(card, "GameOverTitle", "WHITE WINS!", 36, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 146f), new Vector2(520f, 52f), TextAnchor.MiddleCenter);

            _gameOverSubtitle = CreateText(card, "GameOverSubtitle", "Standard Win  ·  1 Point", 21, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 94f), new Vector2(500f, 38f), TextAnchor.MiddleCenter);

            CreateDivider(card, "GameOverDivider", new Vector2(0f, 56f), 460f);

            CreateButton(card, "BtnRematch", "REMATCH", new Vector2(0f, -6f), new Vector2(420f, 56f),
                Palette.BrassAccent, Palette.PanelCard, 21, () => OnRematchClicked?.Invoke(), outlineColor: Palette.BrassBright);

            CreateButton(card, "BtnGameOverMenu", "MAIN MENU", new Vector2(0f, -80f), new Vector2(420f, 52f),
                Palette.WalnutMid, Palette.TextCream, 19, () => OnMainMenuFromGameOverClicked?.Invoke(), outlineColor: Palette.WalnutLight);

            CreateButton(card, "BtnGameOverSupport", "SUPPORT DOUBLECUBE", new Vector2(0f, -150f), new Vector2(420f, 46f),
                Palette.WalnutDark, Palette.BrassBright, 17, () => OnOpenSupportClicked?.Invoke(), outlineColor: Palette.BrassAccent);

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
            bg.color = active ? Palette.BrassAccent : new Color(0f, 0f, 0f, 0f);
            var txt = bg.GetComponentInChildren<Text>();
            if (txt != null)
                txt.color = active ? Palette.PanelCard : Palette.TextMuted;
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
        // uGUI Rounded Primitive Helpers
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

        private void ApplyRoundedSprite(Image img, Color color)
        {
            img.sprite = _roundedSprite;
            img.type = Image.Type.Sliced;
            img.color = color;
        }

        private void ApplyCircleSprite(Image img, Color color)
        {
            img.sprite = _circleSprite;
            img.type = Image.Type.Simple;
            img.preserveAspect = true;
            img.color = color;
        }

        private static Outline AddOutline(GameObject go, Color color, float thickness)
        {
            var outline = go.AddComponent<Outline>();
            outline.effectColor = color;
            outline.effectDistance = new Vector2(thickness, -thickness);
            return outline;
        }

        private static Shadow AddShadow(GameObject go, Vector2 offset)
        {
            var shadow = go.AddComponent<Shadow>();
            shadow.effectColor = Palette.ShadowSoft;
            shadow.effectDistance = offset;
            return shadow;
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

        private RectTransform CreateRoundedCard(Transform parent, string name, Vector2 size, Color bgColor, Color borderColor, float borderThickness)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = size;
            rt.anchoredPosition = Vector2.zero;

            var img = go.AddComponent<Image>();
            ApplyRoundedSprite(img, bgColor);

            AddShadow(go, new Vector2(0f, -6f));
            if (borderColor.a > 0f)
                AddOutline(go, borderColor, borderThickness);

            return rt;
        }

        private RectTransform CreateAnchoredRoundedCard(
            Transform parent,
            string name,
            Vector2 anchorMin,
            Vector2 anchorMax,
            Vector2 pivot,
            Vector2 anchoredPos,
            Vector2 size,
            Color bgColor,
            Color borderColor,
            float borderThickness,
            out Outline outline)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = pivot;
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = size;

            var img = go.AddComponent<Image>();
            ApplyRoundedSprite(img, bgColor);

            AddShadow(go, new Vector2(0f, -4f));
            outline = borderColor.a > 0f ? AddOutline(go, borderColor, borderThickness) : null;
            return rt;
        }

        private RectTransform CreateRoundedBox(
            Transform parent,
            string name,
            Vector2 pos,
            Vector2 size,
            Color color,
            Color borderColor,
            float borderThickness,
            bool addShadow)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var img = go.AddComponent<Image>();
            ApplyRoundedSprite(img, color);

            if (addShadow)
                AddShadow(go, new Vector2(0f, -3f));
            if (borderColor.a > 0f)
                AddOutline(go, borderColor, borderThickness);

            return rt;
        }

        private void CreateDivider(Transform parent, string name, Vector2 pos, float width)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = new Vector2(width, 2f);

            var img = go.AddComponent<Image>();
            ApplyRoundedSprite(img, new Color(Palette.BrassAccent.r, Palette.BrassAccent.g, Palette.BrassAccent.b, 0.42f));
            img.raycastTarget = false;
        }

        private void CreatePlayerBadgeCircle(Transform parent, string name, Color fillColor, Color rimColor, Vector2 posFromLeft)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0f, 0.5f);
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = posFromLeft;
            rt.sizeDelta = new Vector2(28f, 28f);

            var img = go.AddComponent<Image>();
            ApplyCircleSprite(img, fillColor);
            img.raycastTarget = false;
            AddOutline(go, rimColor, 1.5f);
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
            return CreateTextAnchored(parent, name, content, fontSize, style, color,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                pos, size, align);
        }

        private Text CreateTextAnchored(
            Transform parent,
            string name,
            string content,
            int fontSize,
            FontStyle style,
            Color color,
            Vector2 anchorMin,
            Vector2 anchorMax,
            Vector2 pivot,
            Vector2 pos,
            Vector2 size,
            TextAnchor align)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = pivot;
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
            Action onClick,
            Color? outlineColor = null,
            bool addShadow = true)
        {
            return CreateAnchoredButton(
                parent, name, label,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                pos, size, bgColor, textColor, fontSize, onClick, outlineColor, addShadow);
        }

        private Button CreateAnchoredButton(
            Transform parent,
            string name,
            string label,
            Vector2 anchorMin,
            Vector2 anchorMax,
            Vector2 pivot,
            Vector2 pos,
            Vector2 size,
            Color bgColor,
            Color textColor,
            int fontSize,
            Action onClick,
            Color? outlineColor = null,
            bool addShadow = true)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = pivot;
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var img = go.AddComponent<Image>();
            ApplyRoundedSprite(img, bgColor);

            if (addShadow)
                AddShadow(go, new Vector2(0f, -3f));

            Color border = outlineColor ?? Palette.BrassAccent;
            if (border.a > 0f)
                AddOutline(go, border, 1.4f);

            var btn = go.AddComponent<Button>();
            var colors = btn.colors;
            colors.normalColor = Palette.WhiteTint;
            colors.highlightedColor = Palette.Hex("#FFF7E4");
            colors.pressedColor = Palette.Hex("#CFC4B2");
            colors.selectedColor = Palette.WhiteTint;
            colors.disabledColor = Palette.Hex("#7A756E", 0.42f);
            btn.colors = colors;
            btn.targetGraphic = img;

            if (onClick != null)
            {
                btn.onClick.AddListener(() => onClick());
            }

            CreateText(rt, "Label", label, fontSize, FontStyle.Bold, textColor, Vector2.zero, size - new Vector2(18f, 6f), TextAnchor.MiddleCenter);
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
            ApplyRoundedSprite(bg, Palette.PanelBg);
            AddOutline(go, Palette.WalnutLight, 1.4f);

            var input = go.AddComponent<InputField>();
            input.targetGraphic = bg;

            var ph = CreateText(rt, "Placeholder", placeholder, 17, FontStyle.Italic, Palette.TextMuted,
                Vector2.zero, size - new Vector2(28f, 8f), TextAnchor.MiddleLeft);
            var txt = CreateText(rt, "Text", initialValue ?? "", 18, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, size - new Vector2(28f, 8f), TextAnchor.MiddleLeft);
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
            bgRt.anchorMin = new Vector2(0f, 0.34f);
            bgRt.anchorMax = new Vector2(1f, 0.66f);
            bgRt.offsetMin = bgRt.offsetMax = Vector2.zero;
            ApplyRoundedSprite(bgGo.AddComponent<Image>(), Palette.WalnutDark);

            var fillArea = new GameObject("FillArea");
            fillArea.transform.SetParent(rt, false);
            var faRt = fillArea.AddComponent<RectTransform>();
            faRt.anchorMin = new Vector2(0f, 0.34f);
            faRt.anchorMax = new Vector2(1f, 0.66f);
            faRt.offsetMin = faRt.offsetMax = Vector2.zero;

            var fillGo = new GameObject("Fill");
            fillGo.transform.SetParent(faRt, false);
            var fillRt = fillGo.AddComponent<RectTransform>();
            fillRt.anchorMin = Vector2.zero;
            fillRt.anchorMax = Vector2.one;
            fillRt.offsetMin = fillRt.offsetMax = Vector2.zero;
            ApplyRoundedSprite(fillGo.AddComponent<Image>(), Palette.BrassAccent);

            var handleArea = new GameObject("HandleArea");
            handleArea.transform.SetParent(rt, false);
            var haRt = handleArea.AddComponent<RectTransform>();
            StretchFull(haRt);

            var handleGo = new GameObject("Handle");
            handleGo.transform.SetParent(haRt, false);
            var handleRt = handleGo.AddComponent<RectTransform>();
            handleRt.sizeDelta = new Vector2(26f, 26f);
            var handleImg = handleGo.AddComponent<Image>();
            ApplyCircleSprite(handleImg, Palette.BrassBright);
            AddShadow(handleGo, new Vector2(0f, -2f));
            AddOutline(handleGo, Palette.WalnutDark, 1.2f);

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
            boxRt.sizeDelta = new Vector2(28f, 28f);
            var boxImg = boxGo.AddComponent<Image>();
            ApplyRoundedSprite(boxImg, Palette.PanelBg);
            AddOutline(boxGo, Palette.BrassAccent, 1.4f);

            var checkGo = new GameObject("Checkmark");
            checkGo.transform.SetParent(boxRt, false);
            var checkRt = checkGo.AddComponent<RectTransform>();
            checkRt.anchorMin = new Vector2(0.2f, 0.2f);
            checkRt.anchorMax = new Vector2(0.8f, 0.8f);
            checkRt.offsetMin = checkRt.offsetMax = Vector2.zero;
            var checkImg = checkGo.AddComponent<Image>();
            ApplyCircleSprite(checkImg, Palette.HighlightValid);

            CreateText(rt, "Label", label, 18, FontStyle.Normal, Palette.TextCream,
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
            if (btn == null) return;
            btn.interactable = interactable;
            var lbl = btn.GetComponentInChildren<Text>();
            if (lbl != null)
            {
                Color c = lbl.color;
                c.a = interactable ? 1f : 0.48f;
                lbl.color = c;
            }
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
