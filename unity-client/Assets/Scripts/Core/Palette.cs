using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>
    /// Every color in the game, by its job. Players choose the eight colors of a <see cref="Theme"/>; the rest follow
    /// from those. Each shade is given as it looks in the original Walnut theme, and other themes get one that relates
    /// to their own color in the same way.
    /// </summary>
    public static class Palette
    {
        /// <summary>Goes up with every theme change, so that colors know to look themselves up again.</summary>
        public static int Version { get; private set; }

        public static Theme Current { get; private set; } = Themes.Walnut;

        /// <summary>Changes the values only. To recolor what is on screen as well, use ThemePainter.Apply.</summary>
        public static void Use(Theme theme)
        {
            Current = theme;
            Version++;
        }

        // Text is light in every theme, so the menus and buttons below are kept dark enough for it.
        public static readonly PaletteColor TextCream = Fixed("#FAF4E8");
        public static readonly PaletteColor TextMuted = Fixed("#C2B7A6");

        // These have a meaning, so they stay the same.
        public static readonly PaletteColor HighlightValid = Fixed("#5AE08E");
        public static readonly PaletteColor HighlightSelect = Fixed("#F7CF63");
        public static readonly PaletteColor HighlightDanger = Fixed("#E65C47");
        public static readonly PaletteColor ButtonDanger = Fixed("#923D30");

        // Menus
        public static readonly PaletteColor PanelCard = Behind(TextCream, 9f, Shade(ThemeSlot.Table, "#1D140E", 0.95f));
        public static readonly PaletteColor PanelBg = Behind(TextCream, 9f, Shade(ThemeSlot.Board, "#12261C", 0.92f));
        public static readonly PaletteColor ScrimDark = Behind(TextCream, 14f, Shade(ThemeSlot.Table, "#0B110E", 0.62f));
        public static readonly PaletteColor ButtonDark = Behind(TextCream, 9f, Shade(ThemeSlot.Frame, "#3A2214"));
        public static readonly PaletteColor ButtonMid = Behind(TextCream, 7f, Shade(ThemeSlot.Frame, "#5D3820"));
        public static readonly PaletteColor ButtonLight = Behind(TextCream, 5f, Shade(ThemeSlot.Frame, "#825334"));
        public static readonly PaletteColor ButtonGo = Behind(TextCream, 5f, Shade(ThemeSlot.Board, "#1F5A3E"));
        public static readonly PaletteColor ButtonGoEdge = Shade(ThemeSlot.Board, "#5AE08E");
        public static readonly PaletteColor Accent = InFrontOf(PanelCard, 5f, Shade(ThemeSlot.Accent, "#D4A543"));
        public static readonly PaletteColor AccentBright = InFrontOf(PanelCard, 7f, Shade(ThemeSlot.Accent, "#F0CA72"));

        // Board. The wood tints are for wood_grain, a neutral texture with an average brightness of 0.7.
        public static readonly PaletteColor Table = Shade(ThemeSlot.Table, "#261A12");
        public static readonly PaletteColor FrameTint = Shade(ThemeSlot.Frame, new Color(0.3025f, 0.1388f, 0.0499f));
        public static readonly PaletteColor BarTint = Shade(ThemeSlot.Frame, new Color(0.1853f, 0.0550f, 0.0090f));
        public static readonly PaletteColor DividerTint = Shade(ThemeSlot.Frame, new Color(0.0849f, 0.0157f, 0.0028f));
        public static readonly PaletteColor FrameRim = Shade(ThemeSlot.Frame, "#3A2214");
        public static readonly PaletteColor FrameText = new PaletteColor(FindFrameText);
        public static readonly PaletteColor Trim = Shade(ThemeSlot.Accent, "#D4A543");
        public static readonly PaletteColor TrimBright = Shade(ThemeSlot.Accent, "#F0CA72");
        public static readonly PaletteColor Felt = Shade(ThemeSlot.Board, "#1F5A3E");
        public static readonly PaletteColor FeltDark = Shade(ThemeSlot.Board, "#143E2A");
        public static readonly PaletteColor FeltShadow = Shade(ThemeSlot.Board, "#131D1A");
        public static readonly PaletteColor PointLight = Shade(ThemeSlot.LightPoints, "#E2CAA0");
        public static readonly PaletteColor PointDark = Shade(ThemeSlot.DarkPoints, "#923D30");

        // Checkers
        public static readonly PaletteColor CheckerLight = Shade(ThemeSlot.LightCheckers, "#F7F0E0");
        public static readonly PaletteColor CheckerLightShade = Shade(ThemeSlot.LightCheckers, "#E2CAA0");
        public static readonly PaletteColor CheckerLightDeep = Shade(ThemeSlot.LightCheckers, "#825334");
        public static readonly PaletteColor CheckerLightRim = Shade(ThemeSlot.LightCheckers, "#5D3820");
        public static readonly PaletteColor CheckerDark = Shade(ThemeSlot.DarkCheckers, "#28272A");
        public static readonly PaletteColor CheckerDarkShade = Shade(ThemeSlot.DarkCheckers, "#131D1A");
        public static readonly PaletteColor CheckerDarkDeep = Shade(ThemeSlot.DarkCheckers, "#0B110E");

        // The dice look the same in every theme, so they are always easy to read.
        public static readonly PaletteColor Die = Fixed("#F7F0E0");
        public static readonly PaletteColor DieShade = Fixed("#E2CAA0");
        public static readonly PaletteColor DieRim = Fixed("#5D3820");
        public static readonly PaletteColor DiePip = Fixed("#28272A");
        public static readonly PaletteColor DiePipDeep = Fixed("#131D1A");

        // Light and shadow
        public static readonly PaletteColor KeyLightWarm = Fixed("#FFE8C8");
        public static readonly PaletteColor RimLightCool = Fixed("#B8D4E8");
        public static readonly PaletteColor WhiteTint = Fixed("#FFFFFF");
        public static readonly PaletteColor ShadowSoft = Fixed("#000000", 0.42f);
        public static readonly PaletteColor Transparent = Fixed("#000000", 0f);

        private static PaletteColor Fixed(string hex, float alpha = 1f)
        {
            Color color = ColorMath.Hex(hex, alpha);
            return new PaletteColor(() => color);
        }

        private static PaletteColor Shade(ThemeSlot slot, string inWalnut, float alpha = 1f)
        {
            return Shade(slot, ColorMath.Hex(inWalnut, alpha));
        }

        private static PaletteColor Shade(ThemeSlot slot, Color inWalnut)
        {
            return new PaletteColor(() => ColorMath.ShadeLike(Current[slot], Themes.Walnut[slot], inWalnut));
        }

        private static PaletteColor Behind(PaletteColor text, float contrast, PaletteColor background)
        {
            return new PaletteColor(() => ColorMath.DarkenUntilReadable(background, text, contrast));
        }

        private static PaletteColor InFrontOf(PaletteColor background, float contrast, PaletteColor color)
        {
            return new PaletteColor(() => ColorMath.LightenUntilReadable(color, background, contrast));
        }

        private static Color FindFrameText()
        {
            Color frame = Current[ThemeSlot.Frame];
            return ColorMath.Contrast(frame, TextMuted) >= 3f ? TextMuted : Color.black;
        }
    }
}
