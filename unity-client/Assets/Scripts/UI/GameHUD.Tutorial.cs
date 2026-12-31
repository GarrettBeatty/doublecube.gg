using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;

namespace DoubleCube.UI
{
    public enum WelcomeAnswer
    {
        TeachMe,
        KnowsRules,
        Plays
    }

    /// <summary>The instructions shown under or beside the board during a lesson.</summary>
    public sealed class LessonHudModel
    {
        public string Title;
        public int Step;
        public int StepCount;
        public string Text;
        public string Feedback;
        public bool IsFeedbackPositive;
        public bool CanGoBack;
        public bool BackMeansRetry;
        public bool CanSkip;
        public bool CanShowMe;
        public string PrimaryLabel;
        public bool IsPrimaryReady;

        /// <summary>Two answers to choose from, which take the main button's place. Otherwise null.</summary>
        public string[] Answers;
    }

    /// <summary>One lesson in the list.</summary>
    public sealed class LessonRowModel
    {
        public string Title;
        public string Details;
        public string Status;
        public bool IsDone;
        public bool IsSuggested;
    }

    /// <summary>Everything the tutorial shows: the first question, the list of lessons, the instructions, and the end of a lesson.</summary>
    public partial class GameHUD
    {
        private const float PortraitLessonHeight = 292f;
        private const float StandardLessonHeight = 118f;
        private const float LessonPad = 14f;

        public event Action OnLearnClicked;
        public event Action<WelcomeAnswer> OnWelcomeAnswered;

        /// <summary>Passes the lesson's place in the list.</summary>
        public event Action<int> OnLessonClicked;
        public event Action OnLessonPrimaryClicked;
        public event Action<int> OnLessonAnswerClicked;
        public event Action OnLessonBackClicked;
        public event Action OnLessonSkipClicked;
        public event Action OnLessonShowMeClicked;

        /// <summary>The next lesson, or a first game when there are none left.</summary>
        public event Action OnNextLessonClicked;
        public event Action OnLessonAgainClicked;
        public event Action OnAllLessonsClicked;

        private bool _isLesson;

        private Button _learnButton;
        private Text _learnButtonLabel;
        private GameObject _welcomeCover;

        private RectTransform _lessonPanel;
        private Text _lessonText;
        private Text _lessonFeedback;
        private Button _lessonBack;
        private Text _lessonBackLabel;
        private Button _lessonShowMe;
        private Button _lessonSkip;
        private Button _lessonPrimary;
        private Text _lessonPrimaryLabel;
        private readonly Button[] _lessonAnswers = new Button[2];
        private Vector2 _lessonPanelSize;

        private sealed class LessonRow
        {
            public Button Button;
            public Outline Outline;
            public Text Title;
            public Text Details;
            public Text Status;
        }

        private GameObject _lessonListModal;
        private readonly List<LessonRow> _lessonRows = new List<LessonRow>();

        private GameObject _lessonDoneModal;
        private Text _lessonDoneTitle;
        private Text _lessonDoneBody;
        private Text _nextLessonLabel;

        private bool IsTutorialModalOpen => (_lessonListModal != null && _lessonListModal.activeSelf)
                                            || (_lessonDoneModal != null && _lessonDoneModal.activeSelf);

        private void BuildTutorialViews()
        {
            BuildWelcome();
            BuildLessonPanel();
            BuildLessonList();
            BuildLessonDone();
        }

        // ------------------------------------------------------------------
        // Title Screen
        // ------------------------------------------------------------------

        private void BuildLearnButton(Transform parent, Vector2 pos, Vector2 size)
        {
            _learnButton = CreateButton(parent, "BtnLearn", "Learn", pos, size,
                Palette.FeltEmerald, Palette.TextCream, 17, () => OnLearnClicked?.Invoke(), outlineColor: Palette.HighlightValid);
            _learnButtonLabel = _learnButton.GetComponentInChildren<Text>();
        }

        /// <summary>Lives on the title screen, so anything that leaves that screen also puts the question aside.</summary>
        private void BuildWelcome()
        {
            _welcomeCover = CreateFullscreenDimmer("Welcome", Palette.ScrimDark);
            _welcomeCover.transform.SetParent(_titlePanel.transform, false);
            RectTransform card = CreateRoundedCard(_welcomeCover.transform, "WelcomeCard", new Vector2(600f, 470f), Palette.PanelCard, Palette.BrassAccent, 2.2f);
            // The menu behind it would make the text hard to read
            card.GetComponent<Image>().color = Opaque(Palette.PanelCard);

            CreateText(card, "WelcomeTitle", "WELCOME!", 34, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 178f), new Vector2(540f, 48f), TextAnchor.MiddleCenter);
            CreateText(card, "WelcomeBody", "Have you played backgammon before?", 23, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 124f), new Vector2(540f, 40f), TextAnchor.MiddleCenter);
            CreateDivider(card, "WelcomeDivider", new Vector2(0f, 88f), 480f);

            var size = new Vector2(480f, 70f);
            CreateButton(card, "BtnWelcomeTeach", "NO, TEACH ME", new Vector2(0f, 28f), size,
                Palette.BrassAccent, Palette.PanelCard, 23, () => OnWelcomeAnswered?.Invoke(WelcomeAnswer.TeachMe), outlineColor: Palette.BrassBright);
            CreateButton(card, "BtnWelcomeRules", "I KNOW THE RULES  ·  FIRST GAME", new Vector2(0f, -58f), new Vector2(480f, 62f),
                Palette.FeltEmerald, Palette.TextCream, 19, () => OnWelcomeAnswered?.Invoke(WelcomeAnswer.KnowsRules), outlineColor: Palette.HighlightValid);
            CreateButton(card, "BtnWelcomePlays", "I PLAY ALREADY  ·  MAIN MENU", new Vector2(0f, -136f), new Vector2(480f, 62f),
                Palette.WalnutDark, Palette.TextCream, 19, () => OnWelcomeAnswered?.Invoke(WelcomeAnswer.Plays), outlineColor: Palette.WalnutLight);
            CreateText(card, "WelcomeHelp", "The lessons are always under Learn.", 16, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, -198f), new Vector2(540f, 28f), TextAnchor.MiddleCenter);
            _welcomeCover.SetActive(false);
        }

        /// <summary>Call after showing the title screen.</summary>
        /// <param name="askIfNew">Also ask whether the player knows the game.</param>
        public void ShowTutorialEntry(int lessonsDone, int lessonCount, bool askIfNew)
        {
            bool isAllDone = lessonsDone == lessonCount;
            _learnButtonLabel.text = lessonsDone > 0 && !isAllDone ? $"Learn {lessonsDone}/{lessonCount}" : "Learn";
            // It stands out until there's nothing new left in it.
            _learnButton.image.color = isAllDone ? Palette.WalnutDark : Palette.FeltEmerald;
            _learnButton.GetComponent<Outline>().effectColor = isAllDone ? Palette.WalnutLight : Palette.HighlightValid;
            _welcomeCover.SetActive(askIfNew);
        }

        public void HideWelcome()
        {
            _welcomeCover.SetActive(false);
        }

        // ------------------------------------------------------------------
        // List of Lessons
        // ------------------------------------------------------------------

        private void BuildLessonList()
        {
            const float rowHeight = 84f;
            int count = Lessons.All.Count;
            float height = 214f + count * rowHeight;
            float top = height * 0.5f;

            _lessonListModal = CreateFullscreenDimmer("LessonListModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_lessonListModal.transform, "LessonListCard", new Vector2(700f, height), Palette.PanelCard, Palette.BrassAccent, 2.2f);
            card.GetComponent<Image>().color = Opaque(Palette.PanelCard);
            CreateText(card, "LessonListTitle", "LEARN TO PLAY", 32, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, top - 46f), new Vector2(620f, 46f), TextAnchor.MiddleCenter);
            CreateDivider(card, "LessonListDivider", new Vector2(0f, top - 82f), 620f);

            for (int i = 0; i < count; i++)
            {
                int index = i;
                Button button = CreateButton(card, $"BtnLesson{i}", "", new Vector2(0f, top - 136f - i * rowHeight), new Vector2(640f, 74f),
                    Palette.WalnutDark, Palette.TextCream, 19, () => OnLessonClicked?.Invoke(index), outlineColor: Palette.WalnutLight);
                _lessonRows.Add(new LessonRow
                {
                    Button = button,
                    Outline = button.GetComponent<Outline>(),
                    Title = CreateText(button.transform, "Title", "", 21, FontStyle.Bold, Palette.TextCream,
                        new Vector2(-80f, 14f), new Vector2(440f, 30f), TextAnchor.MiddleLeft),
                    Details = CreateText(button.transform, "Details", "", 17, FontStyle.Normal, Palette.TextMuted,
                        new Vector2(-80f, -15f), new Vector2(440f, 26f), TextAnchor.MiddleLeft),
                    Status = CreateText(button.transform, "Status", "", 16, FontStyle.Bold, Palette.BrassBright,
                        new Vector2(220f, 0f), new Vector2(160f, 30f), TextAnchor.MiddleRight)
                });
            }

            CreateButton(card, "BtnCloseLessons", "CLOSE", new Vector2(0f, -top + 46f), new Vector2(260f, 54f),
                Palette.BrassAccent, Palette.PanelCard, 20, HideLessonList, outlineColor: Palette.BrassBright);
            _lessonListModal.SetActive(false);
        }

        public void ShowLessonList(IReadOnlyList<LessonRowModel> rows)
        {
            for (int i = 0; i < _lessonRows.Count; i++)
            {
                LessonRow row = _lessonRows[i];
                LessonRowModel model = rows[i];
                row.Title.text = model.Title;
                row.Details.text = model.Details;
                row.Status.text = model.Status;
                row.Status.color = model.IsDone ? Palette.HighlightValid : Palette.BrassBright;
                row.Button.image.color = model.IsSuggested ? Palette.FeltEmerald : Palette.WalnutDark;
                row.Details.color = model.IsSuggested ? Palette.TextCream : Palette.TextMuted;
                row.Outline.effectColor = model.IsSuggested ? Palette.HighlightValid : Palette.WalnutLight;
            }
            HideTutorialModals();
            _lessonListModal.SetActive(true);
        }

        private void HideLessonList()
        {
            _lessonListModal.SetActive(false);
        }

        private void HideTutorialModals()
        {
            _lessonListModal.SetActive(false);
            _lessonDoneModal.SetActive(false);
        }

        // ------------------------------------------------------------------
        // End of a Lesson
        // ------------------------------------------------------------------

        private void BuildLessonDone()
        {
            _lessonDoneModal = CreateFullscreenDimmer("LessonDoneModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_lessonDoneModal.transform, "LessonDoneCard", new Vector2(580f, 440f), Palette.PanelCard, Palette.BrassAccent, 2.5f);
            _lessonDoneTitle = CreateText(card, "LessonDoneTitle", "", 32, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 164f), new Vector2(540f, 46f), TextAnchor.MiddleCenter);
            _lessonDoneBody = CreateText(card, "LessonDoneBody", "", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 102f), new Vector2(500f, 60f), TextAnchor.MiddleCenter);
            CreateDivider(card, "LessonDoneDivider", new Vector2(0f, 60f), 460f);

            Button next = CreateButton(card, "BtnNextLesson", "", new Vector2(0f, 2f), new Vector2(440f, 66f),
                Palette.BrassAccent, Palette.PanelCard, 21, () => OnNextLessonClicked?.Invoke(), outlineColor: Palette.BrassBright);
            _nextLessonLabel = next.GetComponentInChildren<Text>();
            CreateButton(card, "BtnLessonAgain", "PLAY THIS AGAIN", new Vector2(0f, -78f), new Vector2(440f, 56f),
                Palette.WalnutLight, Palette.TextCream, 19, () => OnLessonAgainClicked?.Invoke(), outlineColor: Palette.BrassAccent);
            CreateButton(card, "BtnAllLessons", "ALL LESSONS", new Vector2(0f, -150f), new Vector2(440f, 56f),
                Palette.WalnutDark, Palette.TextCream, 19, () => OnAllLessonsClicked?.Invoke(), outlineColor: Palette.WalnutLight);
            _lessonDoneModal.SetActive(false);
        }

        /// <param name="nextTitle">The lesson to suggest, or null when all of them are done.</param>
        public void ShowLessonDone(string title, int lessonsDone, int lessonCount, string nextTitle)
        {
            bool isAllDone = nextTitle == null;
            _lessonDoneTitle.text = isAllDone ? "YOU KNOW BACKGAMMON!" : "LESSON COMPLETE";
            _lessonDoneBody.text = isAllDone
                ? "That was the last lesson. Try a game: Pip only learned the rules last week, too."
                : $"{title}  ·  {lessonsDone} of {lessonCount} lessons done";
            _nextLessonLabel.text = isAllDone ? "PLAY YOUR FIRST GAME" : $"NEXT: {nextTitle.ToUpperInvariant()}";
            _lessonDoneModal.SetActive(true);
        }

        // ------------------------------------------------------------------
        // Instructions
        // ------------------------------------------------------------------

        private void BuildLessonPanel()
        {
            _lessonPanel = CreateRoundedBox(_safeRoot, "LessonPanel", Vector2.zero, Vector2.one, Palette.PanelBg, Palette.BrassAccent, 1.6f, true);
            _lessonText = CreateText(_lessonPanel, "LessonText", "", 22, FontStyle.Bold, Palette.TextCream,
                Vector2.zero, Vector2.one, TextAnchor.UpperLeft);
            _lessonFeedback = CreateText(_lessonPanel, "LessonFeedback", "", 19, FontStyle.Normal, Palette.HighlightValid,
                Vector2.zero, Vector2.one, TextAnchor.UpperLeft);

            _lessonBack = CreateButton(_lessonPanel, "BtnLessonBack", "", Vector2.zero, Vector2.one,
                Palette.WalnutMid, Palette.TextCream, 18, () => OnLessonBackClicked?.Invoke(), outlineColor: Palette.WalnutLight);
            _lessonBackLabel = _lessonBack.GetComponentInChildren<Text>();
            _lessonSkip = CreateButton(_lessonPanel, "BtnLessonSkip", "SKIP", Vector2.zero, Vector2.one,
                Palette.WalnutMid, Palette.TextCream, 18, () => OnLessonSkipClicked?.Invoke(), outlineColor: Palette.WalnutLight);
            _lessonShowMe = CreateButton(_lessonPanel, "BtnLessonShowMe", "SHOW ME", Vector2.zero, Vector2.one,
                Palette.WalnutMid, Palette.HighlightValid, 18, () => OnLessonShowMeClicked?.Invoke(), outlineColor: Palette.WalnutLight);
            _lessonPrimary = CreateButton(_lessonPanel, "BtnLessonPrimary", "", Vector2.zero, Vector2.one,
                Palette.BrassAccent, Palette.PanelCard, 20, () => OnLessonPrimaryClicked?.Invoke(), outlineColor: Palette.BrassBright);
            _lessonPrimaryLabel = _lessonPrimary.GetComponentInChildren<Text>();
            for (int i = 0; i < _lessonAnswers.Length; i++)
            {
                int answer = i;
                _lessonAnswers[i] = CreateButton(_lessonPanel, $"BtnLessonAnswer{i}", "", Vector2.zero, Vector2.one,
                    Palette.WalnutLight, Palette.TextCream, 20, () => OnLessonAnswerClicked?.Invoke(answer), outlineColor: Palette.BrassAccent);
            }
            _lessonPanel.gameObject.SetActive(false);
        }

        private string DescribeLessonStep(LessonHudModel lesson)
        {
            string separator = _layout == ScreenLayout.Wide ? "\n" : "  ·  ";
            return $"{lesson.Title.ToUpperInvariant()}{separator}{lesson.Step} OF {lesson.StepCount}";
        }

        private void UpdateLessonPanel(LessonHudModel lesson)
        {
            _lessonPanel.gameObject.SetActive(lesson != null);
            _actionDock.gameObject.SetActive(lesson == null);
            if (lesson == null) return;

            _lessonText.text = lesson.Text;
            _lessonFeedback.text = lesson.Feedback ?? "";
            _lessonFeedback.color = lesson.IsFeedbackPositive ? Palette.HighlightValid : Palette.HighlightSelect;

            _lessonBackLabel.text = lesson.BackMeansRetry ? "RETRY" : "BACK";
            SetButtonInteractable(_lessonBack, lesson.CanGoBack);
            SetButtonInteractable(_lessonSkip, lesson.CanSkip);
            SetButtonInteractable(_lessonShowMe, lesson.CanShowMe);

            bool isChoice = lesson.Answers != null;
            _lessonPrimary.gameObject.SetActive(!isChoice);
            _lessonShowMe.gameObject.SetActive(!isChoice);
            for (int i = 0; i < _lessonAnswers.Length; i++)
            {
                _lessonAnswers[i].gameObject.SetActive(isChoice);
                if (isChoice) _lessonAnswers[i].GetComponentInChildren<Text>().text = lesson.Answers[i];
            }

            _lessonPrimaryLabel.text = lesson.PrimaryLabel;
            _lessonPrimary.interactable = lesson.IsPrimaryReady;
            _lessonPrimary.image.color = lesson.IsPrimaryReady ? Palette.BrassAccent : Palette.WalnutDark;
            _lessonPrimaryLabel.color = lesson.IsPrimaryReady ? Palette.PanelCard : Palette.TextCream;
            ArrangeLessonPanel();
        }

        /// <summary>Puts the instructions where the action buttons are in a game: below the board, or in the column beside it.</summary>
        private void LayoutLesson(Vector2 safeSize)
        {
            switch (_layout)
            {
                case ScreenLayout.Portrait:
                    _lessonPanelSize = new Vector2(safeSize.x - 24f, PortraitLessonHeight);
                    Place(_lessonPanel, 0.5f, 0f, 0f, 16f, _lessonPanelSize.x, _lessonPanelSize.y);
                    break;

                case ScreenLayout.Wide:
                    // Between the title above it and the player's card below
                    _lessonPanelSize = new Vector2(WideColumnWidth, safeSize.y - 234f - 88f);
                    Place(_lessonPanel, 1f, 1f, -8f, -234f, _lessonPanelSize.x, _lessonPanelSize.y);
                    break;

                default:
                    _lessonPanelSize = new Vector2(1560f, StandardLessonHeight);
                    Place(_lessonPanel, 0.5f, 0f, 0f, 12f, _lessonPanelSize.x, _lessonPanelSize.y);
                    SetInsets(_boardArea, left: 12f, right: 12f, top: 92f, bottom: StandardLessonHeight + 24f);
                    break;
            }
            ArrangeLessonPanel();
        }

        private void ArrangeLessonPanel()
        {
            const float gap = 10f;
            Vector2 size = _lessonPanelSize;
            bool isWide = _layout == ScreenLayout.Wide;
            bool isPortrait = _layout == ScreenLayout.Portrait;
            _lessonText.fontSize = isPortrait ? 27 : isWide ? 25 : 23;
            _lessonFeedback.fontSize = isPortrait ? 23 : isWide ? 21 : 19;

            // The small buttons come first, then the main one. Beside the board there's only room for two rows.
            float smallWidth = isWide ? (size.x - 2f * LessonPad - 2f * gap) / 3f : 116f;
            float height = isPortrait ? 72f : isWide ? 56f : 60f;
            float buttonsWidth = isPortrait ? size.x - 2f * LessonPad : isWide ? 0f : 600f;
            float left = isWide || isPortrait ? LessonPad : size.x - LessonPad - buttonsWidth;
            float bottom = isWide || isPortrait ? LessonPad : (size.y - height) * 0.5f;
            Place(_lessonBack, 0f, 0f, left, bottom, smallWidth, height);
            Place(_lessonSkip, 0f, 0f, left + smallWidth + gap, bottom, smallWidth, height);
            Place(_lessonShowMe, 0f, 0f, left + 2f * (smallWidth + gap), bottom, smallWidth, height);

            // Answers also use the space of the button they replace.
            bool isChoice = _lessonAnswers[0].gameObject.activeSelf;
            int before = isChoice ? 2 : 3;
            float mainLeft = isWide ? left : left + before * (smallWidth + gap);
            float mainWidth = isWide ? size.x - 2f * LessonPad : left + buttonsWidth - mainLeft;
            float mainBottom = isWide ? bottom + height + gap : bottom;
            float mainHeight = isWide ? 68f : height;
            Place(_lessonPrimary, 0f, 0f, mainLeft, mainBottom, mainWidth, mainHeight);
            float answerWidth = (mainWidth - gap) * 0.5f;
            Place(_lessonAnswers[0], 0f, 0f, mainLeft, mainBottom, answerWidth, mainHeight);
            Place(_lessonAnswers[1], 0f, 0f, mainLeft + answerWidth + gap, mainBottom, answerWidth, mainHeight);

            // The comment follows the instruction, however many lines that takes.
            float textWidth = isWide || isPortrait ? size.x - 2f * (LessonPad + 4f) : left - 2f * LessonPad - 10f;
            Place(_lessonText, 0f, 1f, LessonPad + 4f, -LessonPad, textWidth, 0f);
            float textHeight = _lessonText.preferredHeight;
            Place(_lessonText, 0f, 1f, LessonPad + 4f, -LessonPad, textWidth, textHeight);
            Place(_lessonFeedback, 0f, 1f, LessonPad + 4f, -LessonPad - textHeight - 8f, textWidth, 60f);
        }

        private static Color Opaque(Color color)
        {
            color.a = 1f;
            return color;
        }
    }
}
