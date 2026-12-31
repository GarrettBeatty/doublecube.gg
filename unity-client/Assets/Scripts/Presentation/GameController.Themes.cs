using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Services;

namespace DoubleCube.Presentation
{
    /// <summary>Choosing a theme, and making one.</summary>
    public partial class GameController
    {
        // Redrawing the checkers and felt on every step of a slider would make it stutter.
        private const float RepaintDelay = 0.12f;

        private ThemeCollection _themes;
        private float? _repaintTime;

        private void WireThemeEvents(bool subscribe)
        {
            if (_hud == null) return;
            if (subscribe)
            {
                _hud.OnOpenThemesClicked += HandleOpenThemes;
                _hud.OnThemeClicked += HandleThemeClicked;
                _hud.OnEditThemeClicked += HandleEditTheme;
                _hud.OnThemeEdited += PreviewTheme;
                _hud.OnThemeSaved += HandleThemeSaved;
                _hud.OnThemeDeleted += HandleThemeDeleted;
                _hud.OnThemeEditCancelled += HandleThemeEditCancelled;
            }
            else
            {
                _hud.OnOpenThemesClicked -= HandleOpenThemes;
                _hud.OnThemeClicked -= HandleThemeClicked;
                _hud.OnEditThemeClicked -= HandleEditTheme;
                _hud.OnThemeEdited -= PreviewTheme;
                _hud.OnThemeSaved -= HandleThemeSaved;
                _hud.OnThemeDeleted -= HandleThemeDeleted;
                _hud.OnThemeEditCancelled -= HandleThemeEditCancelled;
            }
        }

        private void LoadTheme()
        {
            _themes = ThemeStore.Load();
            ShowCurrentTheme();
        }

        private void UpdateTheme()
        {
            if (_repaintTime == null || Time.unscaledTime < _repaintTime) return;
            _repaintTime = null;
            SpriteFactory2D.RepaintThemed();
        }

        private void ShowCurrentTheme()
        {
            _repaintTime = null;
            ThemePainter.Apply(_themes.Current);
            SpriteFactory2D.RepaintThemed();
            _hud.SetThemeName(_themes.Current.Name);
        }

        private void PreviewTheme(Theme theme)
        {
            ThemePainter.Apply(theme);
            _repaintTime ??= Time.unscaledTime + RepaintDelay;
        }

        private void HandleOpenThemes()
        {
            _audio.PlayUiClick();
            _hud.ShowThemes(_themes);
        }

        private void HandleThemeClicked(Theme theme)
        {
            _audio.PlayUiClick();
            _themes.Select(theme);
            SaveAndShowThemes();
        }

        /// <summary>Edits the player's own theme, or a copy when the current one came with the game.</summary>
        private void HandleEditTheme()
        {
            _audio.PlayUiClick();
            bool isOwn = _themes.IsOwn(_themes.Current);
            if (!isOwn && !_themes.HasRoom) return;
            _hud.ShowThemeEditor(isOwn ? _themes.Current : _themes.CreateCopy(_themes.Current), canDelete: isOwn);
        }

        private void HandleThemeSaved(Theme theme)
        {
            _audio.PlayUiClick();
            _themes.Save(theme);
            SaveAndShowThemes();
        }

        private void HandleThemeDeleted(Theme theme)
        {
            _themes.Delete(theme);
            SaveAndShowThemes();
        }

        private void HandleThemeEditCancelled()
        {
            _audio.PlayUiClick();
            ShowCurrentTheme();
            _hud.ShowThemes(_themes);
        }

        private void SaveAndShowThemes()
        {
            ThemeStore.Save(_themes);
            ShowCurrentTheme();
            _hud.ShowThemes(_themes);
        }
    }
}
