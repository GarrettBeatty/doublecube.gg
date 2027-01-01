using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>The list of the player's online matches, and what the title screen says about being online.</summary>
    public partial class GameHUD
    {
        private const int MatchRowsPerPage = 4;

        /// <summary>A smaller number would only make the place look empty.</summary>
        private const int FewestPlayersToShow = 5;

        private const string TitleTagline = "Open-Source 2D Parlor Backgammon  ·  doublecube.gg";

        private class MatchRow
        {
            public Button Button;
            public Outline Outline;
            public Text Title;
            public Text Details;
            public Text Badge;
        }

        public event Action<OnlineMatch> OnMatchClicked;
        public event Action OnNewOnlineMatchClicked;

        private GameObject _matchList;
        private readonly List<MatchRow> _matchRows = new List<MatchRow>();
        private GameObject _matchPager;
        private Text _matchPageText;
        private Button _previousMatchesButton;
        private Button _nextMatchesButton;
        private Text _titleTagline;
        private IReadOnlyList<OnlineMatch> _onlineMatches = Array.Empty<OnlineMatch>();
        private int _matchPage;

        private int MatchPageCount => Mathf.Max(1, (_onlineMatches.Count + MatchRowsPerPage - 1) / MatchRowsPerPage);

        private void BuildMatchList(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "MatchList");
            _matchList = group.gameObject;

            for (int i = 0; i < MatchRowsPerPage; i++)
            {
                int row = i;
                Button button = CreateButton(group, $"BtnOnlineMatch{i}", "", new Vector2(0f, 206f - i * 77f), new Vector2(540f, 70f),
                    Palette.ButtonDark, Palette.TextCream, 19, () => OnMatchClicked?.Invoke(_onlineMatches[_matchPage * MatchRowsPerPage + row]),
                    outlineColor: Palette.ButtonLight);
                _matchRows.Add(new MatchRow
                {
                    Button = button,
                    Outline = button.GetComponent<Outline>(),
                    Title = CreateText(button.transform, "Title", "", 19, FontStyle.Bold, Palette.TextCream,
                        new Vector2(-60f, 13f), new Vector2(380f, 28f), TextAnchor.MiddleLeft),
                    Details = CreateText(button.transform, "Details", "", 15, FontStyle.Normal, Palette.TextMuted,
                        new Vector2(-60f, -14f), new Vector2(380f, 24f), TextAnchor.MiddleLeft),
                    Badge = CreateText(button.transform, "Badge", "", 15, FontStyle.Bold, Palette.TextMuted,
                        new Vector2(185f, 0f), new Vector2(130f, 28f), TextAnchor.MiddleRight)
                });
                ShrinkToFit(_matchRows[i].Title, 11);
                ShrinkToFit(_matchRows[i].Details, 10);
            }

            RectTransform pager = CreateGroup(group, "Pager");
            _matchPager = pager.gameObject;
            _previousMatchesButton = CreateButton(pager, "BtnPreviousMatches", "BACK", new Vector2(-200f, -95f), new Vector2(140f, 40f),
                Palette.ButtonMid, Palette.TextCream, 16, () => ShowMatchPage(_matchPage - 1), outlineColor: Palette.ButtonLight);
            _matchPageText = CreateText(pager, "MatchPage", "", 16, FontStyle.Normal, Palette.TextMuted,
                new Vector2(0f, -95f), new Vector2(200f, 28f), TextAnchor.MiddleCenter);
            _nextMatchesButton = CreateButton(pager, "BtnNextMatches", "MORE", new Vector2(200f, -95f), new Vector2(140f, 40f),
                Palette.ButtonMid, Palette.TextCream, 16, () => ShowMatchPage(_matchPage + 1), outlineColor: Palette.ButtonLight);

            CreateButton(group, "BtnNewOnlineMatch", "NEW MATCH", new Vector2(0f, -156f), new Vector2(540f, 58f),
                Palette.Accent, Palette.PanelCard, 21, () => OnNewOnlineMatchClicked?.Invoke(), outlineColor: Palette.AccentBright);
        }

        public void ShowMatchList()
        {
            ShowOnlineView(_matchList, "YOUR MATCHES", "");
            ShowMatchPage(0);
        }

        /// <param name="matches">In the order to list them.</param>
        public void SetOnlineMatches(IReadOnlyList<OnlineMatch> matches)
        {
            _onlineMatches = matches;
            RefreshOnlineButton();
            if (!_onlinePanel.activeSelf || !_matchList.activeSelf) return;
            if (matches.Count == 0) ShowNewMatchMenu();
            else ShowMatchPage(Mathf.Min(_matchPage, MatchPageCount - 1));
        }

        private void ShowMatchPage(int page)
        {
            _matchPage = page;
            long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            for (int i = 0; i < _matchRows.Count; i++)
            {
                MatchRow row = _matchRows[i];
                int index = page * MatchRowsPerPage + i;
                bool used = index < _onlineMatches.Count;
                row.Button.gameObject.SetActive(used);
                if (!used) continue;

                OnlineMatch match = _onlineMatches[index];
                row.Title.text = match.Title;
                row.Details.text = match.Describe(now);
                row.Badge.text = match.Badge;
                row.Badge.Paint(match.isYourTurn ? Palette.HighlightValid : Palette.TextMuted);
                row.Outline.Paint(match.isYourTurn ? Palette.HighlightValid : Palette.ButtonLight);
            }

            _matchPager.SetActive(MatchPageCount > 1);
            _matchPageText.text = $"{page + 1} / {MatchPageCount}";
            SetButtonInteractable(_previousMatchesButton, page > 0);
            SetButtonInteractable(_nextMatchesButton, page < MatchPageCount - 1);
        }

        private void RefreshOnlineButton()
        {
            int count = _onlineMatches.Count;
            int yourTurn = 0;
            foreach (OnlineMatch match in _onlineMatches)
            {
                if (match.isYourTurn) yourTurn++;
            }

            _onlineButtonLabel.text = _search != null ? _search.ToUpperInvariant()
                : count == 0 ? (OffersOpponents ? "PLAY ONLINE" : "PLAY A FRIEND ONLINE")
                : yourTurn == 0 ? $"ONLINE MATCHES  ·  {count}"
                : yourTurn == 1 ? "ONLINE MATCHES  ·  YOUR TURN"
                : $"ONLINE MATCHES  ·  YOUR TURN IN {yourTurn}";
        }

        public void SetPlayersOnline(int count)
        {
            if (_titleTagline == null) return;
            bool isShown = count >= FewestPlayersToShow;
            _titleTagline.text = isShown ? $"{count} players online now  ·  doublecube.gg" : TitleTagline;
            _titleTagline.Paint(isShown ? Palette.HighlightValid : Palette.TextMuted);
        }
    }
}
