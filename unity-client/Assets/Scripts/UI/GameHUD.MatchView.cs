using System;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>Everything the in-match HUD shows, gathered by the game controller.</summary>
    public sealed class MatchHudModel
    {
        public BoardState State;
        public MatchState Match;
        public string WhiteName;
        public string BlackName;

        /// <summary>For the players' cards, where the computer's name has its level.</summary>
        public string WhiteFullName;
        public string BlackFullName;

        public bool BlackAtBottom;
        public bool IsLocalTurn;
        public bool CanUndo;
        public bool CanEndTurn;
        public bool CanDouble;

        /// <summary>Whether this kind of match has hints at all.</summary>
        public bool OffersHints;
        public bool CanHint;

        /// <summary>Set while watching a recorded game, which swaps the action buttons for replay controls.</summary>
        public ReplayHudModel Replay;

        /// <summary>Set during a lesson, which swaps the action buttons for the instructions.</summary>
        public LessonHudModel Lesson;

        /// <summary>An online match can also be ended early, which takes both players out of it.</summary>
        public bool IsOnline;

        /// <summary>Set while watching a match between two others, which leaves nothing to press.</summary>
        public bool IsWatching;

        /// <summary>How many others are watching this match.</summary>
        public int WatcherCount;
    }

    /// <summary>
    /// The in-match HUD: player cards, turn banner, toast, and action buttons, arranged for
    /// desktop-like, wide (phone landscape), and portrait screens.
    /// </summary>
    public partial class GameHUD
    {
        private enum ScreenLayout
        {
            Standard,
            Wide,
            Portrait
        }

        private const float WideAspect = 1.95f;
        private const float PortraitAspect = 1.2f;
        private const float WideColumnWidth = 330f;

        /// <summary>What a player card keeps free for the score, so that long names don't run into it.</summary>
        private const float ScoreWidth = 110f;

        private class PlayerCard
        {
            public RectTransform Rect;
            public Outline Outline;
            public Text Name;
            public Text Stats;
            public Text Score;
            /// <summary>The time left for the match, and beside it what is left of the turn's free time.</summary>
            public Text Clock;
            public Text FreeTime;
            public int ShownClock = -1;
            public int ShownFreeTime = -1;
        }

        private ScreenLayout _layout;
        private Vector2 _laidOutScreen;
        private Rect _laidOutSafeArea;
        private bool _blackAtBottom;

        private RectTransform _safeRoot;
        private RectTransform _boardArea;
        private PlayerCard _whiteCard;
        private PlayerCard _blackCard;
        private RectTransform _turnPill;
        private Text _turnBannerText;
        private RectTransform _actionDock;
        private RectTransform _toastPanel;
        private Text _toastText;
        private float _toastTimer;
        private string _notice;
        private Button _menuButton;
        private Button _primaryButton;
        private Text _primaryButtonLabel;
        private Button _undoButton;
        private Text _undoButtonLabel;
        private Text _hintButtonLabel;
        private Button _doubleButton;
        private Button _hintButton;
        private Text _doubleButtonLabel;
        private Slider _replaySlider;
        private bool _isReplay;
        private bool _offersHints;
        private bool _primaryEndsTurn;
        private bool _primaryReady;
        private MatchHudModel _lastModel;

        /// <summary>True when the layout leaves no room beside the board for the doubling cube.</summary>
        public bool IsCubeOnBar => _layout != ScreenLayout.Standard;

        /// <summary>The part of the screen reserved for the board, in pixels.</summary>
        public Rect GetBoardScreenRect()
        {
            var corners = new Vector3[4];
            _boardArea.GetWorldCorners(corners);
            return new Rect(corners[0].x, corners[0].y, corners[2].x - corners[0].x, corners[2].y - corners[0].y);
        }

        // ------------------------------------------------------------------
        // Construction
        // ------------------------------------------------------------------

        private void BuildMatchHUD()
        {
            _matchHudRoot = new GameObject("MatchHUD");
            _matchHudRoot.transform.SetParent(_canvas.transform, false);
            StretchFull(_matchHudRoot.AddComponent<RectTransform>());

            _safeRoot = CreateRect(_matchHudRoot.transform, "SafeArea");
            _boardArea = CreateRect(_safeRoot, "BoardArea");

            _whiteCard = BuildPlayerCard("WhitePlayerCard", Palette.CheckerLight, Palette.ButtonDark);
            _blackCard = BuildPlayerCard("BlackPlayerCard", Palette.CheckerDark, Palette.TextMuted);

            _turnPill = CreateRoundedBox(_safeRoot, "TurnPill", Vector2.zero, Vector2.one, Palette.PanelCard, Palette.Accent, 1.8f, true);
            _turnBannerText = CreateStretchedText(_turnPill, "TurnBanner", 18, Palette.AccentBright);
            // Long names have to fit too.
            ShrinkToFit(_turnBannerText, 11);

            BuildSearchBar();
            _toastPanel = CreateRoundedBox(_safeRoot, "Toast", Vector2.zero, Vector2.one, Palette.PanelCard, Palette.Accent, 1.5f, true);
            _toastText = CreateStretchedText(_toastPanel, "ToastText", 17, Palette.HighlightSelect);
            ShrinkToFit(_toastText, 11);
            _toastPanel.gameObject.SetActive(false);

            _actionDock = CreateRoundedBox(_safeRoot, "ActionDock", Vector2.zero, Vector2.one, Palette.PanelBg, Palette.Accent, 1.6f, true);
            _undoButton = CreateButton(_actionDock, "BtnUndo", "", Vector2.zero, Vector2.one,
                Palette.ButtonMid, Palette.TextCream, 18, HandleLeftClicked, outlineColor: Palette.ButtonLight);
            _primaryButton = CreateButton(_actionDock, "BtnPrimary", "ROLL DICE", Vector2.zero, Vector2.one,
                Palette.Accent, Palette.PanelCard, 20, HandlePrimaryClicked, outlineColor: Palette.AccentBright);
            _primaryButtonLabel = _primaryButton.GetComponentInChildren<Text>();
            _doubleButton = CreateButton(_actionDock, "BtnDouble", "", Vector2.zero, Vector2.one,
                Palette.ButtonLight, Palette.AccentBright, 18, HandleRightClicked, outlineColor: Palette.Accent);

            _hintButton = CreateButton(_actionDock, "BtnHint", "HINT", Vector2.zero, Vector2.one,
                Palette.ButtonMid, Palette.HighlightValid, 18, () => OnHintClicked?.Invoke(), outlineColor: Palette.ButtonLight);

            _hintButtonLabel = _hintButton.GetComponentInChildren<Text>();
            _undoButtonLabel = _undoButton.GetComponentInChildren<Text>();
            _doubleButtonLabel = _doubleButton.GetComponentInChildren<Text>();

            _replaySlider = CreateSlider(_safeRoot, "ReplaySlider", Vector2.zero, Vector2.one, v => OnReplaySeek?.Invoke(Mathf.RoundToInt(v)));
            _replaySlider.wholeNumbers = true;
            // The arrow keys step through the replay; they shouldn't move the slider as well.
            _replaySlider.navigation = new Navigation { mode = Navigation.Mode.None };
            _replaySlider.gameObject.SetActive(false);

            _menuButton = CreateButton(_safeRoot, "BtnHudMenu", "MENU", Vector2.zero, Vector2.one,
                Palette.ButtonDark, Palette.TextCream, 17, ShowPauseMenu, outlineColor: Palette.ButtonLight);
        }

        private PlayerCard BuildPlayerCard(string name, PaletteColor checkerColor, PaletteColor rimColor)
        {
            RectTransform rect = CreateRoundedBox(_safeRoot, name, Vector2.zero, Vector2.one, Palette.PanelBg, Palette.ButtonMid, 1.2f, true);
            var left = new Vector2(0f, 0.5f);
            var right = new Vector2(1f, 0.5f);

            CreatePlayerBadgeCircle(rect, "Checker", checkerColor, rimColor, new Vector2(32f, 0f));
            var card = new PlayerCard
            {
                Rect = rect,
                Outline = rect.GetComponent<Outline>(),
                Name = CreateTextAnchored(rect, "Name", "", 17, FontStyle.Bold, Palette.TextCream,
                    left, right, left, new Vector2(60f, 13f), new Vector2(-60f - ScoreWidth, 28f), TextAnchor.MiddleLeft),
                Stats = CreateTextAnchored(rect, "Stats", "", 15, FontStyle.Normal, Palette.TextMuted,
                    left, left, left, new Vector2(60f, -12f), new Vector2(230f, 22f), TextAnchor.MiddleLeft),
                Score = CreateTextAnchored(rect, "Score", "", 25, FontStyle.Bold, Palette.AccentBright,
                    right, right, right, new Vector2(-20f, 0f), new Vector2(ScoreWidth - 20f, 40f), TextAnchor.MiddleRight),
                Clock = CreateTextAnchored(rect, "Clock", "", 23, FontStyle.Bold, Palette.TextMuted,
                    right, right, right, new Vector2(-20f, 0f), new Vector2(70f, 30f), TextAnchor.MiddleRight),
                FreeTime = CreateTextAnchored(rect, "FreeTime", "", 16, FontStyle.Bold, Palette.HighlightValid,
                    right, right, right, new Vector2(-90f, 0f), new Vector2(40f, 26f), TextAnchor.MiddleRight)
            };
            ShrinkToFit(card.Name, 11);
            return card;
        }

        private static RectTransform CreateRect(Transform parent, string name)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            StretchFull(rt);
            return rt;
        }

        private Text CreateStretchedText(RectTransform parent, string name, int fontSize, PaletteColor color)
        {
            Text text = CreateText(parent, name, "", fontSize, FontStyle.Bold, color, Vector2.zero, Vector2.zero, TextAnchor.MiddleCenter);
            StretchFull(text.rectTransform);
            text.rectTransform.offsetMin = new Vector2(12f, 2f);
            text.rectTransform.offsetMax = new Vector2(-12f, -2f);
            return text;
        }

        // ------------------------------------------------------------------
        // Layout
        // ------------------------------------------------------------------

        private void RefreshLayoutIfScreenChanged()
        {
            var screen = new Vector2(Screen.width, Screen.height);
            if (screen == _laidOutScreen && Screen.safeArea == _laidOutSafeArea) return;
            ApplyLayout();
        }

        private void ApplyLayout()
        {
            var screen = new Vector2(Screen.width, Screen.height);
            Rect safe = Screen.safeArea;
            if (safe.width < 1f || safe.height < 1f) return;
            _laidOutScreen = screen;
            _laidOutSafeArea = safe;

            float aspect = safe.width / safe.height;
            _layout = aspect < PortraitAspect ? ScreenLayout.Portrait
                    : aspect >= WideAspect ? ScreenLayout.Wide
                    : ScreenLayout.Standard;

            // Phones get a smaller reference size so text and buttons stay finger- and eye-sized.
            Vector2 reference = _layout == ScreenLayout.Portrait ? new Vector2(760f, 1340f)
                              : _layout == ScreenLayout.Wide ? new Vector2(1560f, 800f)
                              : new Vector2(1920f, 1080f);
            _canvas.GetComponent<CanvasScaler>().referenceResolution = reference;
            float scale = Mathf.Min(screen.x / reference.x, screen.y / reference.y);

            _safeRoot.anchorMin = new Vector2(safe.xMin / screen.x, safe.yMin / screen.y);
            _safeRoot.anchorMax = new Vector2(safe.xMax / screen.x, safe.yMax / screen.y);
            _safeRoot.offsetMin = _safeRoot.offsetMax = Vector2.zero;

            // The menu card has room to grow on a tall screen.
            _titleCard.localScale = Vector3.one * (_layout == ScreenLayout.Portrait ? 1.22f : 1f);

            Vector2 size = safe.size / scale;
            switch (_layout)
            {
                case ScreenLayout.Portrait: LayoutPortrait(size); break;
                case ScreenLayout.Wide: LayoutWide(); break;
                default: LayoutStandard(); break;
            }

            if (_isLesson) LayoutLesson(size);
            LayoutChat();
            if (_lastModel != null) UpdateTurnBanner(_lastModel);
        }

        private RectTransform TopCard => (_blackAtBottom ? _whiteCard : _blackCard).Rect;
        private RectTransform BottomCard => (_blackAtBottom ? _blackCard : _whiteCard).Rect;

        private void LayoutStandard()
        {
            Place(_whiteCard.Rect, 0f, 1f, 22f, -14f, 390f, 64f);
            Place(_blackCard.Rect, 1f, 1f, -148f, -14f, 390f, 64f);
            Place(_menuButton, 1f, 1f, -22f, -20f, 112f, 52f);
            Place(_turnPill, 0.5f, 1f, 0f, -20f, 560f, 52f);
            Place(_toastPanel, 0.5f, 1f, 0f, -84f, 640f, 40f);
            float dockWidth = _offersHints ? 800f : 660f;
            Place(_actionDock, 0.5f, 0f, 0f, 12f, dockWidth, 72f);
            LayoutDockAsRow(dockWidth, 52f, 290f);
            Place(_chatButton, 0.5f, 0f, (dockWidth + ChatButtonWidth) * 0.5f + 14f, 22f, ChatButtonWidth, 52f);
            Place(_chatBox, 1f, 0f, -22f, 96f, 356f, 340f);
            Place(_replaySlider, 1f, 0f, -34f, 28f, 490f, 40f);
            SetInsets(_boardArea, left: 12f, right: 12f, top: 132f, bottom: 94f);
        }

        /// <summary>Phone landscape: the board takes the full height, everything else goes in a column on the right.</summary>
        private void LayoutWide()
        {
            const float w = WideColumnWidth;
            Place(TopCard, 1f, 1f, -8f, -10f, w, 66f);
            float menuWidth = _offersChat ? w - 10f - ChatButtonWidth : w;
            Place(_menuButton, 1f, 1f, -8f, -88f, menuWidth, 50f);
            Place(_chatButton, 1f, 1f, -18f - menuWidth, -88f, ChatButtonWidth, 50f);
            // Over the turn and the notices, which leaves the board and the buttons free.
            _chatBox.anchorMin = new Vector2(1f, 0f);
            _chatBox.anchorMax = Vector2.one;
            _chatBox.offsetMin = new Vector2(-8f - w, 266f);
            _chatBox.offsetMax = new Vector2(-8f, -148f);
            Place(_turnPill, 1f, 1f, -8f, -150f, w, 72f);
            Place(_toastPanel, 1f, 1f, -8f, -234f, w, 72f);
            Place(_actionDock, 1f, 0f, -8f, 88f, w, 168f);
            Place(_primaryButton, 0.5f, 1f, 0f, -12f, w - 24f, 76f);
            float smallWidth = _offersHints ? (w - 44f) / 3f : (w - 34f) * 0.5f;
            Place(_undoButton, 0f, 0f, 12f, 12f, smallWidth, 60f);
            Place(_hintButton, 0.5f, 0f, 0f, 12f, smallWidth, 60f);
            Place(_doubleButton, 1f, 0f, -12f, 12f, smallWidth, 60f);
            Place(BottomCard, 1f, 0f, -8f, 10f, w, 66f);
            Place(_replaySlider, 1f, 0f, -24f, 268f, w - 32f, 48f);
            SetInsets(_boardArea, left: 6f, right: w + 20f, top: 6f, bottom: 6f);
        }

        private void LayoutPortrait(Vector2 safeSize)
        {
            const float margin = 12f;
            const float topUsed = 142f;
            float dockHeight = _isLesson ? PortraitLessonHeight : 104f;
            const float cardHeight = 68f;
            const float gap = 12f;
            float w = safeSize.x - 2f * margin;

            Place(_turnPill, 0f, 1f, margin, -12f, w - (_offersChat ? 144f + ChatButtonWidth : 132f), 56f);
            Place(_chatButton, 1f, 1f, -margin - 132f, -12f, ChatButtonWidth, 56f);
            Place(_menuButton, 1f, 1f, -margin, -12f, 120f, 56f);
            Place(_toastPanel, 0.5f, 1f, 0f, -80f, w, 52f);
            Place(_actionDock, 0.5f, 0f, 0f, 16f, w, dockHeight);
            LayoutDockAsRow(w, 76f, w * (_offersHints ? 0.36f : 0.42f));

            float bottomUsed = dockHeight + 16f + gap;
            Place(_replaySlider, 0.5f, 0f, 0f, bottomUsed, w - 40f, 48f);
            if (_isReplay) bottomUsed += 48f + gap;
            float available = safeSize.y - topUsed - bottomUsed;
            float boardHeight = Mathf.Min(safeSize.x * 0.60f, available - 2f * (cardHeight + gap));
            float centerY = (bottomUsed - topUsed) * 0.5f;
            Place(_boardArea, 0.5f, 0.5f, 0f, centerY, safeSize.x - 4f, boardHeight);

            float cardOffset = (boardHeight + cardHeight) * 0.5f + gap;
            Place(TopCard, 0.5f, 0.5f, 0f, centerY + cardOffset, w, cardHeight);
            Place(BottomCard, 0.5f, 0.5f, 0f, centerY - cardOffset, w, cardHeight);

            // Between the lower card and the buttons, so that the board stays free.
            float cardBottom = safeSize.y * 0.5f + centerY - cardOffset - cardHeight * 0.5f;
            Place(_chatBox, 0.5f, 0f, 0f, bottomUsed, w, Mathf.Clamp(cardBottom - gap - bottomUsed, 260f, 460f));
        }

        private void LayoutDockAsRow(float width, float height, float primaryWidth)
        {
            const float pad = 12f;
            int others = _offersHints ? 3 : 2;
            float sideWidth = (width - primaryWidth - (others + 2) * pad) / others;
            float x = pad;
            Place(_undoButton, 0f, 0.5f, x, 0f, sideWidth, height);
            x += sideWidth + pad;
            if (_offersHints)
            {
                Place(_hintButton, 0f, 0.5f, x, 0f, sideWidth, height);
                x += sideWidth + pad;
            }
            Place(_primaryButton, 0f, 0.5f, x, 0f, primaryWidth, height);
            Place(_doubleButton, 1f, 0.5f, -pad, 0f, sideWidth, height);
        }

        private static void Place(Component target, float anchorX, float anchorY, float x, float y, float width, float height)
        {
            var rt = (RectTransform)target.transform;
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(anchorX, anchorY);
            rt.anchoredPosition = new Vector2(x, y);
            rt.sizeDelta = new Vector2(width, height);
        }

        private static void SetInsets(RectTransform rt, float left, float right, float top, float bottom)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.offsetMin = new Vector2(left, bottom);
            rt.offsetMax = new Vector2(-right, -top);
        }

        // ------------------------------------------------------------------
        // Content
        // ------------------------------------------------------------------

        public void UpdateMatchHUD(MatchHudModel model)
        {
            BuildUIIfNeeded();
            _lastModel = model;
            BoardState state = model.State;

            bool isReplay = model.Replay != null;
            bool isLesson = model.Lesson != null;
            if (_blackAtBottom != model.BlackAtBottom || _isReplay != isReplay || _offersHints != model.OffersHints || _isLesson != isLesson || _offersChat != model.IsOnline)
            {
                _isLesson = isLesson;
                _offersChat = model.IsOnline;
                _offersHints = model.OffersHints;
                _blackAtBottom = model.BlackAtBottom;
                _isReplay = isReplay;
                ApplyLayout();
            }

            UpdatePlayerCard(_whiteCard, PlayerColor.White, model.WhiteFullName, model);
            UpdatePlayerCard(_blackCard, PlayerColor.Black, model.BlackFullName, model);
            UpdateTurnBanner(model);

            UpdateLessonPanel(model.Lesson);
            _replaySlider.gameObject.SetActive(isReplay);
            _hintButton.gameObject.SetActive(model.OffersHints);
            _hintButtonLabel.text = isReplay ? "REVIEW" : "HINT";
            _undoButtonLabel.text = isReplay ? "BACK" : "UNDO";
            _doubleButtonLabel.text = isReplay ? "NEXT" : "DOUBLE";
            if (isReplay)
            {
                _undoButton.gameObject.SetActive(true);
                _doubleButton.gameObject.SetActive(true);
                UpdateReplayControls(model.Replay);
                return;
            }

            _undoButton.gameObject.SetActive(!model.IsWatching);
            _doubleButton.gameObject.SetActive(!model.IsWatching);
            bool canRoll = model.IsLocalTurn && state.Phase == TurnPhase.WaitingForRoll;
            _primaryEndsTurn = model.IsLocalTurn && model.CanEndTurn;
            _primaryReady = canRoll || _primaryEndsTurn;
            _primaryButtonLabel.text = canRoll ? "ROLL DICE"
                                     : _primaryEndsTurn ? "END TURN"
                                     : state.Phase == TurnPhase.GameOver ? "GAME OVER"
                                     : model.IsWatching ? "WATCHING"
                                     : model.IsLocalTurn ? "YOUR MOVE"
                                     : "WAITING...";
            _primaryButton.interactable = _primaryReady;
            _primaryButton.image.Paint(_primaryEndsTurn ? Palette.ButtonGo
                                       : _primaryReady ? Palette.Accent
                                       : Palette.ButtonDark);
            // When idle this button is a status line, so its text has to stay readable.
            _primaryButtonLabel.Paint(canRoll ? Palette.PanelCard : Palette.TextCream);
            SetButtonInteractable(_undoButton, model.IsLocalTurn && model.CanUndo);
            SetButtonInteractable(_doubleButton, model.IsLocalTurn && model.CanDouble);
            SetButtonInteractable(_hintButton, model.CanHint);
        }

        private void UpdateReplayControls(ReplayHudModel replay)
        {
            // Set the value first as well: shrinking the range below it would count as the viewer moving the slider.
            _replaySlider.SetValueWithoutNotify(replay.Stop);
            _replaySlider.maxValue = replay.LastStop;
            _replaySlider.SetValueWithoutNotify(replay.Stop);

            _primaryReady = false; // Nothing here needs to ask for attention.
            _primaryButtonLabel.text = replay.IsPlaying ? "PAUSE" : replay.Stop == replay.LastStop ? "PLAY AGAIN" : "PLAY";
            _primaryButtonLabel.Paint(Palette.PanelCard);
            _primaryButton.interactable = true;
            _primaryButton.image.Paint(Palette.Accent);
            SetButtonInteractable(_hintButton, replay.CanReview);
            SetButtonInteractable(_undoButton, replay.Stop > 0);
            SetButtonInteractable(_doubleButton, replay.Stop < replay.LastStop);
        }

        private static void UpdatePlayerCard(PlayerCard card, PlayerColor color, string name, MatchHudModel model)
        {
            BoardState state = model.State;
            int pips = state.GetPipCount(color);
            int lead = state.GetPipCount(color.Opponent()) - pips;

            string stats = $"Pips {pips}";
            bool roomForLead = state.GetOffCount(color) == 0 && state.GetBarCount(color) == 0;
            if (lead > 0 && roomForLead) stats += $" (ahead by {lead})";
            if (state.GetOffCount(color) > 0) stats += $"  ·  Off {state.GetOffCount(color)}";
            if (state.GetBarCount(color) > 0) stats += $"  ·  Bar {state.GetBarCount(color)}";

            card.Name.text = name.ToUpperInvariant();
            card.Stats.text = stats;
            card.Score.text = model.Match.Length > 1 ? $"{model.Match.GetScore(color)} / {model.Match.Length}" : "";

            bool active = state.CurrentTurn == color && state.Phase != TurnPhase.GameOver;
            card.Outline.Paint(active ? Palette.HighlightSelect : Palette.ButtonMid);
            card.Outline.effectDistance = active ? new Vector2(3f, -3f) : new Vector2(1.2f, -1.2f);
        }

        /// <summary>Shows the time both players have left. Call it all the time, with null in a match without a clock.</summary>
        public void ShowClock(MatchClock clock, float now)
        {
            ShowClock(_whiteCard, PlayerColor.White, clock, now);
            ShowClock(_blackCard, PlayerColor.Black, clock, now);

            float? nextGame = clock?.NextGameIn(now);
            if (nextGame.HasValue && _gameOverModal.activeSelf && !_lastModel.IsWatching)
            {
                _continueButtonLabel.text = $"NEXT GAME  ·  {MatchClock.WholeSeconds(nextGame.Value)}";
            }
        }

        private void ShowClock(PlayerCard card, PlayerColor color, MatchClock clock, float now)
        {
            int bank = clock == null ? -1 : MatchClock.WholeSeconds(clock.BankOf(color, now));
            int free = clock == null ? -1 : MatchClock.WholeSeconds(clock.FreeOf(color, now));

            // Quiet until the player's own time runs, and red when little of it is left.
            bool isRunning = clock != null && clock.Running == color;
            card.Clock.Paint(isRunning && clock.IsShort(now) ? Palette.HighlightDanger
                             : isRunning && free == 0 ? Palette.HighlightSelect
                             : Palette.TextMuted);
            if (bank == card.ShownClock && free == card.ShownFreeTime) return;

            card.ShownClock = bank;
            card.ShownFreeTime = free;
            card.Clock.text = clock == null ? "" : MatchClock.Format(bank);
            card.FreeTime.text = free > 0 ? $"+{free}" : "";

            // The score makes room for the clock below it, if there is one.
            bool hasBoth = clock != null && _lastModel != null && _lastModel.Match.Length > 1;
            card.Score.rectTransform.anchoredPosition = new Vector2(-20f, hasBoth ? 15f : 0f);
            card.Score.fontSize = hasBoth ? 18 : 25;
            card.Clock.rectTransform.anchoredPosition = new Vector2(-20f, hasBoth ? -12f : 0f);
            card.FreeTime.rectTransform.anchoredPosition = new Vector2(-90f, hasBoth ? -12f : 0f);
        }

        private void UpdateTurnBanner(MatchHudModel model)
        {
            if (model.Lesson != null)
            {
                _turnBannerText.text = DescribeLessonStep(model.Lesson);
                return;
            }

            BoardState state = model.State;
            string name = state.CurrentTurn == PlayerColor.White ? model.WhiteName : model.BlackName;
            string turn = _isReplay ? $"REPLAY {model.Replay.Stop} / {model.Replay.LastStop}"
                        : state.Phase == TurnPhase.GameOver ? "GAME OVER"
                        : name == "You" ? "YOUR TURN"
                        : $"{name.ToUpperInvariant()}'S TURN";

            string details = model.Match.Length > 1 ? $"GAME {model.Match.GameNumber}  ·  " : "";
            details += model.Match.IsCrawfordGame ? "CRAWFORD"
                     : !state.CubeEnabled ? "NO CUBE"
                     : $"CUBE {state.DoublingCube}×";

            if (model.WatcherCount > 0) details += $"  ·  {model.WatcherCount}{(model.IsWatching ? " MORE" : "")} WATCHING";

            string separator = _layout == ScreenLayout.Wide ? "\n" : "  ·  ";
            _turnBannerText.text = turn + separator + details;
        }

        public void SetWatcherCount(int count)
        {
            if (_lastModel == null) return;
            _lastModel.WatcherCount = count;
            UpdateTurnBanner(_lastModel);
        }

        private void HandlePrimaryClicked()
        {
            if (_isReplay) OnReplayPlayPause?.Invoke();
            else if (_primaryEndsTurn) OnEndTurnClicked?.Invoke();
            else OnRollClicked?.Invoke();
        }

        private void HandleLeftClicked()
        {
            if (_isReplay) OnReplayStep?.Invoke(-1);
            else OnUndoClicked?.Invoke();
        }

        private void HandleRightClicked()
        {
            if (_isReplay) OnReplayStep?.Invoke(1);
            else OnDoubleClicked?.Invoke();
        }

        public void ShowToast(string message, float duration = 2.6f)
        {
            BuildUIIfNeeded();
            _toastText.text = message;
            _toastPanel.gameObject.SetActive(true);
            _toastTimer = duration;
        }

        public void HideToast()
        {
            _toastTimer = 0f;
        }

        /// <summary>Shows a message that stays until it is replaced or cleared with null. Toasts briefly cover it.</summary>
        public void SetNotice(string message)
        {
            _notice = message;
        }

        /// <summary>A clicked control stays selected, and then Enter and the arrow keys would act on it as well as on the game.</summary>
        private static void ReleaseClickedControl()
        {
            EventSystem events = EventSystem.current;
            GameObject selected = events != null ? events.currentSelectedGameObject : null;
            if (selected != null && selected.GetComponent<InputField>() == null) events.SetSelectedGameObject(null);
        }

        private void UpdateMatchView()
        {
            RefreshLayoutIfScreenChanged();
            UpdateChat();
            UpdateSearchBar();

            ReleaseClickedControl();

            if (_toastTimer > 0f)
            {
                _toastTimer -= Time.unscaledDeltaTime;
            }
            else
            {
                bool hasNotice = !string.IsNullOrEmpty(_notice);
                _toastPanel.gameObject.SetActive(hasNotice);
                if (hasNotice) _toastText.text = _notice;
            }

            // The one thing left to do gently asks for attention.
            float pulse = _primaryReady ? 1f + 0.025f * Mathf.Sin(Time.unscaledTime * 4f) : 1f;
            _primaryButton.transform.localScale = new Vector3(pulse, pulse, 1f);
        }

        // ------------------------------------------------------------------
        // Pause Menu & Confirmation
        // ------------------------------------------------------------------

        private static readonly Vector2 PauseCardSize = new Vector2(480f, 410f);
        private const float PauseRowHeight = 72f;

        private GameObject _pauseModal;
        private Button _backToGameButton;
        private Button _pauseSettingsButton;
        private Button _shareWatchButton;
        private Button _checkDiceButton;
        private Button _resignButton;
        private Button _leaveButton;
        private Button _pauseHistoryButton;
        private Button _pauseHomeButton;
        private Button _endMatchButton;
        private RectTransform _pauseCard;
        private RectTransform _pauseRows;
        private GameObject _confirmModal;
        private Text _confirmTitle;
        private Text _confirmBody;
        private Text _confirmButtonLabel;
        private Button _confirmButton;
        private Text _cancelButtonLabel;
        private Action _confirmAction;
        private Action _cancelAction;

        public event Action OnCheckDiceClicked;
        public event Action OnResignRequested;
        public event Action OnLeaveMatchRequested;
        public event Action OnEndMatchRequested;
        public event Action OnShareWatchLinkClicked;

        private void BuildPauseMenu()
        {
            _pauseModal = CreateFullscreenDimmer("PauseModal", Palette.ScrimDark);
            _pauseCard = CreateRoundedCard(_pauseModal.transform, "PauseCard", PauseCardSize, Palette.PanelCard, Palette.Accent, 2.2f);
            RectTransform card = _pauseRows = CreateGroup(_pauseCard, "Rows");
            CreateText(card, "PauseTitle", "MENU", 30, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 172f), new Vector2(420f, 44f), TextAnchor.MiddleCenter);
            CreateDivider(card, "PauseDivider", new Vector2(0f, 138f), 380f);

            var size = new Vector2(380f, 58f);
            _backToGameButton = CreateButton(card, "BtnResume", "RESUME", new Vector2(0f, 86f), size,
                Palette.Accent, Palette.PanelCard, 20, HidePauseMenu, outlineColor: Palette.AccentBright);
            _pauseSettingsButton = CreateButton(card, "BtnPauseSettings", "SETTINGS", new Vector2(0f, 14f), size,
                Palette.ButtonLight, Palette.TextCream, 19, () => { HidePauseMenu(); OnOpenSettingsClicked?.Invoke(); }, outlineColor: Palette.Accent);
            _shareWatchButton = CreateButton(card, "BtnShareWatch", "SHARE WATCH LINK", Vector2.zero, size,
                Palette.ButtonGo, Palette.TextCream, 19, () => { HidePauseMenu(); OnShareWatchLinkClicked?.Invoke(); }, outlineColor: Palette.ButtonGoEdge);
            _checkDiceButton = CreateButton(card, "BtnCheckDice", "CHECK THESE DICE", Vector2.zero, size,
                Palette.ButtonGo, Palette.TextCream, 19, () => { HidePauseMenu(); OnCheckDiceClicked?.Invoke(); }, outlineColor: Palette.ButtonGoEdge);
            _resignButton = CreateButton(card, "BtnResign", "RESIGN GAME", new Vector2(0f, -58f), size,
                Palette.ButtonDanger, Palette.TextCream, 19, () => { HidePauseMenu(); OnResignRequested?.Invoke(); }, outlineColor: Palette.HighlightDanger);
            _pauseHistoryButton = CreateButton(card, "BtnPauseHistory", "PAST GAMES", Vector2.zero, size,
                Palette.ButtonLight, Palette.TextCream, 19, () => { HidePauseMenu(); OnOpenHistoryClicked?.Invoke(); }, outlineColor: Palette.Accent);
            _pauseHomeButton = CreateButton(card, "BtnPauseHome", "HOME PAGE", Vector2.zero, size,
                Palette.ButtonDark, Palette.TextCream, 19, () => { HidePauseMenu(); OnHomePageClicked?.Invoke(); }, outlineColor: Palette.ButtonLight);
            _leaveButton = CreateButton(card, "BtnLeaveMatch", "MAIN MENU", new Vector2(0f, -130f), size,
                Palette.ButtonDark, Palette.TextCream, 19, () => { HidePauseMenu(); OnLeaveMatchRequested?.Invoke(); }, outlineColor: Palette.ButtonLight);
            _endMatchButton = CreateButton(card, "BtnEndMatch", "GIVE UP MATCH", new Vector2(0f, -202f), size,
                Palette.ButtonDanger, Palette.TextCream, 19, () => { HidePauseMenu(); OnEndMatchRequested?.Invoke(); }, outlineColor: Palette.HighlightDanger);
            _pauseModal.SetActive(false);
        }

        private void BuildConfirmModal()
        {
            _confirmModal = CreateFullscreenDimmer("ConfirmModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_confirmModal.transform, "ConfirmCard", new Vector2(560f, 300f), Palette.PanelCard, Palette.Accent, 2.2f);
            _confirmTitle = CreateText(card, "ConfirmTitle", "", 28, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 98f), new Vector2(500f, 42f), TextAnchor.MiddleCenter);
            _confirmBody = CreateText(card, "ConfirmBody", "", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 18f), new Vector2(480f, 90f), TextAnchor.MiddleCenter);
            ShrinkToFit(_confirmBody, 13);

            Button cancel = CreateButton(card, "BtnCancel", "CANCEL", new Vector2(-125f, -86f), new Vector2(230f, 56f),
                Palette.ButtonMid, Palette.TextCream, 19, () =>
                {
                    Action action = _cancelAction;
                    HideConfirm();
                    action?.Invoke();
                }, outlineColor: Palette.ButtonLight);
            _cancelButtonLabel = cancel.GetComponentInChildren<Text>();
            Button confirm = CreateButton(card, "BtnConfirm", "", new Vector2(125f, -86f), new Vector2(230f, 56f),
                Palette.ButtonDanger, Palette.TextCream, 19, () =>
                {
                    Action action = _confirmAction;
                    HideConfirm();
                    action?.Invoke();
                }, outlineColor: Palette.HighlightDanger);
            _confirmButtonLabel = confirm.GetComponentInChildren<Text>();
            _confirmButton = confirm;
            _confirmModal.SetActive(false);
        }

        // ------------------------------------------------------------------
        // Connection Problems
        // ------------------------------------------------------------------

        private GameObject _connectionModal;
        private Text _connectionTitle;
        private Text _connectionBody;
        private Text _connectionButtonLabel;

        /// <summary>Raised by the connection dialog's only button.</summary>
        public event Action OnConnectionDialogDismissed;

        private void BuildConnectionModal()
        {
            _connectionModal = CreateFullscreenDimmer("ConnectionModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_connectionModal.transform, "ConnectionCard", new Vector2(560f, 300f), Palette.PanelCard, Palette.Accent, 2.2f);
            _connectionTitle = CreateText(card, "ConnectionTitle", "", 28, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 98f), new Vector2(500f, 42f), TextAnchor.MiddleCenter);
            _connectionBody = CreateText(card, "ConnectionBody", "", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 18f), new Vector2(480f, 90f), TextAnchor.MiddleCenter);
            Button button = CreateButton(card, "BtnConnection", "", new Vector2(0f, -86f), new Vector2(300f, 56f),
                Palette.ButtonLight, Palette.TextCream, 19, () => OnConnectionDialogDismissed?.Invoke(), outlineColor: Palette.Accent);
            _connectionButtonLabel = button.GetComponentInChildren<Text>();
            _connectionModal.SetActive(false);
        }

        public void ShowConnectionDialog(string title, string body, string buttonLabel)
        {
            _connectionTitle.text = title;
            _connectionBody.text = body;
            _connectionButtonLabel.text = buttonLabel;
            // It matters more than anything else that may be open, such as the result of a game.
            _connectionModal.transform.SetAsLastSibling();
            _connectionModal.SetActive(true);
        }

        public void HideConnectionDialog()
        {
            _connectionModal.SetActive(false);
        }

        private Button[] PauseRows => new[] { _backToGameButton, _checkDiceButton, _pauseSettingsButton, _shareWatchButton, _resignButton, _leaveButton, _endMatchButton };

        private Button[] BrowserPauseRows => new[]
        {
            _backToGameButton, _checkDiceButton, _leaveButton, _pauseHistoryButton, _pauseSettingsButton, _shareWatchButton, _resignButton, _pauseHomeButton, _endMatchButton
        };

        public void ShowPauseMenu()
        {
            // There's nothing to resign in a replay or a lesson, or while watching others.
            bool isWatching = _lastModel.IsWatching;
            _shareWatchButton.gameObject.SetActive(_lastModel.IsOnline || isWatching);
            _checkDiceButton.gameObject.SetActive(_isReplay && _lastModel.Replay.HasDiceProof);
            _resignButton.gameObject.SetActive(!_isReplay && !_isLesson && !isWatching);
            _endMatchButton.gameObject.SetActive(_lastModel.IsOnline);
            _leaveButton.GetComponentInChildren<Text>().text = _isReplay ? "LEAVE REPLAY"
                : _isLesson ? _lastModel.Lesson.LeaveLabel
                : isWatching ? "STOP WATCHING"
                : WebPage.HasHomePage ? "NEW GAME"
                : "MAIN MENU";
            _pauseHistoryButton.gameObject.SetActive(WebPage.HasHomePage && !_isReplay && !_isLesson && !isWatching);
            _pauseHomeButton.gameObject.SetActive(WebPage.HasHomePage);

            int row = 0;
            foreach (Button button in WebPage.HasHomePage ? BrowserPauseRows : PauseRows)
            {
                if (button.gameObject.activeSelf) ((RectTransform)button.transform).anchoredPosition = new Vector2(0f, 86f - PauseRowHeight * row++);
            }

            // The card grows with its rows, and stays in the middle.
            float extra = PauseRowHeight * Mathf.Max(0, row - 4);
            _pauseCard.sizeDelta = PauseCardSize + new Vector2(0f, extra);
            _pauseRows.anchoredPosition = new Vector2(0f, extra * 0.5f);
            _pauseModal.SetActive(true);
        }

        public void HidePauseMenu()
        {
            _pauseModal.SetActive(false);
        }

        /// <summary>Asks before doing something that can't be taken back.</summary>
        public void ShowConfirm(string title, string body, string confirmLabel, Action onConfirm)
        {
            ShowQuestion(title, body, confirmLabel, onConfirm, "CANCEL", null);
            StyleConfirmButton(Palette.ButtonDanger, Palette.HighlightDanger);
        }

        private void StyleConfirmButton(PaletteColor face, PaletteColor outline)
        {
            _confirmButton.GetComponent<Image>().Paint(face);
            _confirmButton.GetComponent<Outline>().Paint(outline);
        }

        /// <summary>Offers two choices that are both fine.</summary>
        public void ShowQuestion(string title, string body, string confirmLabel, Action onConfirm, string cancelLabel, Action onCancel)
        {
            StyleConfirmButton(Palette.ButtonGo, Palette.ButtonGoEdge);
            _cancelButtonLabel.text = cancelLabel;
            _cancelAction = onCancel;
            _confirmTitle.text = title;
            _confirmBody.text = body;
            _confirmButtonLabel.text = confirmLabel;
            _confirmAction = onConfirm;
            _confirmModal.transform.SetAsLastSibling();
            _confirmModal.SetActive(true);
        }

        public void HideConfirm()
        {
            _confirmAction = null;
            _cancelAction = null;
            _confirmModal.SetActive(false);
        }
    }
}
