using System;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Network;

namespace DoubleCube.UI
{
    /// <summary>The player's name, their online results, and deleting both.</summary>
    public partial class GameHUD
    {
        public event Action OnOpenProfileClicked;
        public event Action OnDeleteProfileClicked;

        private GameObject _profileModal;
        private CanvasGroup _profileControls;
        private InputField _profileName;
        private Text _profileMatches;
        private Text _profileGames;
        private Text _profileStatus;
        private GameObject _deleteProfileButton;

        private void BuildProfileModal()
        {
            _profileModal = CreateFullscreenDimmer("ProfileModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_profileModal.transform, "ProfileCard", new Vector2(620f, 640f), Palette.PanelCard, Palette.Accent, 2.2f);
            _profileControls = card.gameObject.AddComponent<CanvasGroup>();

            CreateText(card, "ProfileTitle", "YOUR PROFILE", 32, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 270f), new Vector2(560f, 46f), TextAnchor.MiddleCenter);
            CreateDivider(card, "ProfileDividerTop", new Vector2(0f, 234f), 540f);

            CreateText(card, "LblProfileName", "YOUR NAME", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 206f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            _profileName = CreateInputField(card, "InputProfileName", PlayerPrefs.GetString(PlayerNamePrefKey, ""),
                "Shown to the person you play", new Vector2(0f, 166f), new Vector2(540f, 50f), isForName: true);
            _profileName.characterLimit = MaxNameLength;
            _profileName.onEndEdit.AddListener(SavePlayerName);
            CreateText(card, "ProfileNameHelp", "A new name counts from your next online match on.", 16, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, 122f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);

            CreateText(card, "LblResults", "ONLINE RESULTS", 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, 74f), new Vector2(540f, 24f), TextAnchor.MiddleLeft);
            _profileMatches = CreateResultBox(card, "MatchesBox", "MATCHES WON", -139f);
            _profileGames = CreateResultBox(card, "GamesBox", "GAMES WON", 139f);

            _profileStatus = CreateText(card, "ProfileStatus", "", 17, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, -84f), new Vector2(540f, 48f), TextAnchor.MiddleCenter);
            ShrinkToFit(_profileStatus, 12);
            _deleteProfileButton = CreateButton(card, "BtnDeleteProfile", "DELETE PROFILE", new Vector2(0f, -142f), new Vector2(262f, 46f),
                Palette.ButtonDanger, Palette.TextCream, 17, () => OnDeleteProfileClicked?.Invoke(), outlineColor: Palette.HighlightDanger).gameObject;

            CreateDivider(card, "ProfileDividerBottom", new Vector2(0f, -192f), 540f);
            CreateButton(card, "BtnCloseProfile", "CLOSE", new Vector2(0f, -248f), new Vector2(260f, 54f),
                Palette.Accent, Palette.PanelCard, 20, HideProfile, outlineColor: Palette.AccentBright);
            _profileModal.SetActive(false);
        }

        private Text CreateResultBox(RectTransform card, string name, string caption, float x)
        {
            RectTransform box = CreateRoundedBox(card, name, new Vector2(x, 6f), new Vector2(262f, 96f), Palette.PanelBg, Palette.ButtonLight, 1.2f, false);
            CreateText(box, "Caption", caption, 14, FontStyle.Bold, Palette.TextMuted,
                new Vector2(0f, -28f), new Vector2(240f, 24f), TextAnchor.MiddleCenter);
            return CreateText(box, "Value", "", 30, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 12f), new Vector2(240f, 44f), TextAnchor.MiddleCenter);
        }

        public bool IsProfileOpen => _profileModal != null && _profileModal.activeSelf;

        /// <param name="canDelete">Whether the server knows this player.</param>
        public void ShowProfile(bool canDelete, string status)
        {
            BuildUIIfNeeded();
            _deleteProfileButton.SetActive(canDelete);
            SetProfileResults(null);
            SetProfileStatus(status);
            _profileModal.transform.SetAsLastSibling();
            _profileModal.SetActive(true);
        }

        /// <param name="results">Null while they aren't known.</param>
        public void SetProfileResults(PlayerResults results)
        {
            _profileMatches.text = results == null ? "-" : $"{results.matchesWon} of {results.matches}";
            _profileGames.text = results == null ? "-" : $"{results.gamesWon} of {results.games}";
        }

        public void SetProfileStatus(string status)
        {
            _profileStatus.text = status;
        }

        /// <summary>Keeps everything from being pressed while the server is deleting.</summary>
        public void SetProfileBusy(bool isBusy)
        {
            _profileControls.interactable = !isBusy;
        }

        public void ForgetPlayerName()
        {
            SavePlayerName("");
        }

        public void HideProfile()
        {
            if (_profileModal != null) _profileModal.SetActive(false);
        }
    }
}
