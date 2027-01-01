using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Network;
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
        /// <summary>Passes the index of the chosen level (<see cref="ComputerLevel"/>).</summary>
        public event Action<int> OnPlayVsAIClicked;
        public event Action OnPlayLocalClicked;
        public event Action OnResumeClicked;
        public event Action OnPlayOnlineClicked;

        /// <summary>Back to the website. Only offered in browsers.</summary>
        public event Action OnHomePageClicked;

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
        private GameObject _onlinePanel;
        private GameObject _matchHudRoot;
        private GameObject _doubleModal;
        private GameObject _settingsModal;
        private GameObject _supportModal;
        private GameObject _gameOverModal;

        // Title card, split in two so the resume button can open a gap between the halves
        private const float TitleCardHeight = 794f;
        private const float ResumeRowHeight = 66f;
        private const float ResumeButtonY = -56f;

        /// <summary>In browsers the website has the game's name and main menu, so this card only starts another game.</summary>
        private const float TitleRoomSaved = 161f;
        private static float TitleShift => WebPage.HasHomePage ? TitleRoomSaved * 0.5f : 0f;

        private RectTransform _titleCard;
        private RectTransform _titleTopGroup;
        private RectTransform _titleBottomGroup;
        private Button _resumeButton;
        private Text _resumeButtonLabel;
        private Text _onlineButtonLabel;

        // Difficulty selector
        private const string LevelPrefKey = "obg_opponent";
        private const int DefaultLevel = 1;

        /// <summary>Under this name the home page finds the level chosen last, counted from 1.</summary>
        public const string LevelKey = "level";
        private readonly List<Image> _levelButtons = new List<Image>();
        private Text _levelWord;

        // Match length selector (shown on both the title screen and the online lobby)
        private const string MatchLengthPrefKey = "obg_match_length";
        private readonly List<(Image bg, int length)> _matchLengthButtons = new List<(Image, int)>();

        public int SelectedMatchLength { get; private set; } = MatchState.DefaultLength;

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

            // In web builds this font has no long dashes or ellipsis: use "-", "·" and "..." in UI text. The browser would
            // draw them (see GameText), but more slowly.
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

            SelectedLevel = Mathf.Clamp(PlayerPrefs.GetInt(LevelPrefKey, DefaultLevel), 0, ComputerLevel.Count - 1);

            BuildCanvas();
            BuildTitlePanel();
            BuildOnlinePanel();
            BuildMatchHUD();
            BuildTutorialViews();
            BuildDoubleOfferModal();
            BuildPauseMenu();
            BuildConfirmModal();
            BuildChoiceModal();
            BuildChat();
            BuildConnectionModal();
            BuildSettingsModal();
            BuildSupportModal();
            BuildProfileModal();
            BuildThemeViews();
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
            float height = WebPage.HasHomePage ? TitleCardHeight - TitleRoomSaved : TitleCardHeight;
            _titleCard.sizeDelta = new Vector2(560f, canResume ? height : height - ResumeRowHeight);
            float shift = canResume ? 0f : ResumeRowHeight * 0.5f;
            _titleTopGroup.anchoredPosition = new Vector2(0f, TitleShift - shift);
            _titleBottomGroup.anchoredPosition = new Vector2(0f, TitleShift + shift);

            _titlePanel.SetActive(true);
            _onlinePanel.SetActive(false);
            _matchHudRoot.SetActive(false);
            _doubleModal.SetActive(false);
            HideChoices();
            _gameOverModal.SetActive(false);
            RefreshLevelVisuals();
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
            LeaveThemes();
            _doubleModal.SetActive(false);
            HideChoices();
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
            if (_settingsServerInput != null) _settingsServerInput.text = serverUrl;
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

        public void ShowGameOver(WinInfo win, MatchState match, string winnerName, string whiteName, string blackName, bool canReplay, bool isWatching, string matchLoss)
        {
            BuildUIIfNeeded();
            string verb = winnerName == "You" ? "WIN" : "WINS";
            string prize = match.IsOver ? "THE MATCH!" : $"GAME {match.GameNumber}";
            _gameOverTitle.text = $"{winnerName.ToUpperInvariant()} {verb} {prize}";
            _gameOverScore.text = match.Length > 1
                ? $"{whiteName} {match.WhiteScore}  -  {match.BlackScore} {blackName}   (match to {match.Length})"
                : "";
            _continueButtonLabel.text = isWatching ? "KEEP WATCHING" : match.IsOver ? "REMATCH" : "NEXT GAME";
            string typeLabel = win.Type == WinType.Backgammon ? "Backgammon (3×)"
                             : win.Type == WinType.Gammon ? "Gammon (2×)"
                             : "Single game";
            int cube = win.Points / (win.Type == WinType.Backgammon ? 3 : win.Type == WinType.Gammon ? 2 : 1);
            string cubeLabel = cube > 1 ? $"  ·  Cube {cube}×" : "";
            _gameOverSubtitle.text = matchLoss ?? $"{typeLabel}{cubeLabel}  ·  {win.Points} point{(win.Points == 1 ? "" : "s")}";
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
            return IsMatchCovered() || (_gameOverModal != null && _gameOverModal.activeSelf);
        }

        /// <summary>By a dialog that also lies above the chat.</summary>
        private bool IsMatchCovered()
        {
            return (_settingsModal != null && _settingsModal.activeSelf)
                || (_pauseModal != null && _pauseModal.activeSelf)
                || (_confirmModal != null && _confirmModal.activeSelf)
                || (_connectionModal != null && _connectionModal.activeSelf)
                || (_supportModal != null && _supportModal.activeSelf)
                || (_profileModal != null && _profileModal.activeSelf)
                || IsThemeModalOpen
                || (_historyModal != null && _historyModal.activeSelf)
                || (_reviewModal != null && _reviewModal.activeSelf)
                || IsTutorialModalOpen
                || (_doubleModal != null && _doubleModal.activeSelf)
                || (_choiceModal != null && _choiceModal.activeSelf);
        }

        /// <summary>What the Escape key does while something is open.</summary>
        public void GoBack()
        {
            if (!CloseThemeModal() && !IsChoiceRequired) CloseNonBlockingModals();
        }

        public void CloseNonBlockingModals()
        {
            LeaveThemes();
            HideSettingsModal();
            HideSupportModal();
            HideProfile();
            HideHistory();
            HideReview();
            HideTutorialModals();
            HidePauseMenu();
            HideConfirm();
            HideChoices();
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

            _titleCard = CreateRoundedCard(_titlePanel.transform, "TitleCard", new Vector2(560f, TitleCardHeight), Palette.PanelCard, Palette.Accent, 2.2f);

            _titleTopGroup = CreateGroup(_titleCard, "TopGroup");
            _titleBottomGroup = CreateGroup(_titleCard, "BottomGroup");
            RectTransform card = _titleTopGroup;

            if (WebPage.HasHomePage)
            {
                CreateText(card, "TitleHeading", "NEW GAME", 32, FontStyle.Bold, Palette.AccentBright,
                    new Vector2(0f, 198f), new Vector2(490f, 46f), TextAnchor.MiddleCenter);
            }
            else
            {
                BuildTitleName(card);
            }
            CreateDivider(card, "TitleDividerTop", new Vector2(0f, 161f), 440f);
            // Segmented difficulty selector inside a recessed rounded pill track
            CreateText(card, "LevelLabel", "COMPUTER DIFFICULTY", 13, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 137f), new Vector2(440f, 22f), TextAnchor.MiddleCenter);

            RectTransform track = CreateRoundedBox(card, "LevelTrack", new Vector2(0f, 101f), new Vector2(446f, 44f), Palette.PanelBg, Palette.ButtonMid, 1.2f, false);
            const float segment = 88f;
            for (int i = 0; i < ComputerLevel.Count; i++)
            {
                int index = i;
                float x = (i - (ComputerLevel.Count - 1) * 0.5f) * segment;
                _levelButtons.Add(CreateButton(track, $"BtnLevel{i + 1}", (i + 1).ToString(), new Vector2(x, 0f), new Vector2(segment - 2f, 36f),
                    Palette.ButtonMid, Palette.TextCream, 17, () => SelectLevel(index),
                    outlineColor: Palette.Transparent, addShadow: false).GetComponent<Image>());
            }
            _levelWord = CreateText(card, "LevelWord", "", 15, FontStyle.Italic, Palette.TextCream,
                new Vector2(0f, 67f), new Vector2(446f, 22f), TextAnchor.MiddleCenter);

            CreateText(card, "MatchLengthLabel", "MATCH LENGTH (POINTS)", 13, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 38f), new Vector2(440f, 22f), TextAnchor.MiddleCenter);
            BuildMatchLengthSelector(card, new Vector2(0f, 4f), 446f);

            _resumeButton = CreateButton(_titleCard, "BtnResumeMatch", "", new Vector2(0f, ResumeButtonY + TitleShift), new Vector2(446f, 54f),
                Palette.PanelBg, Palette.AccentBright, 18, () => OnResumeClicked?.Invoke(), outlineColor: Palette.TextCream);
            _resumeButtonLabel = _resumeButton.GetComponentInChildren<Text>();

            card = _titleBottomGroup;

            // Primary / Secondary / Tertiary CTAs
            CreateButton(card, "BtnPlayAI", "PLAY THE COMPUTER", new Vector2(0f, -122f), new Vector2(446f, 56f),
                Palette.Accent, Palette.PanelCard, 21, () => OnPlayVsAIClicked?.Invoke(SelectedLevel),
                outlineColor: Palette.AccentBright);

            CreateButton(card, "BtnPlayLocal", "PASS & PLAY", new Vector2(-114f, -188f), new Vector2(218f, 52f),
                Palette.ButtonLight, Palette.TextCream, 18, () => OnPlayLocalClicked?.Invoke(),
                outlineColor: Palette.Accent);
            BuildPuzzleButton(card, new Vector2(114f, -188f), new Vector2(218f, 52f));

            _onlineButtonLabel = CreateButton(card, "BtnPlayOnline", "", new Vector2(0f, -251f), new Vector2(446f, 52f),
                Palette.ButtonLight, Palette.TextCream, 19, () => OnPlayOnlineClicked?.Invoke(),
                outlineColor: Palette.Accent).GetComponentInChildren<Text>();
            RefreshOnlineButton();

            CreateDivider(card, "TitleDividerBottom", new Vector2(0f, -297f), 440f);

            // Compact bottom utility pills
            BuildLearnButton(card, new Vector2(-171f, -343f), new Vector2(104f, 44f));

            CreateButton(card, "BtnSettings", "Settings", new Vector2(-57f, -343f), new Vector2(104f, 44f),
                Palette.ButtonDark, Palette.TextCream, 17, () => OnOpenSettingsClicked?.Invoke(),
                outlineColor: Palette.ButtonLight);

            CreateButton(card, "BtnHistory", WebPage.HasHomePage ? "Past games" : "History", new Vector2(57f, -343f), new Vector2(104f, 44f),
                Palette.ButtonDark, Palette.TextCream, WebPage.HasHomePage ? 16 : 17, () => OnOpenHistoryClicked?.Invoke(),
                outlineColor: Palette.ButtonLight);

            if (WebPage.HasHomePage)
            {
                CreateButton(card, "BtnHomePage", "Home", new Vector2(171f, -343f), new Vector2(104f, 44f),
                    Palette.ButtonDark, Palette.TextCream, 17, () => OnHomePageClicked?.Invoke(),
                    outlineColor: Palette.ButtonLight);
                return;
            }
            CreateButton(card, "BtnSupport", "Support", new Vector2(171f, -343f), new Vector2(104f, 44f),
                Palette.ButtonDark, Palette.AccentBright, 17, () => OnOpenSupportClicked?.Invoke(),
                outlineColor: Palette.Accent);
        }

        /// <summary>The emblem, the game's name and a line below them, for where there is no website to show them.</summary>
        private void BuildTitleName(RectTransform card)
        {
            // Emblem medallion at top
            var badgeGo = new GameObject("EmblemBadge");
            badgeGo.transform.SetParent(card, false);
            var badgeRt = badgeGo.AddComponent<RectTransform>();
            badgeRt.anchorMin = badgeRt.anchorMax = new Vector2(0.5f, 0.5f);
            badgeRt.anchoredPosition = new Vector2(0f, 319f);
            badgeRt.sizeDelta = new Vector2(118f, 118f);
            var badgeImg = badgeGo.AddComponent<Image>();
            ApplyCircleSprite(badgeImg, Palette.ButtonDark);
            AddOutline(badgeGo, Palette.Accent, 2f);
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
                ApplyCircleSprite(maskImg, Palette.ButtonDark);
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

            CreateText(card, "TitleHeading", "DOUBLECUBE", 42, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 229f), new Vector2(490f, 54f), TextAnchor.MiddleCenter);

            _titleTagline = CreateText(card, "TitleSubtitle", TitleTagline, 15, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, 189f), new Vector2(500f, 28f), TextAnchor.MiddleCenter);
        }

        private void BuildDoubleOfferModal()
        {
            _doubleModal = CreateFullscreenDimmer("DoubleOfferModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_doubleModal.transform, "DoubleCard", new Vector2(560f, 390f), Palette.PanelCard, Palette.Accent, 2.2f);

            CreateText(card, "DoubleTitle", "DOUBLING CUBE OFFERED", 28, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 146f), new Vector2(500f, 42f), TextAnchor.MiddleCenter);

            CreateDivider(card, "DoubleDivider", new Vector2(0f, 112f), 460f);

            _doubleOfferBody = CreateText(card, "DoubleBody", "Opponent offers to double to 2×.", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 62f), new Vector2(480f, 76f), TextAnchor.MiddleCenter);
            ShrinkToFit(_doubleOfferBody, 12);

            // The advice takes the hint button's place.
            _doubleHintButton = CreateButton(card, "BtnDoubleHint", "HINT", new Vector2(0f, -22f), new Vector2(150f, 44f),
                Palette.ButtonMid, Palette.HighlightValid, 17, () => OnHintClicked?.Invoke(), outlineColor: Palette.ButtonLight);
            _doubleAdvice = CreateText(card, "DoubleAdvice", "", 19, FontStyle.Bold, Palette.HighlightValid,
                new Vector2(0f, -22f), new Vector2(500f, 44f), TextAnchor.MiddleCenter);

            CreateButton(card, "BtnAcceptDouble", "ACCEPT", new Vector2(-120f, -122f), new Vector2(210f, 52f),
                Palette.ButtonGo, Palette.TextCream, 20, () => OnDoubleResponseClicked?.Invoke(true), outlineColor: Palette.ButtonGoEdge);

            CreateButton(card, "BtnDropDouble", "DROP", new Vector2(120f, -122f), new Vector2(210f, 52f),
                Palette.ButtonDanger, Palette.TextCream, 20, () => OnDoubleResponseClicked?.Invoke(false), outlineColor: Palette.HighlightDanger);

            _doubleModal.SetActive(false);
        }

        private void BuildSettingsModal()
        {
            _settingsModal = CreateFullscreenDimmer("SettingsModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_settingsModal.transform, "SettingsCard", new Vector2(640f, 734f), Palette.PanelCard, Palette.Accent, 2.2f);

            CreateText(card, "SettingsTitle", "SETTINGS", 32, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 309f), new Vector2(560f, 46f), TextAnchor.MiddleCenter);

            CreateDivider(card, "SettingsDividerTop", new Vector2(0f, 273f), 540f);

            CreateText(card, "ThemeLabel", "Theme", 18, FontStyle.Bold, Palette.TextCream,
                new Vector2(-115f, 222f), new Vector2(310f, 30f), TextAnchor.MiddleLeft);
            _themeButtonLabel = CreateButton(card, "BtnThemes", "", new Vector2(145f, 222f), new Vector2(250f, 48f),
                Palette.ButtonMid, Palette.TextCream, 18, () => OnOpenThemesClicked?.Invoke(), outlineColor: Palette.Accent).GetComponentInChildren<Text>();

            CreateText(card, "ProfileLabel", "Name, Results and Profile", 18, FontStyle.Bold, Palette.TextCream,
                new Vector2(-115f, 158f), new Vector2(310f, 30f), TextAnchor.MiddleLeft);
            CreateButton(card, "BtnProfile", "YOUR PROFILE", new Vector2(145f, 158f), new Vector2(250f, 48f),
                Palette.ButtonMid, Palette.TextCream, 18, () => OnOpenProfileClicked?.Invoke(), outlineColor: Palette.Accent);

            // SFX Volume Slider
            CreateText(card, "SfxLabel", "Sound Effects Volume", 18, FontStyle.Bold, Palette.TextCream,
                new Vector2(-115f, 93f), new Vector2(310f, 30f), TextAnchor.MiddleLeft);
            _sfxValueText = CreateText(card, "SfxValue", "85%", 18, FontStyle.Bold, Palette.AccentBright,
                new Vector2(220f, 93f), new Vector2(100f, 30f), TextAnchor.MiddleRight);
            _sfxSlider = CreateSlider(card, "SfxSlider", new Vector2(0f, 47f), new Vector2(540f, 32f), v =>
            {
                if (_sfxValueText != null) _sfxValueText.text = $"{Mathf.RoundToInt(v * 100f)}%";
                if (!_suppressCallbacks) OnSfxVolumeChanged?.Invoke(v);
            });

            // Off until the player agrees
            _analyticsToggle = CreateToggle(card, "AnalyticsToggle", "Share Usage Statistics to Help Improve the Game",
                new Vector2(0f, -21f), new Vector2(540f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnAnalyticsConsentChanged?.Invoke(on);
                });

            _flipBoardToggle = CreateToggle(card, "FlipBoardToggle", "Turn Board to Black's Side (Pass & Play, Online as Black)",
                new Vector2(0f, -77f), new Vector2(540f, 44f), on =>
                {
                    if (!_suppressCallbacks) OnFlipBoardChanged?.Invoke(on);
                });

            // Players of released builds have no use for another server.
            if (Debug.isDebugBuild)
            {
                CreateText(card, "SettingsServerLabel", "SERVER FOR ONLINE PLAY (DEVELOPMENT ONLY)", 14, FontStyle.Bold, Palette.TextMuted,
                    new Vector2(0f, -149f), new Vector2(540f, 26f), TextAnchor.MiddleLeft);
                _settingsServerInput = CreateInputField(card, "SettingsServerInput", "",
                    "Leave empty for the usual one", new Vector2(0f, -191f), new Vector2(540f, 48f));
                _settingsServerInput.onEndEdit.AddListener(val =>
                {
                    if (!_suppressCallbacks) OnServerUrlChanged?.Invoke(val);
                });
            }

            CreateDivider(card, "SettingsDividerBottom", new Vector2(0f, -251f), 540f);

            CreateButton(card, "BtnCloseSettings", "CLOSE", new Vector2(0f, -303f), new Vector2(220f, 50f),
                Palette.Accent, Palette.PanelCard, 20, () => OnCloseSettingsClicked?.Invoke(), outlineColor: Palette.AccentBright);

            _settingsModal.SetActive(false);
        }

        private void BuildSupportModal()
        {
            _supportModal = CreateFullscreenDimmer("SupportModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_supportModal.transform, "SupportCard", new Vector2(660f, 620f), Palette.PanelCard, Palette.Accent, 2.2f);

            CreateText(card, "SupportTitle", "SUPPORT DOUBLECUBE", 30, FontStyle.Bold, Palette.AccentBright,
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
                Palette.Accent, Palette.PanelCard, 20, () => OnCloseSupportClicked?.Invoke(), outlineColor: Palette.AccentBright);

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
                    Palette.ButtonGo, Palette.TextCream, 18, () => OnDonationOptionClicked?.Invoke(id),
                    outlineColor: Palette.ButtonGoEdge);
            }
        }

        private void BuildGameOverModal()
        {
            _gameOverModal = CreateFullscreenDimmer("GameOverModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_gameOverModal.transform, "GameOverCard", new Vector2(620f, 560f), Palette.PanelCard, Palette.Accent, 2.5f);

            _gameOverTitle = CreateText(card, "GameOverTitle", "WHITE WINS!", 36, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 213f), new Vector2(580f, 52f), TextAnchor.MiddleCenter);

            _gameOverSubtitle = CreateText(card, "GameOverSubtitle", "Standard Win  ·  1 Point", 21, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 163f), new Vector2(500f, 38f), TextAnchor.MiddleCenter);

            _gameOverScore = CreateText(card, "GameOverScore", "White 0  -  0 Black", 21, FontStyle.Bold, Palette.HighlightSelect,
                new Vector2(0f, 123f), new Vector2(560f, 38f), TextAnchor.MiddleCenter);
            ShrinkToFit(_gameOverTitle, 16);
            ShrinkToFit(_gameOverSubtitle, 13);
            ShrinkToFit(_gameOverScore, 12);

            CreateDivider(card, "GameOverDivider", new Vector2(0f, 85f), 460f);

            Button continueButton = CreateButton(card, "BtnContinue", "REMATCH", new Vector2(0f, 26f), new Vector2(420f, 56f),
                Palette.Accent, Palette.PanelCard, 21, () => OnContinueClicked?.Invoke(), outlineColor: Palette.AccentBright);
            _continueButtonLabel = continueButton.GetComponentInChildren<Text>();

            _reviewGameButton = CreateButton(card, "BtnReviewGame", "REVIEW GAME", new Vector2(-108f, -48f), new Vector2(204f, 52f),
                Palette.ButtonGo, Palette.TextCream, 19, () => OnReviewLastGameClicked?.Invoke(), outlineColor: Palette.Accent);
            _watchReplayButton = CreateButton(card, "BtnWatchReplay", "WATCH REPLAY", new Vector2(108f, -48f), new Vector2(204f, 52f),
                Palette.ButtonLight, Palette.TextCream, 19, () => OnWatchLastGameClicked?.Invoke(), outlineColor: Palette.Accent);

            // Moves up when there is no replay to offer
            _gameOverLowerGroup = CreateGroup(card, "LowerGroup");
            bool hasHome = WebPage.HasHomePage;
            CreateButton(_gameOverLowerGroup, "BtnGameOverMenu", hasHome ? "NEW GAME" : "MAIN MENU",
                new Vector2(hasHome ? -108f : 0f, -120f), new Vector2(hasHome ? 204f : 420f, 52f),
                Palette.ButtonMid, Palette.TextCream, 19, () => OnMainMenuFromGameOverClicked?.Invoke(), outlineColor: Palette.ButtonLight);
            if (hasHome)
            {
                CreateButton(_gameOverLowerGroup, "BtnGameOverHome", "HOME PAGE", new Vector2(108f, -120f), new Vector2(204f, 52f),
                    Palette.ButtonMid, Palette.TextCream, 19, () => OnHomePageClicked?.Invoke(), outlineColor: Palette.ButtonLight);
            }

            CreateButton(_gameOverLowerGroup, "BtnGameOverSupport", "SUPPORT DOUBLECUBE", new Vector2(0f, -190f), new Vector2(420f, 46f),
                Palette.ButtonDark, Palette.AccentBright, 17, () => OnOpenSupportClicked?.Invoke(), outlineColor: Palette.Accent);

            _gameOverModal.SetActive(false);
        }

        private void BuildMatchLengthSelector(Transform parent, Vector2 pos, float width)
        {
            RectTransform track = CreateRoundedBox(parent, "MatchLengthTrack", pos, new Vector2(width, 44f), Palette.PanelBg, Palette.ButtonMid, 1.2f, false);

            int count = MatchState.SupportedLengths.Length;
            float slotWidth = (width - 8f) / count;
            for (int i = 0; i < count; i++)
            {
                int length = MatchState.SupportedLengths[i];
                float x = (i - (count - 1) * 0.5f) * slotWidth;
                Button button = CreateButton(track, $"BtnMatchLength{length}", length.ToString(), new Vector2(x, 0f), new Vector2(slotWidth - 4f, 36f),
                    Palette.ButtonMid, Palette.TextCream, 17, () => SelectMatchLength(length),
                    outlineColor: Palette.Transparent, addShadow: false);
                _matchLengthButtons.Add((button.GetComponent<Image>(), length));
            }
        }

        private void SelectMatchLength(int length)
        {
            SelectedMatchLength = length;
            PlayerPrefs.SetInt(MatchLengthPrefKey, length);
            PlayerPrefs.Save();
            WebPage.TellHomePage("length", length.ToString());
            RefreshMatchLengthVisuals();
        }

        private void RefreshMatchLengthVisuals()
        {
            foreach (var (bg, length) in _matchLengthButtons)
            {
                StyleSegmentButton(bg, length == SelectedMatchLength);
            }
        }

        /// <summary>Makes the choices a button on the website asked for, as if they were made here.</summary>
        public void ChooseSetup(int? level, int? matchLength)
        {
            if (level.HasValue) SelectLevel(level.Value);
            if (matchLength.HasValue) SelectMatchLength(matchLength.Value);
        }

        /// <summary>An index (<see cref="ComputerLevel"/>).</summary>
        public int SelectedLevel { get; private set; }

        private void SelectLevel(int index)
        {
            SelectedLevel = index;
            PlayerPrefs.SetInt(LevelPrefKey, index);
            PlayerPrefs.Save();
            WebPage.TellHomePage(LevelKey, (index + 1).ToString());
            RefreshLevelVisuals();
        }

        private void RefreshLevelVisuals()
        {
            for (int i = 0; i < _levelButtons.Count; i++) StyleSegmentButton(_levelButtons[i], i == SelectedLevel);
            _levelWord.text = ComputerLevel.Words[SelectedLevel];
        }

        private static void StyleSegmentButton(Image bg, bool active)
        {
            if (bg == null) return;
            bg.Paint(active ? Palette.Accent : Palette.Transparent);
            var txt = bg.GetComponentInChildren<Text>();
            if (txt != null)
                txt.Paint(active ? Palette.PanelCard : Palette.TextMuted);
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

        private void ApplyRoundedSprite(Image img, PaletteColor color)
        {
            img.sprite = _roundedSprite;
            img.type = Image.Type.Sliced;
            img.Paint(color);
        }

        private void ApplyCircleSprite(Image img, PaletteColor color)
        {
            img.sprite = _circleSprite;
            img.type = Image.Type.Simple;
            img.preserveAspect = true;
            img.Paint(color);
        }

        private static Outline AddOutline(GameObject go, PaletteColor color, float thickness)
        {
            var outline = go.AddComponent<Outline>();
            outline.Paint(color);
            outline.effectDistance = new Vector2(thickness, -thickness);
            return outline;
        }

        private static Shadow AddShadow(GameObject go, Vector2 offset)
        {
            var shadow = go.AddComponent<Shadow>();
            shadow.Paint(Palette.ShadowSoft);
            shadow.effectDistance = offset;
            return shadow;
        }

        private GameObject CreateFullscreenDimmer(string name, PaletteColor color)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_canvas.transform, false);
            var rt = go.AddComponent<RectTransform>();
            StretchFull(rt);
            var img = go.AddComponent<Image>();
            img.Paint(color);
            return go;
        }

        private RectTransform CreateRoundedCard(Transform parent, string name, Vector2 size, PaletteColor bgColor, PaletteColor borderColor, float borderThickness)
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
            if (borderColor.Value.a > 0f)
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
            PaletteColor bgColor,
            PaletteColor borderColor,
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
            outline = borderColor.Value.a > 0f ? AddOutline(go, borderColor, borderThickness) : null;
            return rt;
        }

        private RectTransform CreateRoundedBox(
            Transform parent,
            string name,
            Vector2 pos,
            Vector2 size,
            PaletteColor color,
            PaletteColor borderColor,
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
            if (borderColor.Value.a > 0f)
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
            ApplyRoundedSprite(img, Palette.Accent.WithAlpha(0.42f));
            img.raycastTarget = false;
        }

        private void CreatePlayerBadgeCircle(Transform parent, string name, PaletteColor fillColor, PaletteColor rimColor, Vector2 posFromLeft)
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
            PaletteColor color,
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
            PaletteColor color,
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

            var txt = go.AddComponent<GameText>();
            txt.font = _font;
            txt.text = content;
            txt.fontSize = fontSize;
            txt.fontStyle = style;
            txt.Paint(color);
            txt.alignment = align;
            txt.horizontalOverflow = HorizontalWrapMode.Wrap;
            txt.verticalOverflow = VerticalWrapMode.Overflow;
            txt.raycastTarget = false;
            txt.supportRichText = false; // Names could use it to change how the game looks.
            return txt;
        }

        /// <summary>Makes text smaller when it doesn't fit its box, for texts with names in them.</summary>
        private static void ShrinkToFit(Text text, int minSize)
        {
            text.resizeTextForBestFit = true;
            text.resizeTextMinSize = minSize;
            text.resizeTextMaxSize = text.fontSize;
            text.verticalOverflow = VerticalWrapMode.Truncate; // Otherwise Unity thinks that everything fits.
        }

        private Button CreateButton(
            Transform parent,
            string name,
            string label,
            Vector2 pos,
            Vector2 size,
            PaletteColor bgColor,
            PaletteColor textColor,
            int fontSize,
            Action onClick,
            PaletteColor outlineColor = null,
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
            PaletteColor bgColor,
            PaletteColor textColor,
            int fontSize,
            Action onClick,
            PaletteColor outlineColor = null,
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

            PaletteColor border = outlineColor ?? Palette.Accent;
            if (border.Value.a > 0f)
                AddOutline(go, border, 1.4f);

            var btn = go.AddComponent<Button>();
            var colors = btn.colors;
            colors.normalColor = Palette.WhiteTint;
            colors.highlightedColor = ColorMath.Hex("#FFF7E4");
            colors.pressedColor = ColorMath.Hex("#CFC4B2");
            colors.selectedColor = Palette.WhiteTint;
            colors.disabledColor = ColorMath.Hex("#7A756E", 0.42f);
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
            Vector2 size,
            bool isForName = false)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var bg = go.AddComponent<Image>();
            ApplyRoundedSprite(bg, Palette.PanelBg);
            AddOutline(go, Palette.ButtonLight, 1.4f);

            InputField input = isForName ? go.AddComponent<NameInputField>() : go.AddComponent<InputField>();
            input.targetGraphic = bg;

            var ph = CreateText(rt, "Placeholder", placeholder, 17, FontStyle.Italic, Palette.TextMuted,
                Vector2.zero, size - new Vector2(28f, 8f), TextAnchor.MiddleLeft);
            var txt = CreateText(rt, "Text", initialValue ?? "", 18, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, size - new Vector2(28f, 8f), TextAnchor.MiddleLeft);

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
            ApplyRoundedSprite(bgGo.AddComponent<Image>(), Palette.ButtonDark);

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
            ApplyRoundedSprite(fillGo.AddComponent<Image>(), Palette.Accent);

            var handleArea = new GameObject("HandleArea");
            handleArea.transform.SetParent(rt, false);
            var haRt = handleArea.AddComponent<RectTransform>();
            StretchFull(haRt);

            var handleGo = new GameObject("Handle");
            handleGo.transform.SetParent(haRt, false);
            var handleRt = handleGo.AddComponent<RectTransform>();
            handleRt.sizeDelta = new Vector2(26f, 26f);
            var handleImg = handleGo.AddComponent<Image>();
            ApplyCircleSprite(handleImg, Palette.AccentBright);
            AddShadow(handleGo, new Vector2(0f, -2f));
            AddOutline(handleGo, Palette.ButtonDark, 1.2f);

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
            AddOutline(boxGo, Palette.Accent, 1.4f);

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
