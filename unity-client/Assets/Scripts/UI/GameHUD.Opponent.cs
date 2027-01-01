using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>
    /// Finding an opponent: two more views of the online screen, one to begin a search and one for while it goes on, and
    /// the bar that stays above the board when the player does something else meanwhile.
    /// </summary>
    public partial class GameHUD
    {
        private const string SearchLengthsPrefKey = "DoubleCube.SearchLengths";

        /// <summary>Passes the player's name.</summary>
        public event Action<string> OnFindOpponentClicked;
        public event Action OnPlayFriendClicked;
        public event Action OnPlayWhileWaitingClicked;
        public event Action OnCancelSearchClicked;

        private GameObject _findMenu;
        private readonly List<(Image face, int length)> _searchLengthButtons = new List<(Image, int)>();
        private List<int> _searchLengths;

        private GameObject _searchView;
        private Text _searchTime;
        private Text _searchNews;
        private Text _playMeanwhileLabel;

        private RectTransform _searchBar;
        private Text _searchBarText;
        private string _search;
        private bool _offersOpponents;

        /// <summary>The match lengths that the player would play a stranger to.</summary>
        public int[] SearchLengths => _searchLengths.ToArray();

        public bool IsShowingSearch => _onlinePanel.activeSelf && _searchView.activeSelf;

        /// <summary>Whether the server pairs strangers. Until it says so, nothing here mentions it.</summary>
        public bool OffersOpponents
        {
            get => _offersOpponents;
            set
            {
                if (_offersOpponents == value) return;
                _offersOpponents = value;
                RefreshOnlineButton();
            }
        }

        private void BuildFindMenu(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "FindMenu");
            _findMenu = group.gameObject;
            _searchLengths = OpponentSearch.ParseLengths(PlayerPrefs.GetString(SearchLengthsPrefKey, ""));

            CreateText(group, "LblSearchLengths", "MATCH LENGTHS YOU WOULD PLAY (POINTS)", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 138f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            RectTransform track = CreateRoundedBox(group, "SearchLengthTrack", new Vector2(0f, 102f), new Vector2(540f, 44f), Palette.PanelBg, Palette.ButtonMid, 1.2f, false);
            int count = MatchState.SupportedLengths.Length;
            const float slot = 133f;
            for (int i = 0; i < count; i++)
            {
                int length = MatchState.SupportedLengths[i];
                Button button = CreateButton(track, $"BtnSearchLength{length}", length.ToString(), new Vector2((i - (count - 1) * 0.5f) * slot, 0f), new Vector2(slot - 4f, 36f),
                    Palette.ButtonMid, Palette.TextCream, 17, () => ToggleSearchLength(length), outlineColor: Palette.Transparent, addShadow: false);
                _searchLengthButtons.Add((button.GetComponent<Image>(), length));
            }
            RefreshSearchLengths();

            CreateButton(group, "BtnFindOpponent", "FIND AN OPPONENT", new Vector2(0f, 30f), new Vector2(540f, 62f),
                Palette.Accent, Palette.PanelCard, 22, () => OnFindOpponentClicked?.Invoke(SavePlayerName(_onlineName)), outlineColor: Palette.AccentBright);
            CreateText(group, "FindHelp", $"With a turn clock: {MatchClock.FreeSecondsPerTurn} free seconds a turn, then {MatchClock.BankMinutesPerPoint} minutes each per point of the match.",
                16, FontStyle.Italic, Palette.TextMuted, new Vector2(0f, -30f), new Vector2(540f, 44f), TextAnchor.MiddleCenter);

            CreateDivider(group, "FindDivider", new Vector2(0f, -68f), 540f);
            CreateButton(group, "BtnPlayFriend", "PLAY A FRIEND", new Vector2(0f, -118f), new Vector2(540f, 58f),
                Palette.ButtonLight, Palette.TextCream, 20, () => OnPlayFriendClicked?.Invoke(), outlineColor: Palette.Accent);
        }

        private void ToggleSearchLength(int length)
        {
            OpponentSearch.Toggle(_searchLengths, length);
            PlayerPrefs.SetString(SearchLengthsPrefKey, OpponentSearch.SaveLengths(_searchLengths));
            PlayerPrefs.Save();
            RefreshSearchLengths();
        }

        private void RefreshSearchLengths()
        {
            foreach (var (face, length) in _searchLengthButtons) StyleSegmentButton(face, _searchLengths.Contains(length));
        }

        private void BuildSearchView(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "Search");
            _searchView = group.gameObject;
            _searchTime = CreateText(group, "SearchTime", "", 54, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 190f), new Vector2(540f, 70f), TextAnchor.MiddleCenter);
            _searchNews = CreateText(group, "SearchNews", "", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 104f), new Vector2(540f, 84f), TextAnchor.MiddleCenter);
            ShrinkToFit(_searchNews, 13);
            _playMeanwhileLabel = CreateButton(group, "BtnPlayMeanwhile", "", new Vector2(0f, 10f), new Vector2(540f, 66f),
                Palette.Accent, Palette.PanelCard, 22, () => OnPlayWhileWaitingClicked?.Invoke(), outlineColor: Palette.AccentBright).GetComponentInChildren<Text>();
            CreateText(group, "SearchHelp", "We'll tell you when someone is here. Keep the game open\nand in view, or you leave the search.",
                16, FontStyle.Italic, Palette.TextMuted, new Vector2(0f, -62f), new Vector2(540f, 48f), TextAnchor.MiddleCenter);
            CreateButton(group, "BtnCancelSearch", "STOP LOOKING", new Vector2(0f, -132f), new Vector2(262f, 50f),
                Palette.ButtonMid, Palette.TextCream, 17, () => OnCancelSearchClicked?.Invoke(), outlineColor: Palette.ButtonLight);
        }

        /// <summary>In the same place as the messages above the board, which cover it while they are there.</summary>
        private void BuildSearchBar()
        {
            _searchBar = CreateRoundedBox(_safeRoot, "SearchBar", Vector2.zero, Vector2.one, Palette.PanelCard, Palette.ButtonLight, 1.5f, true);
            _searchBarText = CreateStretchedText(_searchBar, "SearchBarText", 17, Palette.TextCream);
            _searchBarText.rectTransform.offsetMax = new Vector2(-96f, -2f);
            ShrinkToFit(_searchBarText, 11);
            Button stop = CreateButton(_searchBar, "BtnStopSearch", "STOP", Vector2.zero, new Vector2(80f, 32f),
                Palette.ButtonMid, Palette.TextCream, 15, () => OnCancelSearchClicked?.Invoke(), outlineColor: Palette.ButtonLight);
            var rect = (RectTransform)stop.transform;
            rect.anchorMin = rect.anchorMax = new Vector2(1f, 0.5f);
            rect.anchoredPosition = new Vector2(-50f, 0f);
            _searchBar.gameObject.SetActive(false);
        }

        private void UpdateSearchBar()
        {
            _searchBar.gameObject.SetActive(_search != null);
            if (_search == null) return;
            _searchBarText.text = _search;
            _searchBar.anchorMin = _toastPanel.anchorMin;
            _searchBar.anchorMax = _toastPanel.anchorMax;
            _searchBar.pivot = _toastPanel.pivot;
            _searchBar.sizeDelta = _toastPanel.sizeDelta;
            _searchBar.anchoredPosition = _toastPanel.anchoredPosition;
        }

        /// <param name="waited">How long the search has been going on, in seconds, or null when there is none.</param>
        public void SetSearch(float? waited)
        {
            string search = waited.HasValue ? OpponentSearch.Describe(waited.Value) : null;
            if (search == _search) return;
            _search = search;
            RefreshOnlineButton();
            if (waited.HasValue) _searchTime.text = MatchClock.Format(Mathf.FloorToInt(waited.Value));
        }

        /// <summary>The first thing to choose: a stranger, or a friend where strangers aren't paired.</summary>
        public void ShowNewMatchMenu(string status = "")
        {
            if (OffersOpponents) ShowOnlineView(_findMenu, "PLAY ONLINE", status);
            else ShowOnlineMenu(status);
        }

        /// <param name="playLabel">What the button for playing meanwhile does.</param>
        public void ShowSearch(string news, string playLabel)
        {
            _playMeanwhileLabel.text = playLabel;
            ShowOnlineView(_searchView, "LOOKING FOR AN OPPONENT", "");
            SetSearchNews(news);
        }

        public void SetSearchNews(string news)
        {
            _searchNews.text = news;
        }
    }
}
