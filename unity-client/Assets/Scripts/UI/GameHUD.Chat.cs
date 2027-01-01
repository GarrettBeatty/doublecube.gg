using System;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>
    /// Quick chat: a button beside the board, the phrases it opens, and a bubble on the card of whoever said something.
    /// The bubble leaves the score and the clock free.
    /// </summary>
    public partial class GameHUD
    {
        private const float BubbleTime = 4f;

        public event Action OnChatClicked;
        public event Action<QuickChat> OnChatPhraseClicked;
        public event Action OnMuteClicked;

        private class ChatBubble
        {
            public RectTransform Rect;
            public Text Text;
            public float TimeLeft;
        }

        // Apart from the rest of the match screen, so that it can lie above the result: that's when people say "good game".
        private RectTransform _chatLayer;
        private Button _chatButton;
        private ChatBubble _whiteBubble;
        private ChatBubble _blackBubble;
        private GameObject _chatModal;
        private Text _muteLabel;
        private bool _offersChat;

        private void BuildChat()
        {
            _chatLayer = CreateRect(_canvas.transform, "ChatLayer");
            _chatButton = CreateButton(_chatLayer, "BtnChat", "CHAT", Vector2.zero, Vector2.one,
                Palette.ButtonDark, Palette.TextCream, 17, () => OnChatClicked?.Invoke(), outlineColor: Palette.ButtonLight);
            _whiteBubble = BuildChatBubble("WhiteBubble");
            _blackBubble = BuildChatBubble("BlackBubble");

            _chatModal = CreateFullscreenDimmer("ChatModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_chatModal.transform, "ChatCard", new Vector2(560f, 440f), Palette.PanelCard, Palette.Accent, 2.2f);
            CreateText(card, "ChatTitle", "QUICK CHAT", 28, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 172f), new Vector2(500f, 42f), TextAnchor.MiddleCenter);
            for (int i = 0; i < QuickChat.All.Count; i++)
            {
                QuickChat phrase = QuickChat.All[i];
                CreateButton(card, $"BtnPhrase{i + 1}", phrase.Text, new Vector2(i % 2 == 0 ? -128f : 128f, 98f - 72f * (i / 2)), new Vector2(244f, 60f),
                    Palette.ButtonGo, Palette.TextCream, 20, () =>
                    {
                        HideChatPhrases();
                        OnChatPhraseClicked?.Invoke(phrase);
                    }, outlineColor: Palette.ButtonGoEdge);
            }
            Button mute = CreateButton(card, "BtnMute", "", new Vector2(-128f, -158f), new Vector2(244f, 56f),
                Palette.ButtonMid, Palette.TextCream, 18, () => { HideChatPhrases(); OnMuteClicked?.Invoke(); }, outlineColor: Palette.ButtonLight);
            _muteLabel = mute.GetComponentInChildren<Text>();
            ShrinkToFit(_muteLabel, 11);
            CreateButton(card, "BtnCloseChat", "CLOSE", new Vector2(128f, -158f), new Vector2(244f, 56f),
                Palette.ButtonMid, Palette.TextCream, 18, HideChatPhrases, outlineColor: Palette.ButtonLight);
            _chatModal.SetActive(false);
        }

        private ChatBubble BuildChatBubble(string name)
        {
            RectTransform rect = CreateRoundedBox(_chatLayer, name, Vector2.zero, Vector2.one, Palette.AccentBright, Palette.Accent, 1.5f, true);
            Text text = CreateStretchedText(rect, "Text", 20, Palette.PanelCard);
            ShrinkToFit(text, 11);
            text.raycastTarget = rect.GetComponent<Image>().raycastTarget = false;
            rect.gameObject.SetActive(false);
            return new ChatBubble { Rect = rect, Text = text };
        }

        public void ShowChatPhrases(string opponentName, bool isMuted)
        {
            _muteLabel.text = $"{(isMuted ? "UNMUTE" : "MUTE")} {opponentName.ToUpperInvariant()}";
            _chatModal.transform.SetAsLastSibling();
            _chatModal.SetActive(true);
        }

        private void HideChatPhrases()
        {
            _chatModal.SetActive(false);
        }

        public void ShowChatBubble(PlayerColor by, string text)
        {
            ChatBubble bubble = by == PlayerColor.White ? _whiteBubble : _blackBubble;
            bubble.Text.text = text;
            bubble.TimeLeft = BubbleTime;
            bubble.Rect.gameObject.SetActive(true);
            bubble.Rect.SetAsLastSibling();
        }

        public void HideChatBubbles()
        {
            _whiteBubble.TimeLeft = _blackBubble.TimeLeft = 0f;
        }

        private void UpdateChat()
        {
            bool isInMatch = _matchHudRoot.activeSelf && _lastModel != null;
            _chatLayer.gameObject.SetActive(isInMatch);
            if (!isInMatch || !_offersChat) HideChatPhrases();
            if (!isInMatch || !(_offersChat || _lastModel.IsWatching)) HideChatBubbles();
            _chatButton.gameObject.SetActive(_offersChat);
            UpdateChatBubble(_whiteBubble);
            UpdateChatBubble(_blackBubble);

            // Just above the match, or above the result while that is shown.
            Transform below = _gameOverModal.activeSelf ? _gameOverModal.transform : _matchHudRoot.transform;
            int index = below.GetSiblingIndex();
            int own = _chatLayer.GetSiblingIndex();
            if (own != index + 1) _chatLayer.SetSiblingIndex(own < index ? index : index + 1);
        }

        private static void UpdateChatBubble(ChatBubble bubble)
        {
            bubble.TimeLeft -= Time.unscaledDeltaTime;
            bubble.Rect.gameObject.SetActive(bubble.TimeLeft > 0f);
        }

        /// <summary>Call it after the player cards have found their places.</summary>
        private void LayoutChat()
        {
            _chatLayer.anchorMin = _safeRoot.anchorMin;
            _chatLayer.anchorMax = _safeRoot.anchorMax;
            CoverName(_whiteBubble.Rect, _whiteCard.Rect);
            CoverName(_blackBubble.Rect, _blackCard.Rect);
        }

        private static void CoverName(RectTransform bubble, RectTransform card)
        {
            const float checkerWidth = 56f;
            const float clockWidth = 134f;
            bubble.anchorMin = bubble.anchorMax = card.anchorMin;
            bubble.pivot = new Vector2(0f, 0.5f);
            bubble.sizeDelta = new Vector2(Mathf.Min(260f, card.sizeDelta.x - checkerWidth - clockWidth), card.sizeDelta.y - 14f);
            bubble.anchoredPosition = card.anchoredPosition
                + new Vector2(-card.pivot.x * card.sizeDelta.x + checkerWidth, (0.5f - card.pivot.y) * card.sizeDelta.y);
        }
    }
}
