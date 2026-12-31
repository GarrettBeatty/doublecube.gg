using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Presentation;
using DoubleCube.Services;

namespace DoubleCube.UI
{
    /// <summary>
    /// Modern rounded uGUI Canvas (ScreenSpaceOverlay) styled strictly with DoubleCube.Core.Palette,
    /// SpriteFactory2D rounded-rect & circle sprites, and LegacyRuntime.ttf so text renders crisply
    /// without overlapping the 2D tabletop board.
    /// </summary>
    public partial class GameHUD : MonoBehaviour
    {
        /// <summary>Passes the chosen opponent's place in <see cref="Opponent.All"/>.</summary>
        public event Action<int> OnPlayVsAIClicked;
        public event Action OnPlayLocalClicked;
        public event Action OnResumeClicked;
        public event Action OnOpenOnlineLobbyClicked;
        public event Action<string, string> OnQuickMatchClicked;
        public event Action<string, string> OnCreateRoomClicked;
        public event Action<string, string, string> OnJoinRoomClicked;
        public event Action OnOnlineBackClicked;

        public event Action OnRollClicked;
        public event Action OnUndoClicked;
        public event Action OnEndTurnClicked;
        public event Action OnDoubleClicked;
        public event Action OnHintClicked;

        public event Action<bool> OnDoubleResponseClicked;
        public event Action OnOpenSettingsClicked;
        public event Action<float> OnSfxVolumeChanged;
        public event Action<bool> OnAnalyticsConsentChanged;
        public event Action<bool> OnFlipBoardChanged;
        public event Action<string> OnServerUrlChanged;
        public event Action OnCloseSettingsClicked;

        public event Action OnOpenSupportClicked;
        public event Action<string> OnDonationOptionClicked;
        public event Action<bool> OnSupporterToggleChanged;
        public event Action OnCloseSupportClicked;

        /// <summary>Next game, or rematch when the match is over.</summary>
        public event Action OnContinueClicked;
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
        /// <summary>
        /// There is no public server yet, so released builds leave online play out.
        /// The Editor and development builds keep it for testing.
        /// </summary>
        private static bool OffersOnline => Debug.isDebugBuild;

        private GameObject _onlinePanel;
        private GameObject _matchHudRoot;
        private GameObject _doubleModal;
        private GameObject _settingsModal;
        private GameObject _supportModal;
        private GameObject _gameOverModal;

        // Title card, split in two so the resume button can open a gap between the halves
        private const float TitleCardHeight = 794f;
        private const float ResumeRowHeight = 66f;
        private RectTransform _titleCard;
        private RectTransform _titleTopGroup;
        private RectTransform _titleBottomGroup;
        private Button _resumeButton;
        private Text _resumeButtonLabel;

        // Title opponent selector
        private const string OpponentPrefKey = "obg_opponent";
        private const int DefaultOpponent = 1;
        private int _selectedOpponent;
        private readonly List<Image> _opponentButtons = new List<Image>();
        private Text _opponentDescription;

        // Match length selector (shown on both the title screen and the online lobby)
        private const string MatchLengthPrefKey = "obg_match_length";
        private readonly List<(Image bg, int length)> _matchLengthButtons = new List<(Image, int)>();

        public int SelectedMatchLength { get; private set; } = MatchState.DefaultLength;

        // Online lobby widgets
        private InputField _onlineNameInput;
        private InputField _onlineServerInput;
        private InputField _onlineRoomCodeInput;
        private Text _onlineStatusText;

        // Double modal widgets
        private Text _doubleOfferBody;
        private Text _doubleAdvice;
        private Button _doubleHintButton;

        // Settings modal widgets
        private Slider _sfxSlider;
        private Text _sfxValueText;
        private Toggle _analyticsToggle;
        private Toggle _flipBoardToggle;
        private InputField _settingsServerInput;
        private bool _suppressCallbacks;

        // Support modal widgets
        private Transform _donationButtonsContainer;
        private Toggle _supporterToggle;

        // Game Over modal widgets
        private Text _gameOverTitle;
        private Text _gameOverSubtitle;
        private Text _gameOverScore;
        private Text _continueButtonLabel;
        private Button _watchReplayButton;
        private Button _reviewGameButton;
        private RectTransform _gameOverLowerGroup;

        private void Awake()
        {
            BuildUIIfNeeded();
        }

        private void Update()
        {
            UpdateMatchView();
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

            // In web builds this font has no long dashes or ellipsis: use "-", "·" and "..." in UI text.
            _font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (_font == null)
            {
                _font = Font.CreateDynamicFontFromOSFont("Arial", 24);
            }

            _roundedSprite = SpriteFactory2D.GetRoundedRectSprite();
            _circleSprite = SpriteFactory2D.GetCircleSprite();
            _emblemSprite = LoadArtSprite("Art/title_emblem");

            int savedLength = PlayerPrefs.GetInt(MatchLengthPrefKey, MatchState.DefaultLength);
            if (MatchState.IsSupportedLength(savedLength)) SelectedMatchLength = savedLength;

            _selectedOpponent = Mathf.Clamp(PlayerPrefs.GetInt(OpponentPrefKey, DefaultOpponent), 0, Opponent.All.Length - 1);

            BuildCanvas();
            BuildTitlePanel();
            BuildOnlineLobbyPanel();
            BuildMatchHUD();
            BuildTutorialViews();
            BuildDoubleOfferModal();
            BuildPauseMenu();
            BuildConfirmModal();
            BuildConnectionModal();
            BuildSettingsModal();
            BuildSupportModal();
            BuildGameOverModal();
            BuildHistoryModal();
            BuildReviewModal();
            RefreshMatchLengthVisuals();
            ApplyLayout();

            ShowTitleScreen();
        }

        // ------------------------------------------------------------------
        // Public Screen / Modal Controls
        // ------------------------------------------------------------------

        /// <param name="resumeSummary">Describes the unfinished match that can be resumed, or null when there is none.</param>
        public void ShowTitleScreen(string resumeSummary = null)
        {
            BuildUIIfNeeded();
            bool canResume = resumeSummary != null;
            _resumeButton.gameObject.SetActive(canResume);
            if (canResume) _resumeButtonLabel.text = $"RESUME  ·  {resumeSummary}";
            _titleCard.sizeDelta = new Vector2(560f, canResume ? TitleCardHeight : TitleCardHeight - ResumeRowHeight);
            float shift = canResume ? 0f : ResumeRowHeight * 0.5f;
            _titleTopGroup.anchoredPosition = new Vector2(0f, -shift);
            _titleBottomGroup.anchoredPosition = new Vector2(0f, shift);

            _titlePanel.SetActive(true);
            _onlinePanel.SetActive(false);
            _matchHudRoot.SetActive(false);
            _doubleModal.SetActive(false);
            _gameOverModal.SetActive(false);
            RefreshOpponentVisuals();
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
            _historyModal.SetActive(false);
            _reviewModal.SetActive(false);
            HideTutorialModals();
            _doubleModal.SetActive(false);
            _gameOverModal.SetActive(false);
        }

        public void ShowDoubleOffer(string offererName, int newCubeValue, bool offersHint)
        {
            BuildUIIfNeeded();
            int lost = newCubeValue / 2;
            _doubleOfferBody.text = $"{offererName} offers to double the stakes to {newCubeValue}×.\n" +
                                    $"Accept, or drop and lose {lost} point{(lost == 1 ? "" : "s")}?";
            _doubleHintButton.gameObject.SetActive(offersHint);
            _doubleAdvice.text = "";
            _doubleModal.SetActive(true);
        }

        /// <summary>Shows a hint about the double on offer.</summary>
        public void ShowDoubleAdvice(string advice)
        {
            _doubleHintButton.gameObject.SetActive(false);
            _doubleAdvice.text = advice;
        }

        public void HideDoubleOffer()
        {
            if (_doubleModal != null) _doubleModal.SetActive(false);
        }

        public void ShowSettingsModal(float sfxVolume, bool analyticsConsent, bool flipBoard, string serverUrl)
        {
            BuildUIIfNeeded();
            _suppressCallbacks = true;
            if (_sfxSlider != null) _sfxSlider.value = Mathf.Clamp01(sfxVolume);
            if (_sfxValueText != null) _sfxValueText.text = $"{Mathf.RoundToInt(sfxVolume * 100f)}%";
            if (_analyticsToggle != null) _analyticsToggle.isOn = analyticsConsent;
            if (_flipBoardToggle != null) _flipBoardToggle.isOn = flipBoard;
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

        public void ShowGameOver(WinInfo win, MatchState match, string winnerName, string whiteName, string blackName, bool canReplay)
        {
            BuildUIIfNeeded();
            string verb = winnerName == "You" ? "WIN" : "WINS";
            string prize = match.IsOver ? "THE MATCH!" : $"GAME {match.GameNumber}";
            _gameOverTitle.text = $"{winnerName.ToUpperInvariant()} {verb} {prize}";
            _gameOverScore.text = match.Length > 1
                ? $"{whiteName} {match.WhiteScore}  -  {match.BlackScore} {blackName}   (match to {match.Length})"
                : "";
            _continueButtonLabel.text = match.IsOver ? "REMATCH" : "NEXT GAME";
            string typeLabel = win.Type == WinType.Backgammon ? "Backgammon (3×)"
                             : win.Type == WinType.Gammon ? "Gammon (2×)"
                             : "Single game";
            int cube = win.Points / (win.Type == WinType.Backgammon ? 3 : win.Type == WinType.Gammon ? 2 : 1);
            string cubeLabel = cube > 1 ? $"  ·  Cube {cube}×" : "";
            _gameOverSubtitle.text = $"{typeLabel}{cubeLabel}  ·  {win.Points} point{(win.Points == 1 ? "" : "s")}";
            _watchReplayButton.gameObject.SetActive(canReplay);
            _reviewGameButton.gameObject.SetActive(canReplay);
            _gameOverLowerGroup.anchoredPosition = new Vector2(0f, canReplay ? 0f : 72f);
            _gameOverModal.SetActive(true);
        }

        public void HideGameOver()
        {
            if (_gameOverModal != null) _gameOverModal.SetActive(false);
        }

        public bool IsAnyModalOpen()
        {
            return (_settingsModal != null && _settingsModal.activeSelf)
                || (_pauseModal != null && _pauseModal.activeSelf)
                || (_confirmModal != null && _confirmModal.activeSelf)
                || (_connectionModal != null && _connectionModal.activeSelf)
                || (_supportModal != null && _supportModal.activeSelf)
                || (_historyModal != null && _historyModal.activeSelf)
                || (_reviewModal != null && _reviewModal.activeSelf)
                || IsTutorialModalOpen
                || (_doubleModal != null && _doubleModal.activeSelf)
                || (_gameOverModal != null && _gameOverModal.activeSelf);
        }

        public void CloseNonBlockingModals()
        {
            HideSettingsModal();
            HideSupportModal();
            HideHistory();
            HideReview();
            HideTutorialModals();
            HidePauseMenu();
            HideConfirm();
        }

        // ------------------------------------------------------------------
        // Canvas & Panel Builders
        // ------------------------------------------------------------------

        private void BuildCanvas()
        {
            var canvasGo = new GameObject("DoubleCubeCanvas");
            canvasGo.transform.SetParent(transform, false);

            _canvas = canvasGo.AddComponent<Canvas>();
            _canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            _canvas.sortingOrder = 100;

            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920f, 1080f);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;

            canvasGo.AddComponent<GraphicRaycaster>();
        }

        private void BuildTitlePanel()
        {
            _titlePanel = CreateFullscreenDimmer("TitlePanel", Palette.ScrimDark);

            _titleCard = CreateRoundedCard(_titlePanel.transform, "TitleCard", new Vector2(560f, TitleCardHeight), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            _titleTopGroup = CreateGroup(_titleCard, "TopGroup");
            _titleBottomGroup = CreateGroup(_titleCard, "BottomGroup");
            RectTransform card = _titleTopGroup;

            // Emblem medallion at top
            var badgeGo = new GameObject("EmblemBadge");
            badgeGo.transform.SetParent(card, false);
            var badgeRt = badgeGo.AddComponent<RectTransform>();
            badgeRt.anchorMin = badgeRt.anchorMax = new Vector2(0.5f, 0.5f);
            badgeRt.anchoredPosition = new Vector2(0f, 319f);
            badgeRt.sizeDelta = new Vector2(118f, 118f);
            var badgeImg = badgeGo.AddComponent<Image>();
            ApplyCircleSprite(badgeImg, Palette.WalnutDark);
            AddOutline(badgeGo, Palette.BrassAccent, 2f);
            AddShadow(badgeGo, new Vector2(0f, -4f));

            if (_emblemSprite != null)
            {
                // The artwork is square, so a round mask keeps its corners inside the ring.
                var maskGo = new GameObject("EmblemMask");
                maskGo.transform.SetParent(badgeRt, false);
                var maskRt = maskGo.AddComponent<RectTransform>();
                maskRt.anchorMin = maskRt.anchorMax = new Vector2(0.5f, 0.5f);
                maskRt.anchoredPosition = Vector2.zero;
                maskRt.sizeDelta = new Vector2(108f, 108f);
                var maskImg = maskGo.AddComponent<Image>();
                ApplyCircleSprite(maskImg, Palette.WalnutDark);
                maskImg.raycastTarget = false;
                maskGo.AddComponent<Mask>();

                var emblemGo = new GameObject("TitleEmblem");
                emblemGo.transform.SetParent(maskRt, false);
                var rt = emblemGo.AddComponent<RectTransform>();
                rt.anchorMin = Vector2.zero;
                rt.anchorMax = Vector2.one;
                rt.offsetMin = rt.offsetMax = Vector2.zero;
                var img = emblemGo.AddComponent<Image>();
                img.sprite = _emblemSprite;
                img.preserveAspect = true;
                img.raycastTarget = false;
            }

            CreateText(card, "TitleHeading", "DOUBLECUBE", 42, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 229f), new Vector2(490f, 54f), TextAnchor.MiddleCenter);

            CreateText(card, "TitleSubtitle", "Open-Source 2D Parlor Backgammon  ·  doublecube.gg", 15, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, 189f), new Vector2(500f, 28f), TextAnchor.MiddleCenter);

            CreateDivider(card, "TitleDividerTop", new Vector2(0f, 161f), 440f);

            // Segmented opponent selector inside a recessed rounded pill track
            CreateText(card, "OpponentLabel", "COMPUTER OPPONENT", 13, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 137f), new Vector2(440f, 22f), TextAnchor.MiddleCenter);

            RectTransform track = CreateRoundedBox(card, "OpponentTrack", new Vector2(0f, 101f), new Vector2(446f, 44f), Palette.PanelBg, Palette.WalnutMid, 1.2f, false);
            const float segment = 88f;
            for (int i = 0; i < Opponent.All.Length; i++)
            {
                int index = i;
                string shortName = Opponent.All[i].Name.Replace("The ", "");
                float x = (i - (Opponent.All.Length - 1) * 0.5f) * segment;
                _opponentButtons.Add(CreateButton(track, $"BtnOpponent{shortName}", shortName, new Vector2(x, 0f), new Vector2(segment - 2f, 36f),
                    Palette.WalnutMid, Palette.TextCream, 16, () => SelectOpponent(index),
                    outlineColor: Palette.Transparent, addShadow: false).GetComponent<Image>());
            }
            _opponentDescription = CreateText(card, "OpponentDescription", "", 15, FontStyle.Italic, Palette.TextCream,
                new Vector2(0f, 67f), new Vector2(446f, 22f), TextAnchor.MiddleCenter);

            CreateText(card, "MatchLengthLabel", "MATCH LENGTH (POINTS)", 13, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 38f), new Vector2(440f, 22f), TextAnchor.MiddleCenter);
            BuildMatchLengthSelector(card, new Vector2(0f, 4f), 446f);

            _resumeButton = CreateButton(_titleCard, "BtnResumeMatch", "", new Vector2(0f, -56f), new Vector2(446f, 54f),
                Palette.PanelBg, Palette.BrassBright, 18, () => OnResumeClicked?.Invoke(), outlineColor: Palette.TextCream);
            _resumeButtonLabel = _resumeButton.GetComponentInChildren<Text>();

            card = _titleBottomGroup;

            // Primary / Secondary / Tertiary CTAs
            CreateButton(card, "BtnPlayAI", "PLAY VS COMPUTER", new Vector2(0f, OffersOnline ? -122f : -146f), new Vector2(446f, OffersOnline ? 56f : 64f),
                Palette.BrassAccent, Palette.PanelCard, 21, () => OnPlayVsAIClicked?.Invoke(_selectedOpponent),
                outlineColor: Palette.BrassBright);

            CreateButton(card, "BtnPlayLocal", "LOCAL PASS & PLAY", new Vector2(0f, OffersOnline ? -188f : -228f), new Vector2(446f, OffersOnline ? 52f : 60f),
                Palette.FeltEmerald, Palette.TextCream, 19, () => OnPlayLocalClicked?.Invoke(),
                outlineColor: Palette.HighlightValid);

            if (OffersOnline)
            {
                CreateButton(card, "BtnPlayOnline", "ONLINE MULTIPLAYER", new Vector2(0f, -251f), new Vector2(446f, 52f),
                    Palette.WalnutLight, Palette.TextCream, 19, () => OnOpenOnlineLobbyClicked?.Invoke(),
                    outlineColor: Palette.BrassAccent);
            }

            CreateDivider(card, "TitleDividerBottom", new Vector2(0f, -297f), 440f);

            // Compact bottom utility pills
            BuildLearnButton(card, new Vector2(-171f, -343f), new Vector2(104f, 44f));

            CreateButton(card, "BtnSettings", "Settings", new Vector2(-57f, -343f), new Vector2(104f, 44f),
                Palette.WalnutDark, Palette.TextCream, 17, () => OnOpenSettingsClicked?.Invoke(),
                outlineColor: Palette.WalnutLight);

            CreateButton(card, "BtnHistory", "History", new Vector2(57f, -343f), new Vector2(104f, 44f),
                Palette.WalnutDark, Palette.TextCream, 17, () => OnOpenHistoryClicked?.Invoke(),
                outlineColor: Palette.WalnutLight);

            CreateButton(card, "BtnSupport", "Support", new Vector2(171f, -343f), new Vector2(104f, 44f),
                Palette.WalnutDark, Palette.BrassBright, 17, () => OnOpenSupportClicked?.Invoke(),
                outlineColor: Palette.BrassAccent);
        }

        private void BuildOnlineLobbyPanel()
        {
            _onlinePanel = CreateFullscreenDimmer("OnlineLobbyPanel", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_onlinePanel.transform, "OnlineCard", new Vector2(700f, 780f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "OnlineHeading", "ONLINE MULTIPLAYER", 34, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 334f), new Vector2(620f, 48f), TextAnchor.MiddleCenter);

            CreateDivider(card, "OnlineDividerTop", new Vector2(0f, 298f), 600f);

            CreateText(card, "LblName", "PLAYER NAME", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, 268f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            _onlineNameInput = CreateInputField(card, "InputPlayerName", PlayerPrefs.GetString("obg_player_name", "Player"),
                "Enter display name...", new Vector2(0f, 230f), new Vector2(600f, 46f));

            CreateText(card, "LblServer", "SERVER WEBSOCKET URL", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, 184f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            _onlineServerInput = CreateInputField(card, "InputServerUrl", "ws://localhost:8080/ws",
                "ws://localhost:8080/ws", new Vector2(0f, 146f), new Vector2(600f, 46f));

            CreateText(card, "LblMatchLength", "MATCH LENGTH (POINTS)", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, 100f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            BuildMatchLengthSelector(card, new Vector2(0f, 62f), 600f);

            CreateButton(card, "BtnQuickMatch", "QUICK MATCH", new Vector2(-154f, -10f), new Vector2(292f, 56f),
                Palette.BrassAccent, Palette.PanelCard, 20, () =>
                {
                    SavePlayerName();
                    OnQuickMatchClicked?.Invoke(_onlineNameInput.text, _onlineServerInput.text);
                }, outlineColor: Palette.BrassBright);

            CreateButton(card, "BtnCreateRoom", "CREATE PRIVATE ROOM", new Vector2(154f, -10f), new Vector2(292f, 56f),
                Palette.FeltEmerald, Palette.TextCream, 19, () =>
                {
                    SavePlayerName();
                    OnCreateRoomClicked?.Invoke(_onlineNameInput.text, _onlineServerInput.text);
                }, outlineColor: Palette.HighlightValid);

            CreateText(card, "LblRoomCode", "JOIN BY ROOM CODE", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-170f, -74f), new Vector2(260f, 24f), TextAnchor.MiddleLeft);
            _onlineRoomCodeInput = CreateInputField(card, "InputRoomCode", "",
                "6-character code (e.g. ABC123)", new Vector2(-104f, -114f), new Vector2(392f, 48f));

            CreateButton(card, "BtnJoinRoom", "JOIN ROOM", new Vector2(200f, -114f), new Vector2(200f, 48f),
                Palette.WalnutLight, Palette.TextCream, 19, () =>
                {
                    SavePlayerName();
                    OnJoinRoomClicked?.Invoke(_onlineRoomCodeInput.text, _onlineNameInput.text, _onlineServerInput.text);
                }, outlineColor: Palette.BrassAccent);

            // Status readout pill
            RectTransform statusBox = CreateRoundedBox(card, "StatusBox", new Vector2(0f, -208f), new Vector2(600f, 76f), Palette.PanelBg, Palette.WalnutLight, 1.2f, false);
            _onlineStatusText = CreateText(statusBox, "StatusText", "Ready to connect.", 18, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, new Vector2(560f, 64f), TextAnchor.MiddleCenter);

            CreateDivider(card, "OnlineDividerBottom", new Vector2(0f, -276f), 600f);

            CreateButton(card, "BtnOnlineBack", "BACK TO MENU", new Vector2(0f, -326f), new Vector2(260f, 48f),
                Palette.WalnutDark, Palette.TextCream, 18, () => OnOnlineBackClicked?.Invoke(),
                outlineColor: Palette.WalnutLight);
        }

        private void BuildDoubleOfferModal()
        {
            _doubleModal = CreateFullscreenDimmer("DoubleOfferModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_doubleModal.transform, "DoubleCard", new Vector2(560f, 390f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "DoubleTitle", "DOUBLING CUBE OFFERED", 28, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 146f), new Vector2(500f, 42f), TextAnchor.MiddleCenter);

            CreateDivider(card, "DoubleDivider", new Vector2(0f, 112f), 460f);

            _doubleOfferBody = CreateText(card, "DoubleBody", "Opponent offers to double to 2×.", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 62f), new Vector2(480f, 76f), TextAnchor.MiddleCenter);

            // The advice takes the hint button's place.
            _doubleHintButton = CreateButton(card, "BtnDoubleHint", "HINT", new Vector2(0f, -22f), new Vector2(150f, 44f),
                Palette.WalnutMid, Palette.HighlightValid, 17, () => OnHintClicked?.Invoke(), outlineColor: Palette.WalnutLight);
            _doubleAdvice = CreateText(card, "DoubleAdvice", "", 19, FontStyle.Bold, Palette.HighlightValid,
                new Vector2(0f, -22f), new Vector2(500f, 44f), TextAnchor.MiddleCenter);

            CreateButton(card, "BtnAcceptDouble", "ACCEPT", new Vector2(-120f, -122f), new Vector2(210f, 52f),
                Palette.FeltEmerald, Palette.TextCream, 20, () => OnDoubleResponseClicked?.Invoke(true), outlineColor: Palette.HighlightValid);

            CreateButton(card, "BtnDropDouble", "DROP", new Vector2(120f, -122f), new Vector2(210f, 52f),
                Palette.PointDark, Palette.TextCream, 20, () => OnDoubleResponseClicked?.Invoke(false), outlineColor: Palette.HighlightDanger);

            _doubleModal.SetActive(false);
        }

        private void BuildSettingsModal()
        {
            _settingsModal = CreateFullscreenDimmer("SettingsModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_settingsModal.transform, "SettingsCard", new Vector2(640f, 600f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            CreateText(card, "SettingsTitle", "SETTINGS", 32, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 242f), new Vector2(560f, 46f), TextAnchor.MiddleCenter);

            CreateDivider(card, "SettingsDividerTop", new Vector2(0f, 206f), 540f);

            // SFX Volume Slider
            CreateText(card, "SfxLabel", "Sound Effects Volume", 18, FontStyle.Bold, Palette.TextCream,
                new Vector2(-115f, 160f), new Vector2(310f, 30f), TextAnchor.MiddleLeft);
            _sfxValueText = CreateText(card, "SfxValue", "85%", 18, FontStyle.Bold, Palette.BrassBright,
                new Vector2(220f, 160f), new Vector2(100f, 30f), TextAnchor.MiddleRight);
            _sfxSlider = CreateSlider(card, "SfxSlider", new Vector2(0f, 114f), new Vector2(540f, 32f), v =>
            {
                if (_sfxValueText != null) _sfxValueText.text = $"{Mathf.RoundToInt(v * 100f)}%";
                if (!_suppressCallbacks) OnSfxVolumeChanged?.Invoke(v);
            });

            // Analytics opt-in Toggle
            _analyticsToggle = CreateToggle(card, "AnalyticsToggle", "Analytics & Crash Reporting (Privacy-Friendly Opt-In)",
                new Vector2(0f, 46f), new Vector2(540f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnAnalyticsConsentChanged?.Invoke(on);
                });

            _flipBoardToggle = CreateToggle(card, "FlipBoardToggle", "Turn Board to Black's Side (Pass & Play, Online as Black)",
                new Vector2(0f, -10f), new Vector2(540f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnFlipBoardChanged?.Invoke(on);
                });

            if (OffersOnline)
            {
                CreateText(card, "SettingsServerLabel", "ONLINE MULTIPLAYER SERVER URL", 14, FontStyle.Bold, Palette.TextMuted,
                    new Vector2(-115f, -82f), new Vector2(320f, 26f), TextAnchor.MiddleLeft);
                _settingsServerInput = CreateInputField(card, "SettingsServerInput", "ws://localhost:8080/ws",
                    "ws://localhost:8080/ws", new Vector2(0f, -124f), new Vector2(540f, 48f));
                _settingsServerInput.onEndEdit.AddListener(val =>
                {
                    if (!_suppressCallbacks) OnServerUrlChanged?.Invoke(val);
                });
            }

            CreateDivider(card, "SettingsDividerBottom", new Vector2(0f, -184f), 540f);

            CreateButton(card, "BtnCloseSettings", "CLOSE", new Vector2(0f, -236f), new Vector2(220f, 50f),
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
                "DoubleCube is free and open source, with no ads.\n" +
                "Stars, bug reports and ideas on GitHub all help it grow.",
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
                string caption = $"{opt.Label}  ·  {opt.Subtitle}";
                CreateButton(_donationButtonsContainer, $"BtnDonate_{id}", caption,
                    new Vector2(0f, startY - i * spacing), new Vector2(560f, 54f),
                    Palette.FeltEmerald, Palette.TextCream, 18, () => OnDonationOptionClicked?.Invoke(id),
                    outlineColor: Palette.HighlightValid);
            }
        }

        private void BuildGameOverModal()
        {
            _gameOverModal = CreateFullscreenDimmer("GameOverModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_gameOverModal.transform, "GameOverCard", new Vector2(620f, 560f), Palette.PanelCard, Palette.BrassAccent, 2.5f);

            _gameOverTitle = CreateText(card, "GameOverTitle", "WHITE WINS!", 36, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 213f), new Vector2(580f, 52f), TextAnchor.MiddleCenter);

            _gameOverSubtitle = CreateText(card, "GameOverSubtitle", "Standard Win  ·  1 Point", 21, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 163f), new Vector2(500f, 38f), TextAnchor.MiddleCenter);

            _gameOverScore = CreateText(card, "GameOverScore", "White 0  -  0 Black", 21, FontStyle.Bold, Palette.HighlightSelect,
                new Vector2(0f, 123f), new Vector2(560f, 38f), TextAnchor.MiddleCenter);

            CreateDivider(card, "GameOverDivider", new Vector2(0f, 85f), 460f);

            Button continueButton = CreateButton(card, "BtnContinue", "REMATCH", new Vector2(0f, 26f), new Vector2(420f, 56f),
                Palette.BrassAccent, Palette.PanelCard, 21, () => OnContinueClicked?.Invoke(), outlineColor: Palette.BrassBright);
            _continueButtonLabel = continueButton.GetComponentInChildren<Text>();

            _reviewGameButton = CreateButton(card, "BtnReviewGame", "REVIEW GAME", new Vector2(-108f, -48f), new Vector2(204f, 52f),
                Palette.FeltEmerald, Palette.TextCream, 19, () => OnReviewLastGameClicked?.Invoke(), outlineColor: Palette.BrassAccent);
            _watchReplayButton = CreateButton(card, "BtnWatchReplay", "WATCH REPLAY", new Vector2(108f, -48f), new Vector2(204f, 52f),
                Palette.WalnutLight, Palette.TextCream, 19, () => OnWatchLastGameClicked?.Invoke(), outlineColor: Palette.BrassAccent);

            // Moves up when there is no replay to offer
            _gameOverLowerGroup = CreateGroup(card, "LowerGroup");
            CreateButton(_gameOverLowerGroup, "BtnGameOverMenu", "MAIN MENU", new Vector2(0f, -120f), new Vector2(420f, 52f),
                Palette.WalnutMid, Palette.TextCream, 19, () => OnMainMenuFromGameOverClicked?.Invoke(), outlineColor: Palette.WalnutLight);

            CreateButton(_gameOverLowerGroup, "BtnGameOverSupport", "SUPPORT DOUBLECUBE", new Vector2(0f, -190f), new Vector2(420f, 46f),
                Palette.WalnutDark, Palette.BrassBright, 17, () => OnOpenSupportClicked?.Invoke(), outlineColor: Palette.BrassAccent);

            _gameOverModal.SetActive(false);
        }

        private void BuildMatchLengthSelector(Transform parent, Vector2 pos, float width)
        {
            RectTransform track = CreateRoundedBox(parent, "MatchLengthTrack", pos, new Vector2(width, 44f), Palette.PanelBg, Palette.WalnutMid, 1.2f, false);

            int count = MatchState.SupportedLengths.Length;
            float slotWidth = (width - 8f) / count;
            for (int i = 0; i < count; i++)
            {
                int length = MatchState.SupportedLengths[i];
                float x = (i - (count - 1) * 0.5f) * slotWidth;
                Button button = CreateButton(track, $"BtnMatchLength{length}", length.ToString(), new Vector2(x, 0f), new Vector2(slotWidth - 4f, 36f),
                    Palette.WalnutMid, Palette.TextCream, 17, () => SelectMatchLength(length),
                    outlineColor: Palette.Transparent, addShadow: false);
                _matchLengthButtons.Add((button.GetComponent<Image>(), length));
            }
        }

        private void SelectMatchLength(int length)
        {
            SelectedMatchLength = length;
            PlayerPrefs.SetInt(MatchLengthPrefKey, length);
            PlayerPrefs.Save();
            RefreshMatchLengthVisuals();
        }

        private void RefreshMatchLengthVisuals()
        {
            foreach (var (bg, length) in _matchLengthButtons)
            {
                StyleSegmentButton(bg, length == SelectedMatchLength);
            }
        }

        private void SelectOpponent(int index)
        {
            _selectedOpponent = index;
            PlayerPrefs.SetInt(OpponentPrefKey, index);
            PlayerPrefs.Save();
            RefreshOpponentVisuals();
        }

        private void RefreshOpponentVisuals()
        {
            for (int i = 0; i < _opponentButtons.Count; i++) StyleSegmentButton(_opponentButtons[i], i == _selectedOpponent);
            _opponentDescription.text = Opponent.All[_selectedOpponent].Description;
        }

        private static void StyleSegmentButton(Image bg, bool active)
        {
            if (bg == null) return;
            bg.color = active ? Palette.BrassAccent : Palette.Transparent;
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

        private static RectTransform CreateGroup(Transform parent, string name)
        {
            RectTransform rt = CreateRect(parent, name);
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = Vector2.zero;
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

            Text labelText = CreateText(rt, "Label", label, fontSize, FontStyle.Bold, textColor, Vector2.zero, Vector2.zero, TextAnchor.MiddleCenter);
            StretchFull(labelText.rectTransform);
            labelText.rectTransform.offsetMin = new Vector2(6f, 3f);
            labelText.rectTransform.offsetMax = new Vector2(-6f, -3f);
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
