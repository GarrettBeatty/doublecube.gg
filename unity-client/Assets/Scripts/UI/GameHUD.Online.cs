using System;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;

namespace DoubleCube.UI
{
    /// <summary>
    /// The online screen. It shows one of three things: the menu, an invitation from someone else, or the player's
    /// own open invite.
    /// </summary>
    public partial class GameHUD
    {
        private const string PlayerNamePrefKey = "obg_player_name";
        private const int MaxNameLength = 24;

        /// <summary>Passes the player's name.</summary>
        public event Action<string> OnInviteClicked;
        /// <summary>Passes whatever was typed: a code, or a whole link.</summary>
        public event Action<string> OnCodeEntered;
        /// <summary>Passes the code and match length of the invitation on screen, and the player's name.</summary>
        public event Action<string, int, string> OnJoinInviteClicked;
        public event Action OnCopyInviteClicked;
        public event Action OnShareInviteClicked;
        public event Action OnCloseInviteClicked;
        public event Action OnOnlineBackClicked;

        private Text _onlineHeading;
        private Text _onlineStatus;
        private CanvasGroup _onlineControls;

        private GameObject _onlineNameGroup;
        private InputField _onlineName;

        private GameObject _onlineMenu;
        private InputField _onlineCode;

        private GameObject _invitation;
        private Text _invitationText;
        private string _invitationCode;
        private int _invitationLength;

        private GameObject _openInvite;
        private GameObject _openInviteHostGroup;
        private Text _openInviteText;
        private Text _openInviteCode;
        private Text _openInviteLink;
        private RectTransform _copyInviteButton;
        private GameObject _shareInviteButton;
        private Text _closeInviteLabel;

        public bool IsShowingOpenInvite => _onlinePanel.activeSelf && _openInvite.activeSelf;

        private void BuildOnlinePanel()
        {
            _onlinePanel = CreateFullscreenDimmer("OnlinePanel", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_onlinePanel.transform, "OnlineCard", new Vector2(620f, 700f), Palette.PanelCard, Palette.BrassAccent, 2.2f);

            _onlineHeading = CreateText(card, "OnlineHeading", "", 32, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 296f), new Vector2(560f, 48f), TextAnchor.MiddleCenter);
            CreateDivider(card, "OnlineDividerTop", new Vector2(0f, 260f), 540f);

            RectTransform controls = CreateGroup(card, "Controls");
            _onlineControls = controls.gameObject.AddComponent<CanvasGroup>();
            BuildOnlineName(controls);
            BuildOnlineMenu(controls);
            BuildInvitation(controls);
            BuildOpenInvite(controls);

            _onlineStatus = CreateText(card, "OnlineStatus", "", 18, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, -218f), new Vector2(540f, 54f), TextAnchor.MiddleCenter);
            CreateDivider(card, "OnlineDividerBottom", new Vector2(0f, -254f), 540f);
            CreateButton(card, "BtnOnlineBack", "BACK TO MENU", new Vector2(0f, -302f), new Vector2(260f, 50f),
                Palette.WalnutDark, Palette.TextCream, 18, () => OnOnlineBackClicked?.Invoke(), outlineColor: Palette.WalnutLight);
        }

        private void BuildOnlineName(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "NameGroup");
            _onlineNameGroup = group.gameObject;
            CreateText(group, "LblName", "YOUR NAME", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 230f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            _onlineName = CreateInputField(group, "InputPlayerName", PlayerPrefs.GetString(PlayerNamePrefKey, ""),
                "Shown to the person you play", new Vector2(0f, 192f), new Vector2(540f, 50f));
            _onlineName.characterLimit = MaxNameLength;
            _onlineName.onEndEdit.AddListener(_ => SavePlayerName());
        }

        private void BuildOnlineMenu(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "Menu");
            _onlineMenu = group.gameObject;

            CreateText(group, "LblMatchLength", "MATCH LENGTH (POINTS)", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 138f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            BuildMatchLengthSelector(group, new Vector2(0f, 102f), 540f);

            CreateButton(group, "BtnInviteFriend", "INVITE A FRIEND", new Vector2(0f, 30f), new Vector2(540f, 62f),
                Palette.BrassAccent, Palette.PanelCard, 22, () => OnInviteClicked?.Invoke(SavePlayerName()), outlineColor: Palette.BrassBright);
            CreateText(group, "InviteHelp", "You get a link to send. No account needed.", 16, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, -18f), new Vector2(540f, 24f), TextAnchor.MiddleCenter);

            CreateDivider(group, "MenuDivider", new Vector2(0f, -52f), 540f);
            CreateText(group, "LblCode", "GOT A CODE FROM A FRIEND?", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, -84f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            _onlineCode = CreateInputField(group, "InputCode", "", "Like ABC234", new Vector2(-95f, -126f), new Vector2(350f, 54f));
            CreateButton(group, "BtnOpenCode", "OPEN", new Vector2(180f, -126f), new Vector2(180f, 54f),
                Palette.FeltEmerald, Palette.TextCream, 20, () => OnCodeEntered?.Invoke(_onlineCode.text), outlineColor: Palette.HighlightValid);
        }

        private void BuildInvitation(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "Invitation");
            _invitation = group.gameObject;
            _invitationText = CreateText(group, "InvitationText", "", 24, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 186f), new Vector2(540f, 90f), TextAnchor.MiddleCenter);
            CreateButton(group, "BtnJoinInvite", "JOIN THE MATCH", new Vector2(0f, -30f), new Vector2(540f, 66f),
                Palette.BrassAccent, Palette.PanelCard, 23,
                () => OnJoinInviteClicked?.Invoke(_invitationCode, _invitationLength, SavePlayerName()), outlineColor: Palette.BrassBright);
        }

        private void BuildOpenInvite(RectTransform parent)
        {
            RectTransform group = CreateGroup(parent, "OpenInvite");
            _openInvite = group.gameObject;
            _openInviteText = CreateText(group, "OpenInviteText", "", 19, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 210f), new Vector2(540f, 60f), TextAnchor.MiddleCenter);

            RectTransform host = CreateGroup(group, "HostGroup");
            _openInviteHostGroup = host.gameObject;
            RectTransform box = CreateRoundedBox(host, "CodeBox", new Vector2(0f, 98f), new Vector2(540f, 128f), Palette.PanelBg, Palette.WalnutLight, 1.2f, false);
            _openInviteCode = CreateText(box, "InviteCode", "", 54, FontStyle.Bold, Palette.BrassBright,
                new Vector2(0f, 18f), new Vector2(520f, 70f), TextAnchor.MiddleCenter);
            _openInviteLink = CreateText(box, "InviteLink", "", 18, FontStyle.Normal, Palette.TextMuted,
                new Vector2(0f, -40f), new Vector2(520f, 28f), TextAnchor.MiddleCenter);

            _copyInviteButton = CreateButton(host, "BtnCopyInvite", "COPY LINK", Vector2.zero, new Vector2(262f, 60f),
                Palette.BrassAccent, Palette.PanelCard, 20, () => OnCopyInviteClicked?.Invoke(), outlineColor: Palette.BrassBright).GetComponent<RectTransform>();
            _shareInviteButton = CreateButton(host, "BtnShareInvite", "SHARE", new Vector2(139f, -12f), new Vector2(262f, 60f),
                Palette.FeltEmerald, Palette.TextCream, 20, () => OnShareInviteClicked?.Invoke(), outlineColor: Palette.HighlightValid).gameObject;

            CreateText(group, "InviteHelp", "Feel free to go back and play the computer meanwhile.\nWe'll tell you when your friend is here.",
                16, FontStyle.Italic, Palette.TextMuted, new Vector2(0f, -82f), new Vector2(540f, 48f), TextAnchor.MiddleCenter);
            _closeInviteLabel = CreateButton(group, "BtnCloseInvite", "", new Vector2(0f, -146f), new Vector2(262f, 46f),
                Palette.WalnutMid, Palette.TextCream, 17, () => OnCloseInviteClicked?.Invoke(), outlineColor: Palette.WalnutLight)
                .GetComponentInChildren<Text>();
        }

        // ------------------------------------------------------------------
        // Showing it
        // ------------------------------------------------------------------

        public void ShowOnlineMenu(string status = "")
        {
            _onlineCode.text = "";
            ShowOnlineView(_onlineMenu, "PLAY A FRIEND", status);
        }

        public void ShowInvitation(string code, string hostName, int matchLength)
        {
            _invitationCode = code;
            _invitationLength = matchLength;
            _invitationText.text = $"{hostName} invited you to a match\nto {matchLength} point{(matchLength == 1 ? "" : "s")}.";
            ShowOnlineView(_invitation, "YOU'RE INVITED", "");
        }

        /// <param name="isHost">Whether this player sent the invite, or joined someone who isn't here yet.</param>
        public void ShowOpenInvite(string code, string link, bool isHost, bool canShare)
        {
            _openInviteHostGroup.SetActive(isHost);
            _openInviteText.text = isHost
                ? "Send your friend this link, or tell them the code.\nThe match starts when they join."
                : "The match starts by itself once you're both here.";
            _openInviteCode.text = code;
            _openInviteLink.text = link.Substring(link.IndexOf("//", StringComparison.Ordinal) + 2);
            _shareInviteButton.SetActive(canShare);
            _copyInviteButton.anchoredPosition = new Vector2(canShare ? -139f : 0f, -12f);
            _closeInviteLabel.text = isHost ? "CANCEL INVITE" : "LEAVE MATCH";
            ShowOnlineView(_openInvite, isHost ? "YOUR INVITE" : "ALMOST THERE", "");
        }

        private void ShowOnlineView(GameObject view, string heading, string status)
        {
            _titlePanel.SetActive(false);
            _onlinePanel.SetActive(true);
            _onlineMenu.SetActive(view == _onlineMenu);
            _invitation.SetActive(view == _invitation);
            _openInvite.SetActive(view == _openInvite);
            _onlineNameGroup.SetActive(view != _openInvite);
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

        /// <summary>Shows on the title screen that an invite is waiting for an answer. Null when there is none.</summary>
        public void SetOpenInvite(string code)
        {
            _onlineButtonLabel.text = code == null ? "PLAY A FRIEND ONLINE" : $"WAITING FOR YOUR FRIEND  ·  {code}";
        }

        private string SavePlayerName()
        {
            string playerName = _onlineName.text.Trim();
            PlayerPrefs.SetString(PlayerNamePrefKey, playerName);
            PlayerPrefs.Save();
            return playerName;
        }
    }
}
