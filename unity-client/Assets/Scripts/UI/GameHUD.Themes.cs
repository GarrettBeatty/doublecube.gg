using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>The list of themes, and the editor for the player's own.</summary>
    public partial class GameHUD
    {
        public event Action OnOpenThemesClicked;
        public event Action<Theme> OnThemeClicked;
        /// <summary>Raised to edit the current theme, or to make a new one from it.</summary>
        public event Action OnEditThemeClicked;
        /// <summary>Raised on every change in the editor, before anything is saved.</summary>
        public event Action<Theme> OnThemeEdited;
        public event Action<Theme> OnThemeSaved;
        public event Action<Theme> OnThemeDeleted;
        public event Action OnThemeEditCancelled;

        private const int ThemeColumns = 3;
        private const int GradientSteps = 64;

        private static readonly string[] SlotLabels =
        {
            "Background", "Frame", "Board", "Light points", "Dark points", "Light checkers", "Dark checkers", "Accent"
        };

        private class ThemeCell
        {
            public Button Button;
            public Outline Outline;
            public Text Name;
            public ThemePreview Preview;
            public Theme Theme;
        }

        private class ColorSlider
        {
            public Slider Slider;
            public Text Value;
            public Texture2D Gradient;
        }

        private Text _themeButtonLabel;

        private GameObject _themesModal;
        private readonly List<ThemeCell> _themeCells = new List<ThemeCell>();
        private Button _editThemeButton;
        private Text _editThemeLabel;
        private Text _themesHelp;

        private GameObject _themeEditorModal;
        private InputField _themeName;
        private ThemePreview _editorPreview;
        private readonly List<(Image chip, Outline outline)> _slotButtons = new List<(Image, Outline)>();
        private ColorSlider _hueSlider;
        private ColorSlider _saturationSlider;
        private ColorSlider _brightnessSlider;
        private InputField _themeHex;
        private Text _themeProblem;
        private Button _deleteThemeButton;

        private Theme _editedTheme;
        private ThemeSlot _editedSlot;

        private bool IsThemeModalOpen => _themesModal != null && (_themesModal.activeSelf || _themeEditorModal.activeSelf);

        public void SetThemeName(string name)
        {
            BuildUIIfNeeded();
            _themeButtonLabel.text = name;
        }

        // ------------------------------------------------------------------
        // Opening and closing
        // ------------------------------------------------------------------

        public void ShowThemes(ThemeCollection themes)
        {
            BuildUIIfNeeded();
            List<Theme> all = themes.All.ToList();
            for (int i = 0; i < _themeCells.Count; i++)
            {
                ThemeCell cell = _themeCells[i];
                bool isUsed = i < all.Count;
                cell.Button.gameObject.SetActive(isUsed);
                if (!isUsed) continue;

                bool isCurrent = all[i].Id == themes.Current.Id;
                cell.Theme = all[i];
                cell.Name.text = all[i].Name;
                cell.Name.Paint(isCurrent ? Palette.AccentBright : Palette.TextCream);
                cell.Outline.Paint(isCurrent ? Palette.AccentBright : Palette.ButtonLight);
                cell.Outline.effectDistance = isCurrent ? new Vector2(3f, -3f) : new Vector2(1.4f, -1.4f);
                cell.Preview.Show(all[i]);
            }

            bool isOwn = themes.IsOwn(themes.Current);
            bool canEdit = isOwn || themes.HasRoom;
            _editThemeLabel.text = isOwn ? "EDIT THIS THEME" : "MAKE YOUR OWN";
            SetButtonInteractable(_editThemeButton, canEdit);
            _themesHelp.text = !canEdit ? $"You have {ThemeCollection.MaxOwn} themes of your own. Delete one to make another."
                             : isOwn ? ""
                             : $"Your own theme starts as a copy of {themes.Current.Name}.";

            _themeEditorModal.SetActive(false);
            _themesModal.SetActive(true);
        }

        public void ShowThemeEditor(Theme theme, bool canDelete)
        {
            _editedTheme = theme;
            _themeName.text = theme.Name;
            _deleteThemeButton.gameObject.SetActive(canDelete);
            _themesModal.SetActive(false);
            _themeEditorModal.SetActive(true);
            SelectSlot(ThemeSlot.Board);
        }

        /// <summary>Goes one step back in the theme screens. Returns false when none is open.</summary>
        private bool CloseThemeModal()
        {
            if (!IsThemeModalOpen) return false;
            if (_confirmModal.activeSelf) HideConfirm();
            else if (_themeEditorModal.activeSelf) OnThemeEditCancelled?.Invoke();
            else _themesModal.SetActive(false);
            return true;
        }

        /// <summary>Leaves the theme screens at once, for when a match starts by itself. Unsaved changes are undone.</summary>
        private void LeaveThemes()
        {
            if (_themeEditorModal.activeSelf) OnThemeEditCancelled?.Invoke();
            _themesModal.SetActive(false);
        }

        // ------------------------------------------------------------------
        // Construction
        // ------------------------------------------------------------------

        private void BuildThemeViews()
        {
            BuildThemesModal();
            BuildThemeEditor();
        }

        private void BuildThemesModal()
        {
            _themesModal = CreateFullscreenDimmer("ThemesModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_themesModal.transform, "ThemesCard", new Vector2(730f, 780f), Palette.PanelCard.WithAlpha(1f), Palette.Accent, 2.2f);
            CreateText(card, "ThemesTitle", "THEMES", 32, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 350f), new Vector2(600f, 46f), TextAnchor.MiddleCenter);

            for (int i = 0; i < Themes.BuiltIn.Length + ThemeCollection.MaxOwn; i++)
            {
                var position = new Vector2((i % ThemeColumns - 1) * 232f, 264f - i / ThemeColumns * 114f);
                _themeCells.Add(BuildThemeCell(card, i, position));
            }

            _themesHelp = CreateText(card, "ThemesHelp", "", 16, FontStyle.Italic, Palette.TextMuted,
                new Vector2(0f, -274f), new Vector2(680f, 26f), TextAnchor.MiddleCenter);
            _editThemeButton = CreateButton(card, "BtnEditTheme", "", new Vector2(-122f, -334f), new Vector2(230f, 54f),
                Palette.ButtonGo, Palette.TextCream, 18, () => OnEditThemeClicked?.Invoke(), outlineColor: Palette.ButtonGoEdge);
            _editThemeLabel = _editThemeButton.GetComponentInChildren<Text>();
            CreateButton(card, "BtnCloseThemes", "DONE", new Vector2(122f, -334f), new Vector2(230f, 54f),
                Palette.Accent, Palette.PanelCard, 20, () => _themesModal.SetActive(false), outlineColor: Palette.AccentBright);

            _themesModal.SetActive(false);
        }

        private ThemeCell BuildThemeCell(Transform parent, int index, Vector2 position)
        {
            var cell = new ThemeCell();
            cell.Button = CreateButton(parent, $"BtnTheme{index}", "", position, new Vector2(222f, 104f),
                Palette.ButtonDark, Palette.TextCream, 16, () => OnThemeClicked?.Invoke(cell.Theme), outlineColor: Palette.ButtonLight);
            cell.Outline = cell.Button.GetComponent<Outline>();
            cell.Name = cell.Button.GetComponentInChildren<Text>();
            cell.Name.supportRichText = false;
            cell.Name.rectTransform.offsetMax = new Vector2(-6f, -76f);
            cell.Preview = new ThemePreview(CreateGroup(cell.Button.transform, "Preview"), new Vector2(210f, 68f), pointsPerSide: 4,
                _roundedSprite, _circleSprite);
            cell.Preview.Root.anchoredPosition = new Vector2(0f, 13f);
            return cell;
        }

        private void BuildThemeEditor()
        {
            _themeEditorModal = CreateFullscreenDimmer("ThemeEditorModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_themeEditorModal.transform, "ThemeEditorCard", new Vector2(730f, 780f), Palette.PanelCard.WithAlpha(1f), Palette.Accent, 2.2f);
            CreateText(card, "ThemeEditorTitle", "YOUR THEME", 28, FontStyle.Bold, Palette.AccentBright,
                new Vector2(-185f, 346f), new Vector2(300f, 44f), TextAnchor.MiddleLeft);
            _themeName = CreateInputField(card, "ThemeName", "", "Name", new Vector2(165f, 346f), new Vector2(340f, 46f));
            _themeName.characterLimit = Theme.MaxNameLength;

            _editorPreview = new ThemePreview(CreateGroup(card, "Preview"), new Vector2(670f, 210f), pointsPerSide: 6, _roundedSprite, _circleSprite);
            _editorPreview.Root.anchoredPosition = new Vector2(0f, 204f);

            for (int i = 0; i < Theme.SlotCount; i++)
            {
                var slot = (ThemeSlot)i;
                Button button = CreateButton(card, $"BtnSlot{slot}", SlotLabels[i],
                    new Vector2((i % 4 - 1.5f) * 169f, i < 4 ? 66f : 14f), new Vector2(163f, 44f),
                    Palette.ButtonDark, Palette.TextCream, 15, () => SelectSlot(slot), outlineColor: Palette.ButtonLight);
                button.GetComponentInChildren<Text>().rectTransform.offsetMin = new Vector2(38f, 3f);

                RectTransform chip = CreateGroup(button.transform, "Chip");
                chip.anchorMin = chip.anchorMax = new Vector2(0f, 0.5f);
                chip.anchoredPosition = new Vector2(23f, 0f);
                chip.sizeDelta = new Vector2(24f, 24f);
                var image = chip.gameObject.AddComponent<Image>();
                image.sprite = _circleSprite;
                image.raycastTarget = false;
                AddOutline(chip.gameObject, Palette.TextMuted, 1f);
                _slotButtons.Add((image, button.GetComponent<Outline>()));
            }

            _hueSlider = BuildColorSlider(card, "Hue", -46f);
            _saturationSlider = BuildColorSlider(card, "Strength", -96f);
            _brightnessSlider = BuildColorSlider(card, "Brightness", -146f);

            CreateText(card, "HexLabel", "Color code", 17, FontStyle.Bold, Palette.TextCream,
                new Vector2(-260f, -202f), new Vector2(150f, 30f), TextAnchor.MiddleLeft);
            _themeHex = CreateInputField(card, "ThemeHex", "", "#1F5A3E", new Vector2(-95f, -202f), new Vector2(160f, 46f));
            _themeHex.characterLimit = 7;
            _themeHex.onEndEdit.AddListener(HandleHexEntered);

            _themeProblem = CreateText(card, "ThemeProblem", "", 16, FontStyle.Normal, Palette.HighlightSelect,
                new Vector2(0f, -258f), new Vector2(670f, 26f), TextAnchor.MiddleCenter);

            _deleteThemeButton = CreateButton(card, "BtnDeleteTheme", "DELETE", new Vector2(-226f, -330f), new Vector2(210f, 54f),
                Palette.ButtonDanger, Palette.TextCream, 18, ConfirmDeletingTheme, outlineColor: Palette.HighlightDanger);
            CreateButton(card, "BtnCancelTheme", "CANCEL", new Vector2(0f, -330f), new Vector2(210f, 54f),
                Palette.ButtonMid, Palette.TextCream, 18, () => OnThemeEditCancelled?.Invoke(), outlineColor: Palette.ButtonLight);
            CreateButton(card, "BtnSaveTheme", "SAVE", new Vector2(226f, -330f), new Vector2(210f, 54f),
                Palette.Accent, Palette.PanelCard, 20, SaveEditedTheme, outlineColor: Palette.AccentBright);

            _themeEditorModal.SetActive(false);
        }

        private ColorSlider BuildColorSlider(Transform card, string label, float y)
        {
            CreateText(card, $"{label}Label", label, 17, FontStyle.Bold, Palette.TextCream,
                new Vector2(-260f, y), new Vector2(150f, 30f), TextAnchor.MiddleLeft);
            Slider slider = CreateSlider(card, $"{label}Slider", new Vector2(30f, y), new Vector2(430f, 40f), _ => HandleSliderMoved());
            slider.fillRect.gameObject.SetActive(false);

            var gradient = new Texture2D(GradientSteps, 1, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            Sprite sprite = Sprite.Create(gradient, new Rect(0f, 0f, GradientSteps, 1f), new Vector2(0.5f, 0.5f));
            _runtimeSprites.Add(sprite);
            var background = slider.transform.Find("Background").GetComponent<Image>();
            background.sprite = sprite;
            background.type = Image.Type.Simple;
            background.Paint(Palette.WhiteTint);

            return new ColorSlider
            {
                Slider = slider,
                Gradient = gradient,
                Value = CreateText(card, $"{label}Value", "", 17, FontStyle.Bold, Palette.AccentBright,
                    new Vector2(300f, y), new Vector2(80f, 30f), TextAnchor.MiddleRight)
            };
        }

        // ------------------------------------------------------------------
        // Editing
        // ------------------------------------------------------------------

        private void SelectSlot(ThemeSlot slot)
        {
            _editedSlot = slot;
            for (int i = 0; i < _slotButtons.Count; i++)
            {
                bool isSelected = i == (int)slot;
                _slotButtons[i].outline.Paint(isSelected ? Palette.HighlightSelect : Palette.ButtonLight);
                _slotButtons[i].outline.effectDistance = isSelected ? new Vector2(3f, -3f) : new Vector2(1.4f, -1.4f);
            }
            MoveSlidersTo(_editedTheme[slot]);
            RefreshEditor();
        }

        private void MoveSlidersTo(Color color)
        {
            Color.RGBToHSV(color, out float h, out float s, out float v);
            // Grays have no hue and black has no strength either, so those sliders stay where they are.
            if (s > 0f) _hueSlider.Slider.SetValueWithoutNotify(h);
            if (v > 0f) _saturationSlider.Slider.SetValueWithoutNotify(s);
            _brightnessSlider.Slider.SetValueWithoutNotify(v);
        }

        private void HandleSliderMoved()
        {
            ChangeColor(Color.HSVToRGB(_hueSlider.Slider.value, _saturationSlider.Slider.value, _brightnessSlider.Slider.value));
        }

        private void HandleHexEntered(string text)
        {
            if (ColorMath.TryParseHex(text, out Color color))
            {
                MoveSlidersTo(color);
                ChangeColor(color);
            }
            else
            {
                RefreshEditor();
            }
        }

        private void ChangeColor(Color color)
        {
            _editedTheme = _editedTheme.With(_editedSlot, color);
            RefreshEditor();
            OnThemeEdited?.Invoke(_editedTheme);
        }

        private void RefreshEditor()
        {
            _editorPreview.Show(_editedTheme);
            for (int i = 0; i < _slotButtons.Count; i++) _slotButtons[i].chip.color = _editedTheme[(ThemeSlot)i];
            _themeHex.SetTextWithoutNotify(ColorMath.ToHex(_editedTheme[_editedSlot]));
            _themeProblem.text = _editedTheme.FindProblem() ?? "";

            float h = _hueSlider.Slider.value, s = _saturationSlider.Slider.value, v = _brightnessSlider.Slider.value;
            _hueSlider.Value.text = $"{Mathf.RoundToInt(h * 360f)}°";
            _saturationSlider.Value.text = $"{Mathf.RoundToInt(s * 100f)}%";
            _brightnessSlider.Value.text = $"{Mathf.RoundToInt(v * 100f)}%";
            DrawGradient(_hueSlider, t => Color.HSVToRGB(t, 0.85f, 0.95f));
            DrawGradient(_saturationSlider, t => Color.HSVToRGB(h, t, Mathf.Max(v, 0.25f)));
            DrawGradient(_brightnessSlider, t => Color.HSVToRGB(h, s, t));
        }

        private static void DrawGradient(ColorSlider slider, Func<float, Color> colorAt)
        {
            for (int x = 0; x < GradientSteps; x++) slider.Gradient.SetPixel(x, 0, colorAt(x / (GradientSteps - 1f)));
            slider.Gradient.Apply(false);
        }

        private void SaveEditedTheme()
        {
            OnThemeSaved?.Invoke(_editedTheme.Named(_editedTheme.Id, ThemeCollection.CleanName(_themeName.text)));
        }

        private void ConfirmDeletingTheme()
        {
            ShowConfirm("DELETE THIS THEME?", "It can't be brought back.", "DELETE", () => OnThemeDeleted?.Invoke(_editedTheme));
        }
    }
}
