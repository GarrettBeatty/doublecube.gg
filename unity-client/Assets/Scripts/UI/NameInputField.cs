using UnityEngine.UI;
#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.EventSystems;
#endif

namespace DoubleCube.UI
{
    /// <summary>
    /// A text field that takes any script. In a desktop browser the page's own text field covers it while typing, because
    /// Unity's doesn't work with the input methods that Chinese, Japanese and Korean need. Phones already type into a field of the browser's.
    /// </summary>
    public sealed class NameInputField : InputField
    {
        /// <summary>Enter calls <c>onSubmit</c> and empties the page's field, which stays open for more.</summary>
        public bool SendsOnEnter;

#if UNITY_WEBGL && !UNITY_EDITOR
        public bool IsTyping => _isOpen || isFocused;

        /// <summary>Does nothing on phones, where the keyboard would cover half of the screen.</summary>
        public void StartTyping()
        {
            if (UsesPageField && !_isOpen) Open();
        }

        public void StopTyping()
        {
            if (!_isOpen)
            {
                if (isFocused) DeactivateInputField();
                return;
            }
            OB_CloseTextField();
            HandlePageInputClosed();
        }

        [DllImport("__Internal")]
        private static extern void OB_OpenTextField(string objectName, string value, int maxLength,
            float left, float top, float width, float height, float fontSize, string color, bool sends);

        [DllImport("__Internal")]
        private static extern void OB_CloseTextField();

        private bool _isOpen;

        private static bool UsesPageField => !TouchScreenKeyboard.isSupported || TouchScreenKeyboard.isInPlaceEditingAllowed;

        public override void OnPointerDown(PointerEventData eventData)
        {
            if (!UsesPageField) base.OnPointerDown(eventData);
        }

        public override void OnPointerClick(PointerEventData eventData)
        {
            if (!UsesPageField) base.OnPointerClick(eventData);
            else if (eventData.button == PointerEventData.InputButton.Left && IsInteractable()) Open();
        }

        public override void OnSelect(BaseEventData eventData)
        {
            if (!UsesPageField) base.OnSelect(eventData);
        }

        private void Open()
        {
            var corners = new Vector3[4];
            textComponent.rectTransform.GetWorldCorners(corners);
            float height = corners[1].y - corners[0].y;
            _isOpen = true;
            OB_OpenTextField(name, text, characterLimit,
                corners[0].x / Screen.width, 1f - corners[1].y / Screen.height,
                (corners[2].x - corners[0].x) / Screen.width, height / Screen.height,
                textComponent.fontSize * height / textComponent.rectTransform.rect.height / Screen.height,
                "#" + ColorUtility.ToHtmlStringRGB(textComponent.color), SendsOnEnter);
            ShowText(false);
        }

        /// <summary>The page's field has no background, so the game's own text has to go while it's open.</summary>
        private void ShowText(bool isShown)
        {
            textComponent.canvasRenderer.SetAlpha(isShown ? 1f : 0f);
            placeholder.canvasRenderer.SetAlpha(isShown ? 1f : 0f);
        }

        // Called from PageText.jslib.
        private void HandlePageInput(string value)
        {
            text = value;
        }

        private void HandlePageInputSent(string value)
        {
            text = value;
            onSubmit.Invoke(value);
        }

        private void HandlePageInputClosed()
        {
            if (!_isOpen) return;
            _isOpen = false;
            ShowText(true);
            onEndEdit.Invoke(text);
        }

        protected override void OnDisable()
        {
            if (_isOpen) StopTyping();
            base.OnDisable();
        }
#else
        public bool IsTyping => isFocused;

        public void StartTyping()
        {
            if (!UnityEngine.TouchScreenKeyboard.isSupported) ActivateInputField();
        }

        public void StopTyping()
        {
            if (isFocused) DeactivateInputField();
        }
#endif
    }
}
