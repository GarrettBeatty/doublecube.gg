using System;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>
    /// The online screen. It shows one of these: the player's matches, the menu for a new one, an invitation from
    /// someone else, or the player's own open invite.
    /// </summary>
    public partial class GameHUD
    {
        private const string PlayerNamePrefKey = "obg_player_name";
        private const string WebsiteNameKey = "name";
        private const int MaxNameLength = 24;

        /// <summary>Passes the player's name.</summary>
        public event Action<string> OnInviteClicked;
        /// <summary>Passes whatever was typed: a code, or a whole link.</summary>
        public event Action<string> OnCodeEntered;
        /// <summary>Passes the code of the invitation on screen, and the player's name.</summary>
        public event Action<string, string> OnJoinInviteClicked;
        /// <summary>Passes the code of the match to watch.</summary>
        public event Action<string> OnWatchMatchClicked;
        public event Action OnCopyInviteClicked;
        public event Action OnShareInviteClicked;
        public event Action OnCloseInviteClicked;
        public event Action OnOnlineBackClicked;

        private Text _onlineHeading;
        private Text _onlineStatus;
        private CanvasGroup _onlineControls;

        private GameObject _onlineNameGroup;
        private InputField _onlineName;

        private const string ClockPrefKey = "DoubleCube.TurnClock";

        private GameObject _onlineMenu;
        private Button _clockButton;
        private Text _inviteHelp;
        private InputField _onlineCode;

        private GameObject _invitation;
        private Text _invitationText;
        private Text _invitationButtonLabel;
        private string _invitationCode;
        private bool _isWatchOffer;

        private GameObject _openInvite;
        private Text _openInviteCode;
        private Text _openInviteLink;
        private RectTransform _copyInviteButton;
        private GameObject _shareInviteButton;

        /// <summary>Whether the player wants a turn clock in matches against friends.</summary>
        public bool WantsClock { get; private set; }

        /// <summary>The code of the match that the player is being invited to or may watch, while that is on screen.</summary>
        public string InvitationOnScreen => _onlinePanel.activeSelf && _invitation.activeSelf ? _invitationCode : null;

        public bool IsShowingOpenInvite => _onlinePanel.activeSelf && _openInvite.activeSelf;

        private void BuildOnlinePanel()
        {
            _onlinePanel = CreateFullscreenDimmer("OnlinePanel", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_onlinePanel.transform, "OnlineCard", new Vector2(620f, 700f), Palette.PanelCard, Palette.Accent, 2.2f);

            _onlineHeading = CreateText(card, "OnlineHeading", "", 32, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 296f), new Vector2(560f, 48f), TextAnchor.MiddleCenter);
            CreateDivider(card, "OnlineDividerTop", new Vector2(0f, 260f), 540f);

            RectTransform controls = CreateGroup(card, "Controls");
            _onlineControls = controls.gameObject.AddComponent<CanvasGroup>();
            BuildMatchList(controls);
            BuildOnlineName(controls);
            BuildFindMenu(controls);
            BuildSearchView(controls);
            BuildOnlineMenu(controls);
            BuildInvitation(controls);
            BuildOpenInvite(controls);

            _onlineStatus = CreateText(card, "OnlineStatus", "", 18, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, -218f), new Vector2(540f, 54f), TextAnchor.MiddleCenter);
            CreateDivider(card, "OnlineDividerBottom", new Vector2(0f, -254f), 540f);
            CreateButton(card, "BtnOnlineBack", WebPage.HasHomePage ? "BACK" : "BACK TO MENU", new Vector2(0f, -302f), new Vector2(260f, 50f),
                Palette.ButtonDark, Palette.TextCream, 18, () => OnOnlineBackClicked?.Invoke(), outlineColor: Palette.ButtonLight);
        }

        private void BuildOnlineName(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "NameGroup");
            _onlineNameGroup = group.gameObject;
            CreateText(group, "LblName", "YOUR NAME", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 230f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            _onlineName = CreateInputField(group, "InputPlayerName", PlayerPrefs.GetString(PlayerNamePrefKey, ""),
                "Shown to the person you play", new Vector2(0f, 192f), new Vector2(540f, 50f), isForName: true);
            _onlineName.characterLimit = MaxNameLength;
            _onlineName.onEndEdit.AddListener(SavePlayerName);
        }

        private void BuildOnlineMenu(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "Menu");
            _onlineMenu = group.gameObject;

            CreateText(group, "LblMatchLength", "MATCH LENGTH (POINTS)", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(-95f, 138f), new Vector2(350f, 24f), TextAnchor.MiddleLeft);
            BuildMatchLengthSelector(group, new Vector2(-95f, 102f), 350f);
            CreateText(group, "LblClock", "TURN CLOCK", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(180f, 138f), new Vector2(180f, 24f), TextAnchor.MiddleLeft);
            _clockButton = CreateButton(group, "BtnClock", "", new Vector2(180f, 102f), new Vector2(180f, 44f),
                Palette.ButtonMid, Palette.TextCream, 18, () => SetWantsClock(!WantsClock), outlineColor: Palette.ButtonLight);

            CreateButton(group, "BtnInviteFriend", "INVITE A FRIEND", new Vector2(0f, 30f), new Vector2(540f, 62f),
                Palette.Accent, Palette.PanelCard, 22, () => OnInviteClicked?.Invoke(SavePlayerName(_onlineName)), outlineColor: Palette.AccentBright);
            _inviteHelp = CreateText(group, "InviteHelp", "", 16, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, -18f), new Vector2(540f, 24f), TextAnchor.MiddleCenter);

            SetWantsClock(PlayerPrefs.GetInt(ClockPrefKey, 0) == 1);

            CreateDivider(group, "MenuDivider", new Vector2(0f, -52f), 540f);
            CreateText(group, "LblCode", "GOT A CODE FROM A FRIEND?", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, -84f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            _onlineCode = CreateInputField(group, "InputCode", "", "Like ABCD2345", new Vector2(-95f, -126f), new Vector2(350f, 54f));
            CreateButton(group, "BtnOpenCode", "OPEN", new Vector2(180f, -126f), new Vector2(180f, 54f),
                Palette.ButtonGo, Palette.TextCream, 20, () => OnCodeEntered?.Invoke(_onlineCode.text), outlineColor: Palette.ButtonGoEdge);
        }

        private void SetWantsClock(bool wanted)
        {
            WantsClock = wanted;
            PlayerPrefs.SetInt(ClockPrefKey, wanted ? 1 : 0);
            _clockButton.GetComponentInChildren<Text>().text = wanted ? "ON" : "OFF";
            _clockButton.image.Paint(wanted ? Palette.ButtonGo : Palette.ButtonMid);
            _inviteHelp.text = wanted
                ? $"{MatchClock.FreeSecondsPerTurn} free seconds a turn, then {MatchClock.BankMinutesPerPoint} minutes each per point of the match."
                : "You get a link to send. No account needed.";
        }

        private void BuildInvitation(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "Invitation");
            _invitation = group.gameObject;
            _invitationText = CreateText(group, "InvitationText", "", 24, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 186f), new Vector2(540f, 90f), TextAnchor.MiddleCenter);
            ShrinkToFit(_invitationText, 14);
            _invitationButtonLabel = CreateButton(group, "BtnJoinInvite", "", new Vector2(0f, -30f), new Vector2(540f, 66f),
                Palette.Accent, Palette.PanelCard, 23,
                HandleInvitationAccepted, outlineColor: Palette.AccentBright).GetComponentInChildren<Text>();
        }

        private void HandleInvitationAccepted()
        {
            if (_isWatchOffer) OnWatchMatchClicked?.Invoke(_invitationCode);
            else OnJoinInviteClicked?.Invoke(_invitationCode, SavePlayerName(_onlineName));
        }

        private void BuildOpenInvite(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "OpenInvite");
            _openInvite = group.gameObject;
            CreateText(group, "OpenInviteText", "Send your friend this link, or tell them the code.\nThe match starts when they join.", 19, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 210f), new Vector2(540f, 60f), TextAnchor.MiddleCenter);

            RectTransform box = CreateRoundedBox(group, "CodeBox", new Vector2(0f, 98f), new Vector2(540f, 128f), Palette.PanelBg, Palette.ButtonLight, 1.2f, false);
            _openInviteCode = CreateText(box, "InviteCode", "", 54, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 18f), new Vector2(520f, 70f), TextAnchor.MiddleCenter);
            _openInviteLink = CreateText(box, "InviteLink", "", 18, FontStyle.Normal, Palette.TextMuted,
                new Vector2(0f, -40f), new Vector2(520f, 28f), TextAnchor.MiddleCenter);

            _copyInviteButton = CreateButton(group, "BtnCopyInvite", "COPY LINK", Vector2.zero, new Vector2(262f, 60f),
                Palette.Accent, Palette.PanelCard, 20, () => OnCopyInviteClicked?.Invoke(), outlineColor: Palette.AccentBright).GetComponent<RectTransform>();
            _shareInviteButton = CreateButton(group, "BtnShareInvite", "SHARE", new Vector2(139f, -12f), new Vector2(262f, 60f),
                Palette.ButtonGo, Palette.TextCream, 20, () => OnShareInviteClicked?.Invoke(), outlineColor: Palette.ButtonGoEdge).gameObject;

            CreateText(group, "InviteHelp", "You can go back and do something else meanwhile.\nWe'll tell you when your friend is here.",
                16, FontStyle.Italic, Palette.TextMuted, new Vector2(0f, -82f), new Vector2(540f, 48f), TextAnchor.MiddleCenter);
            CreateButton(group, "BtnCloseInvite", "CANCEL INVITE", new Vector2(0f, -146f), new Vector2(262f, 46f),
                Palette.ButtonMid, Palette.TextCream, 17, () => OnCloseInviteClicked?.Invoke(), outlineColor: Palette.ButtonLight);
        }

        // ------------------------------------------------------------------
        // Showing it
        // ------------------------------------------------------------------

        public void ShowOnlineMenu(string status = "")
        {
            _onlineCode.text = "";
            ShowOnlineView(_onlineMenu, "PLAY A FRIEND", status);
        }

        public void ShowInvitation(string code, string hostName, int matchLength, bool hasClock)
        {
            _isWatchOffer = false;
            _invitationButtonLabel.text = "JOIN THE MATCH";
            _invitationCode = code;
            _invitationText.text = $"{hostName} invited you to a match\nto {matchLength} point{(matchLength == 1 ? "" : "s")}{(hasClock ? ", with a turn clock" : "")}.";
            ShowOnlineView(_invitation, "YOU'RE INVITED", "");
        }

        /// <summary>For a match that both players have joined, which leaves watching.</summary>
        public void ShowWatchOffer(string code, string hostName, string guestName, int matchLength)
        {
            _isWatchOffer = true;
            _invitationButtonLabel.text = "WATCH";
            _invitationCode = code;
            _invitationText.text = $"{hostName} is playing {guestName}\nin a match to {matchLength} point{(matchLength == 1 ? "" : "s")}.";
            ShowOnlineView(_invitation, "WATCH A MATCH", "Both seats are taken, but you can watch.");
        }

        public void ShowOpenInvite(string code, string link, bool canShare)
        {
            _openInviteCode.text = code;
            _openInviteLink.text = link.Substring(link.IndexOf("//", StringComparison.Ordinal) + 2);
            _shareInviteButton.SetActive(canShare);
            _copyInviteButton.anchoredPosition = new Vector2(canShare ? -139f : 0f, -12f);
            ShowOnlineView(_openInvite, "YOUR INVITE", "");
        }

        private void ShowOnlineView(GameObject view, string heading, string status)
        {
            _titlePanel.SetActive(false);
            _matchHudRoot.SetActive(false);
            _onlinePanel.SetActive(true);
            _matchList.SetActive(view == _matchList);
            _findMenu.SetActive(view == _findMenu);
            _searchView.SetActive(view == _searchView);
            _onlineMenu.SetActive(view == _onlineMenu);
            _invitation.SetActive(view == _invitation);
            _openInvite.SetActive(view == _openInvite);
            _onlineNameGroup.SetActive(view == _onlineMenu || view == _findMenu || (view == _invitation && !_isWatchOffer));
            // An invitation leads with who it's from.
            ((RectTransform)_onlineNameGroup.transform).anchoredPosition = new Vector2(0f, view == _invitation ? -122f : 0f);
            _onlineHeading.text = heading;
            SetOnlineStatus(status);
        }

        public void SetOnlineStatus(string status)
        {
            _onlineStatus.text = status;
        }

        /// <summary>Keeps buttons from being pressed twice while the server is answering.</summary>
        public void SetOnlineBusy(bool isBusy)
        {
            _onlineControls.interactable = !isBusy;
        }

        public string PlayerName => _onlineName.text.Trim();

        private string SavePlayerName(InputField field)
        {
            string playerName = field.text.Trim();
            SavePlayerName(playerName);
            return playerName;
        }

        /// <summary>The name can be changed on the website too.</summary>
        public void TakeNameFromWebsite()
        {
            SavePlayerName(WebPage.ReadFromWebsite(WebsiteNameKey) ?? PlayerPrefs.GetString(PlayerNamePrefKey, ""));
        }

        /// <summary>The name is asked for on two screens, which always show the same one.</summary>
        private void SavePlayerName(string playerName)
        {
            playerName = playerName.Trim();
            PlayerPrefs.SetString(PlayerNamePrefKey, playerName);
            PlayerPrefs.Save();
            WebPage.TellHomePage(WebsiteNameKey, playerName);
            if (_onlineName.text.Trim() != playerName) _onlineName.text = playerName;
            if (_profileName.text.Trim() != playerName) _profileName.text = playerName;
        }
    }
}
