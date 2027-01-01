using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>One button in a dialog with several answers.</summary>
    public readonly struct HudChoice
    {
        public readonly string Label;
        public readonly Action OnChosen;
        public readonly bool IsDanger;

        public HudChoice(string label, Action onChosen, bool isDanger = false)
        {
            Label = label;
            OnChosen = onChosen;
            IsDanger = isDanger;
        }
    }

    /// <summary>A dialog with a question and as many answers as it needs, one below the other.</summary>
    public partial class GameHUD
    {
        private const int MaxChoices = 4;
        private const float ChoiceRowHeight = 66f;

        private GameObject _choiceModal;
        private RectTransform _choiceCard;
        private Text _choiceTitle;
        private Text _choiceBody;
        private readonly Button[] _choiceButtons = new Button[MaxChoices];
        private readonly Action[] _choiceActions = new Action[MaxChoices];
        private bool _canDismissChoices;

        private bool IsChoiceRequired => _choiceModal != null && _choiceModal.activeSelf && !_canDismissChoices;

        private void BuildChoiceModal()
        {
            _choiceModal = CreateFullscreenDimmer("ChoiceModal", Palette.ScrimDark);
            _choiceCard = CreateRoundedCard(_choiceModal.transform, "ChoiceCard", new Vector2(560f, 300f), Palette.PanelCard, Palette.Accent, 2.2f);
            _choiceTitle = CreateText(_choiceCard, "ChoiceTitle", "", 28, FontStyle.Bold, Palette.AccentBright,
                Vector2.zero, new Vector2(500f, 42f), TextAnchor.MiddleCenter);
            ShrinkToFit(_choiceTitle, 16);
            _choiceBody = CreateText(_choiceCard, "ChoiceBody", "", 20, FontStyle.Normal, Palette.TextCream,
                Vector2.zero, new Vector2(480f, 90f), TextAnchor.MiddleCenter);
            ShrinkToFit(_choiceBody, 13);
            for (int i = 0; i < MaxChoices; i++)
            {
                int index = i;
                _choiceButtons[i] = CreateButton(_choiceCard, $"BtnChoice{i + 1}", "", Vector2.zero, new Vector2(400f, 56f),
                    Palette.ButtonGo, Palette.TextCream, 19, () =>
                    {
                        Action action = _choiceActions[index];
                        HideChoices();
                        action?.Invoke();
                    }, outlineColor: Palette.ButtonGoEdge);
            }
            _choiceModal.SetActive(false);
        }

        /// <param name="canDismiss">Whether the Escape key may close it without an answer.</param>
        public void ShowChoices(string title, string body, IReadOnlyList<HudChoice> choices, bool canDismiss)
        {
            BuildUIIfNeeded();
            _canDismissChoices = canDismiss;
            _choiceTitle.text = title;
            _choiceBody.text = body;

            float height = 200f + ChoiceRowHeight * choices.Count;
            float top = height * 0.5f;
            _choiceCard.sizeDelta = new Vector2(_choiceCard.sizeDelta.x, height);
            _choiceTitle.rectTransform.anchoredPosition = new Vector2(0f, top - 48f);
            _choiceBody.rectTransform.anchoredPosition = new Vector2(0f, top - 122f);
            for (int i = 0; i < MaxChoices; i++)
            {
                Button button = _choiceButtons[i];
                button.gameObject.SetActive(i < choices.Count);
                if (i >= choices.Count) continue;

                HudChoice choice = choices[i];
                _choiceActions[i] = choice.OnChosen;
                button.GetComponentInChildren<Text>().text = choice.Label;
                ((RectTransform)button.transform).anchoredPosition = new Vector2(0f, top - 206f - ChoiceRowHeight * i);
                bool isCancel = choice.OnChosen == null;
                button.GetComponent<Image>().Paint(choice.IsDanger ? Palette.ButtonDanger : isCancel ? Palette.ButtonMid : Palette.ButtonGo);
                button.GetComponent<Outline>().Paint(choice.IsDanger ? Palette.HighlightDanger : isCancel ? Palette.ButtonLight : Palette.ButtonGoEdge);
            }
            _choiceModal.transform.SetAsLastSibling();
            _choiceModal.SetActive(true);
        }

        public void HideChoices()
        {
            if (_choiceModal == null) return;
            Array.Clear(_choiceActions, 0, MaxChoices);
            _choiceModal.SetActive(false);
        }
    }
}
