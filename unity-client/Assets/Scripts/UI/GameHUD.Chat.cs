using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>
    /// Chat in online matches: an icon beside the board, and the small box that it opens. The game goes on beside the box.
    /// While it's closed, what someone says shows in a bubble on their card, which leaves the score and the clock free.
    /// </summary>
    public partial class GameHUD
    {
        /// <summary>The server has the same limit (protocol.ts).</summary>
        private const int MaxChatLength = 200;
        private const int MaxChatRows = 50;
        private const int MaxBubbleLength = 70;
        private const float MinBubbleTime = 4f;
        private const float ChatButtonWidth = 72f;
        private const int ChatFontSize = 19;

        public event Action OnChatClicked;
        public event Action<string> OnChatTyped;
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
        private GameObject _chatUnread;
        private ChatBubble _whiteBubble;
        private ChatBubble _blackBubble;
        private RectTransform _chatBox;
        private ScrollRect _chatScroll;
        private Text _chatEmpty;
        private NameInputField _chatInput;
        private Text _muteLabel;
        private readonly List<Text> _chatRows = new List<Text>();
        private float _chatRowsWidth;
        private int _typedAtFrame = -10;
        private bool _offersChat;

        /// <summary>Also true just after, so that the Enter that sends a message doesn't end the turn as well.</summary>
        public bool IsTypingChat => _chatInput.IsTyping || Time.frameCount - _typedAtFrame <= 1;

        private void BuildChat()
        {
            _chatLayer = CreateRect(_canvas.transform, "ChatLayer");
            _chatButton = CreateButton(_chatLayer, "BtnChat", "", Vector2.zero, Vector2.one,
                Palette.ButtonDark, Palette.TextCream, 17, () => OnChatClicked?.Invoke(), outlineColor: Palette.ButtonLight);
            CreateChatImage(_chatButton.transform, "Icon", SpriteFactory2D.GetChatSprite(), Palette.TextCream, Vector2.zero, 38f);
            _chatUnread = CreateChatImage(_chatButton.transform, "Unread", _circleSprite, Palette.HighlightDanger, new Vector2(20f, 14f), 16f);
            _chatUnread.SetActive(false);
            _whiteBubble = BuildChatBubble("WhiteBubble");
            _blackBubble = BuildChatBubble("BlackBubble");
            BuildChatBox();
        }

        private static GameObject CreateChatImage(Transform parent, string name, Sprite sprite, PaletteColor color, Vector2 pos, float size)
        {
            RectTransform rect = CreateGroup(parent, name);
            rect.anchoredPosition = pos;
            rect.sizeDelta = new Vector2(size, size);
            var image = rect.gameObject.AddComponent<Image>();
            image.sprite = sprite;
            image.Paint(color);
            image.raycastTarget = false;
            return rect.gameObject;
        }

        private void BuildChatBox()
        {
            _chatBox = CreateRoundedBox(_chatLayer, "ChatBox", Vector2.zero, Vector2.one, Palette.PanelCard, Palette.Accent, 1.8f, true);
            Text title = CreateText(_chatBox, "ChatTitle", "CHAT", 20, FontStyle.Bold, Palette.AccentBright,
                Vector2.zero, Vector2.zero, TextAnchor.MiddleLeft);
            Place(title, 0f, 1f, 18f, -10f, 120f, 40f);
            Button mute = CreateButton(_chatBox, "BtnMute", "", Vector2.zero, Vector2.one,
                Palette.ButtonMid, Palette.TextCream, 15, () => OnMuteClicked?.Invoke(), outlineColor: Palette.ButtonLight, addShadow: false);
            _muteLabel = mute.GetComponentInChildren<Text>();
            Place(mute, 1f, 1f, -62f, -10f, 104f, 40f);
            Button close = CreateButton(_chatBox, "BtnCloseChat", "X", Vector2.zero, Vector2.one,
                Palette.ButtonMid, Palette.TextCream, 17, () => CloseChat(), outlineColor: Palette.ButtonLight, addShadow: false);
            Place(close, 1f, 1f, -12f, -10f, 42f, 40f);

            RectTransform view = CreateRect(_chatBox, "Messages");
            view.offsetMin = new Vector2(16f, 70f);
            view.offsetMax = new Vector2(-16f, -58f);
            view.gameObject.AddComponent<RectMask2D>();
            view.gameObject.AddComponent<Image>().color = Color.clear; // Takes hold of a finger between the lines.
            RectTransform content = CreateRect(view, "Content");
            content.anchorMin = new Vector2(0f, 1f);
            content.pivot = new Vector2(0.5f, 1f);
            content.sizeDelta = Vector2.zero;
            _chatScroll = view.gameObject.AddComponent<ScrollRect>();
            _chatScroll.viewport = view;
            _chatScroll.content = content;
            _chatScroll.horizontal = false;
            _chatScroll.movementType = ScrollRect.MovementType.Clamped;
            _chatScroll.scrollSensitivity = 30f;
            _chatEmpty = CreateText(view, "Empty", "Say hello!", 17, FontStyle.Italic, Palette.TextMuted, Vector2.zero, Vector2.zero, TextAnchor.MiddleCenter);
            StretchFull(_chatEmpty.rectTransform);

            _chatInput = (NameInputField)CreateInputField(_chatBox, "ChatInput", "", "Type a message", Vector2.zero, new Vector2(300f, 46f), isForName: true);
            _chatInput.characterLimit = MaxChatLength;
            _chatInput.SendsOnEnter = true;
            _chatInput.onSubmit.AddListener(_ => SendTypedChat());
            var input = (RectTransform)_chatInput.transform;
            input.anchorMin = Vector2.zero;
            input.anchorMax = new Vector2(1f, 0f);
            input.pivot = new Vector2(0.5f, 0f);
            input.offsetMin = new Vector2(12f, 12f);
            input.offsetMax = new Vector2(-96f, 58f);
            foreach (Graphic text in new[] { _chatInput.placeholder, _chatInput.textComponent })
            {
                StretchFull(text.rectTransform);
                text.rectTransform.offsetMin = new Vector2(14f, 4f);
                text.rectTransform.offsetMax = new Vector2(-14f, -4f);
            }
            Button send = CreateButton(_chatBox, "BtnSendChat", "SEND", Vector2.zero, Vector2.one,
                Palette.ButtonGo, Palette.TextCream, 16, SendTypedChat, outlineColor: Palette.ButtonGoEdge, addShadow: false);
            Place(send, 1f, 0f, -12f, 12f, 76f, 46f);
            _chatBox.gameObject.SetActive(false);
        }

        private ChatBubble BuildChatBubble(string name)
        {
            RectTransform rect = CreateRoundedBox(_chatLayer, name, Vector2.zero, Vector2.one, Palette.PanelCard, Palette.AccentBright, 1.8f, true);
            Text text = CreateStretchedText(rect, "Text", 20, Palette.TextCream);
            ShrinkToFit(text, 11);
            text.raycastTarget = rect.GetComponent<Image>().raycastTarget = false;
            rect.gameObject.SetActive(false);
            return new ChatBubble { Rect = rect, Text = text };
        }

        public void ToggleChat(bool isMuted)
        {
            if (CloseChat()) return;
            ShowMuted(isMuted);
            HideChatBubbles();
            _chatUnread.SetActive(false);
            _chatBox.gameObject.SetActive(true);
            LayoutChatRows();
            _chatInput.StartTyping();
        }

        /// <summary>Returns whether it was open. What was typed stays for the next time.</summary>
        public bool CloseChat()
        {
            if (!_chatBox.gameObject.activeSelf) return false;
            _chatBox.gameObject.SetActive(false);
            return true;
        }

        /// <summary>For a new match.</summary>
        public void ClearChat()
        {
            CloseChat();
            HideChatBubbles();
            foreach (Text row in _chatRows) Destroy(row.gameObject);
            _chatRows.Clear();
            _chatEmpty.gameObject.SetActive(true);
            _chatInput.text = "";
            _chatUnread.SetActive(false);
        }

        public void ShowMuted(bool isMuted)
        {
            _muteLabel.text = isMuted ? "UNMUTE" : "MUTE";
            if (isMuted) HideChatBubbles();
        }

        private void SendTypedChat()
        {
            string text = _chatInput.text.Trim();
            _chatInput.text = "";
            if (text.Length > 0) OnChatTyped?.Invoke(text);
        }

        public void ShowChatMessage(PlayerColor by, string name, string text, bool isFromOpponent)
        {
            Text row = CreateText(_chatScroll.content, "Message", $"{name}: {text}", ChatFontSize, FontStyle.Normal,
                isFromOpponent ? Palette.AccentBright : Palette.TextCream, Vector2.zero, Vector2.zero, TextAnchor.UpperLeft);
            _chatRows.Add(row);
            if (_chatRows.Count > MaxChatRows)
            {
                Destroy(_chatRows[0].gameObject);
                _chatRows.RemoveAt(0);
            }
            _chatEmpty.gameObject.SetActive(false);
            if (_chatBox.gameObject.activeSelf)
            {
                LayoutChatRows();
                return;
            }

            if (isFromOpponent) _chatUnread.SetActive(true);
            ChatBubble bubble = by == PlayerColor.White ? _whiteBubble : _blackBubble;
            bubble.Text.text = Shorten(text, MaxBubbleLength);
            bubble.TimeLeft = MinBubbleTime + bubble.Text.text.Length * 0.04f;
            bubble.Rect.gameObject.SetActive(true);
            bubble.Rect.SetAsLastSibling();
        }

        private static string Shorten(string text, int length)
        {
            if (text.Length <= length) return text;
            if (char.IsHighSurrogate(text[length - 1])) length--;
            return text.Substring(0, length).TrimEnd() + "...";
        }

        /// <summary>Puts the messages below each other, and shows the newest.</summary>
        private void LayoutChatRows()
        {
            const float gap = 7f;
            const float lineHeight = ChatFontSize * 1.15f;
            float width = _chatScroll.viewport.rect.width;
            float y = 0f;
            foreach (Text row in _chatRows)
            {
                RectTransform rect = row.rectTransform;
                rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(0f, 1f);
                rect.anchoredPosition = new Vector2(0f, -y);
                rect.sizeDelta = new Vector2(width, 0f);
                // The font can't measure characters that it doesn't have. Most of those are at most as wide as they are high.
                float height = FontCoverage.CanShow(row.text) ? row.preferredHeight : Mathf.Ceil(EstimateWidth(row.text) / width) * lineHeight;
                rect.sizeDelta = new Vector2(width, height + 2f);
                y += height + gap;
            }
            _chatRowsWidth = width;
            _chatScroll.content.sizeDelta = new Vector2(0f, y);
            _chatScroll.content.anchoredPosition = new Vector2(0f, Mathf.Max(0f, y - _chatScroll.viewport.rect.height));
        }

        private static float EstimateWidth(string text)
        {
            float width = 0f;
            foreach (char c in text) width += c < '\u1100' || char.IsSurrogate(c) ? 0.62f : 1.02f;
            return width * ChatFontSize;
        }

        public void HideChatBubbles()
        {
            _whiteBubble.TimeLeft = _blackBubble.TimeLeft = 0f;
        }

        private void UpdateChat()
        {
            bool isInMatch = _matchHudRoot.activeSelf && _lastModel != null;
            _chatLayer.gameObject.SetActive(isInMatch);
            if (!isInMatch || !_offersChat) CloseChat();
            if (!isInMatch || !(_offersChat || _lastModel.IsWatching)) HideChatBubbles();
            // The page's text field would lie above a dialog.
            if (_chatInput.IsTyping && IsMatchCovered()) _chatInput.StopTyping();
            if (_chatInput.IsTyping) _typedAtFrame = Time.frameCount;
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
            if (_chatBox.gameObject.activeSelf && _chatScroll.viewport.rect.width != _chatRowsWidth) LayoutChatRows();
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
