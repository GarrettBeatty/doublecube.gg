using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;
using DoubleCube.Engine;

namespace DoubleCube.UI
{
    /// <summary>One decision in the review's summary.</summary>
    public sealed class ReviewRowModel
    {
        public string Title;
        public string Details;
        public Verdict Verdict;
        public int Stop;
    }

    /// <summary>What the review's summary says above the decisions.</summary>
    public sealed class ReviewSummaryModel
    {
        /// <summary>One score, or two when both sides were reviewed. The label says whose.</summary>
        public string Score;
        public string ScoreLabel;

        /// <summary>What part the dice played, in words and then in numbers.</summary>
        public string Dice;
        public string DiceDetails;
        public string Decisions;

        /// <summary>How the score is developing over several games. Both are empty when there's nothing to say.</summary>
        public string Trend = "";
        public IReadOnlyList<int> TrendScores = Array.Empty<int>();
    }

    /// <summary>
    /// The summary of a reviewed game: a score, what the dice did, and the few decisions most worth looking at.
    /// </summary>
    public partial class GameHUD
    {
        private const int MaxReviewRows = 4;
        private const float ReviewRowHeight = 98f;
        private const float ReviewCardHeight = 740f;

        /// <summary>How many games the small chart has room for.</summary>
        public const int MaxTrendBars = 12;
        private const float TrendBarHeight = 32f;

        public event Action OnReviewLastGameClicked;

        /// <summary>Asks to see the decision at a stop of the replay.</summary>
        public event Action<int> OnReviewRowClicked;

        private GameObject _reviewModal;
        private RectTransform _reviewCard;
        private RectTransform _reviewTopGroup;
        private RectTransform _reviewBottomGroup;
        private Text _reviewScore;
        private Text _reviewScoreLabel;
        private Text _reviewDice;
        private Text _reviewDecisions;
        private Text _reviewDiceDetails;
        private Text _reviewTrend;
        private readonly List<Image> _reviewTrendBars = new List<Image>();
        private Text _reviewHelp;
        private readonly List<HistoryRow> _reviewRows = new List<HistoryRow>();
        private IReadOnlyList<ReviewRowModel> _reviewModels;

        private void BuildReviewModal()
        {
            _reviewModal = CreateFullscreenDimmer("ReviewModal", Palette.ScrimDark);
            _reviewCard = CreateRoundedCard(_reviewModal.transform, "ReviewCard", new Vector2(720f, ReviewCardHeight), Palette.PanelCard, Palette.Accent, 2.2f);
            // These move together when there are fewer rows
            _reviewTopGroup = CreateGroup(_reviewCard, "TopGroup");
            _reviewBottomGroup = CreateGroup(_reviewCard, "BottomGroup");
            RectTransform card = _reviewTopGroup;
            CreateText(card, "ReviewTitle", "GAME REVIEW", 32, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 334f), new Vector2(640f, 46f), TextAnchor.MiddleCenter);
            _reviewScore = CreateText(card, "ReviewScore", "", 44, FontStyle.Bold, Palette.AccentBright,
                new Vector2(-250f, 270f), new Vector2(170f, 52f), TextAnchor.MiddleCenter);
            _reviewScoreLabel = CreateText(card, "ReviewScoreLabel", "", 13, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-250f, 236f), new Vector2(170f, 22f), TextAnchor.MiddleCenter);
            _reviewDice = CreateText(card, "ReviewDice", "", 20, FontStyle.Bold, Palette.TextCream,
                new Vector2(85f, 286f), new Vector2(490f, 28f), TextAnchor.MiddleLeft);
            _reviewDecisions = CreateText(card, "ReviewDecisions", "", 17, FontStyle.Normal, Palette.TextCream,
                new Vector2(85f, 259f), new Vector2(490f, 26f), TextAnchor.MiddleLeft);
            _reviewDiceDetails = CreateText(card, "ReviewDiceDetails", "", 15, FontStyle.Normal, Palette.TextMuted,
                new Vector2(85f, 234f), new Vector2(490f, 24f), TextAnchor.MiddleLeft);
            _reviewTrend = CreateText(card, "ReviewTrend", "", 16, FontStyle.Normal, Palette.TextCream,
                new Vector2(-85f, 202f), new Vector2(490f, 26f), TextAnchor.MiddleLeft);
            for (int i = 0; i < MaxTrendBars; i++)
            {
                // Plain rectangles: rounded corners would turn bars this thin into ovals.
                RectTransform bar = CreateGroup(card, $"TrendBar{i}");
                bar.pivot = new Vector2(0.5f, 0f);
                var image = bar.gameObject.AddComponent<Image>();
                image.raycastTarget = false;
                _reviewTrendBars.Add(image);
            }
            CreateDivider(card, "ReviewDivider", new Vector2(0f, 180f), 640f);

            for (int i = 0; i < MaxReviewRows; i++)
            {
                int row = i;
                Button button = CreateButton(card, $"BtnReviewRow{i}", "", new Vector2(0f, 122f - i * ReviewRowHeight), new Vector2(660f, 88f),
                    Palette.ButtonDark, Palette.TextCream, 19, () => OnReviewRowClicked?.Invoke(_reviewModels[row].Stop),
                    outlineColor: Palette.ButtonLight);
                _reviewRows.Add(new HistoryRow
                {
                    Button = button,
                    Title = CreateText(button.transform, "Title", "", 19, FontStyle.Bold, Palette.TextCream,
                        new Vector2(0f, 17f), new Vector2(620f, 28f), TextAnchor.MiddleLeft),
                    Details = CreateText(button.transform, "Details", "", 17, FontStyle.Normal, Palette.TextCream,
                        new Vector2(0f, -16f), new Vector2(620f, 28f), TextAnchor.MiddleLeft)
                });
            }

            _reviewHelp = CreateText(_reviewBottomGroup, "ReviewHelp", "", 16, FontStyle.Normal, Palette.TextMuted,
                new Vector2(0f, -238f), new Vector2(640f, 28f), TextAnchor.MiddleCenter);
            CreateButton(_reviewBottomGroup, "BtnCloseReview", "CLOSE", new Vector2(0f, -306f), new Vector2(260f, 54f),
                Palette.Accent, Palette.PanelCard, 20, HideReview, outlineColor: Palette.AccentBright);
            _reviewModal.SetActive(false);
        }

        /// <param name="rows">At most four.</param>
        public void ShowReview(ReviewSummaryModel summary, IReadOnlyList<ReviewRowModel> rows)
        {
            BuildUIIfNeeded();
            _reviewModels = rows;
            _reviewScore.text = summary.Score;
            _reviewScoreLabel.text = summary.ScoreLabel;
            _reviewDice.text = summary.Dice;
            _reviewDecisions.text = summary.Decisions;
            _reviewDiceDetails.text = summary.DiceDetails;
            _reviewTrend.text = summary.Trend;
            ShowTrendBars(summary.TrendScores);
            _reviewHelp.text = rows.Count > 0 ? "Choose one to see it on the board." : "";
            for (int i = 0; i < _reviewRows.Count; i++)
            {
                bool used = i < rows.Count;
                _reviewRows[i].Button.gameObject.SetActive(used);
                if (!used) continue;
                _reviewRows[i].Title.text = rows[i].Title;
                _reviewRows[i].Title.Paint(ColorOf(rows[i].Verdict));
                _reviewRows[i].Details.text = rows[i].Details;
            }

            float unused = (MaxReviewRows - rows.Count) * ReviewRowHeight;
            _reviewCard.sizeDelta = new Vector2(_reviewCard.sizeDelta.x, ReviewCardHeight - unused);
            _reviewTopGroup.anchoredPosition = new Vector2(0f, -unused * 0.5f);
            _reviewBottomGroup.anchoredPosition = new Vector2(0f, unused * 0.5f);
            _reviewModal.SetActive(true);
        }

        /// <param name="scores">Oldest first. The last one is this game's, or the latest game's.</param>
        private void ShowTrendBars(IReadOnlyList<int> scores)
        {
            for (int i = 0; i < _reviewTrendBars.Count; i++)
            {
                // Counted from the right, so that the latest game is always in the same place.
                int index = scores.Count - 1 - i;
                Image bar = _reviewTrendBars[i];
                bar.gameObject.SetActive(index >= 0);
                if (index < 0) continue;
                var rect = (RectTransform)bar.transform;
                rect.anchoredPosition = new Vector2(322f - i * 13f, 188f);
                rect.sizeDelta = new Vector2(9f, Mathf.Max(3f, TrendBarHeight * scores[index] / 100f));
                bar.Paint(i == 0 ? Palette.AccentBright : Palette.ButtonLight);
            }
        }

        public void HideReview()
        {
            _reviewModal.SetActive(false);
        }

        private static PaletteColor ColorOf(Verdict verdict)
        {
            return verdict == Verdict.Blunder ? Palette.HighlightDanger
                 : verdict == Verdict.Mistake ? Palette.HighlightSelect
                 : Palette.HighlightValid;
        }
    }
}
