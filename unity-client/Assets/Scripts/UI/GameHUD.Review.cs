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

    /// <summary>The summary of a reviewed game: the few decisions most worth looking at.</summary>
    public partial class GameHUD
    {
        private const int MaxReviewRows = 4;
        private const float ReviewRowHeight = 98f;
        private const float ReviewCardHeight = 700f;

        public event Action OnReviewLastGameClicked;

        /// <summary>Asks to see the decision at a stop of the replay.</summary>
        public event Action<int> OnReviewRowClicked;

        private GameObject _reviewModal;
        private RectTransform _reviewCard;
        private RectTransform _reviewTopGroup;
        private RectTransform _reviewBottomGroup;
        private Text _reviewSummary;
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
                new Vector2(0f, 302f), new Vector2(640f, 46f), TextAnchor.MiddleCenter);
            _reviewSummary = CreateText(card, "ReviewSummary", "", 19, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 256f), new Vector2(660f, 32f), TextAnchor.MiddleCenter);
            CreateDivider(card, "ReviewDivider", new Vector2(0f, 226f), 640f);

            for (int i = 0; i < MaxReviewRows; i++)
            {
                int row = i;
                Button button = CreateButton(card, $"BtnReviewRow{i}", "", new Vector2(0f, 168f - i * ReviewRowHeight), new Vector2(660f, 88f),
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
                new Vector2(0f, -226f), new Vector2(640f, 28f), TextAnchor.MiddleCenter);
            CreateButton(_reviewBottomGroup, "BtnCloseReview", "CLOSE", new Vector2(0f, -292f), new Vector2(260f, 54f),
                Palette.Accent, Palette.PanelCard, 20, HideReview, outlineColor: Palette.AccentBright);
            _reviewModal.SetActive(false);
        }

        /// <param name="rows">At most four.</param>
        public void ShowReview(string summary, IReadOnlyList<ReviewRowModel> rows)
        {
            BuildUIIfNeeded();
            _reviewModels = rows;
            _reviewSummary.text = summary;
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
