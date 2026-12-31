using UnityEngine;

namespace OpenBackgammon.Core
{
    /// <summary>
    /// Single-source color palette for the warm walnut-and-brass parlor visual style.
    /// </summary>
    public static class Palette
    {
        public static readonly Color WalnutDark = Hex("#3B2416");
        public static readonly Color WalnutMid = Hex("#5C3A21");
        public static readonly Color WalnutLight = Hex("#7A5033");

        public static readonly Color FeltEmerald = Hex("#234232");
        public static readonly Color FeltDark = Hex("#172C21");

        public static readonly Color PointLight = Hex("#C9A978");
        public static readonly Color PointDark = Hex("#7A3B2E");

        public static readonly Color CheckerIvory = Hex("#F3E9D2");
        public static readonly Color CheckerEbony = Hex("#1F1D1B");

        public static readonly Color BrassAccent = Hex("#C89B3C");
        public static readonly Color BrassBright = Hex("#E6C068");

        public static readonly Color HighlightValid = Hex("#5ED68A");
        public static readonly Color HighlightSelect = Hex("#F4C95D");
        public static readonly Color HighlightDanger = Hex("#D95B43");

        public static readonly Color TextCream = Hex("#F7EFE0");
        public static readonly Color TextMuted = Hex("#B8AD9B");

        public static readonly Color PanelBg = Hex("#16261E", 0.94f);
        public static readonly Color PanelCard = Hex("#231710", 0.96f);

        public static readonly Color ShadowSlate = Hex("#1E262C");
        public static readonly Color SkyTop = Hex("#1A272E");
        public static readonly Color SkyHorizon = Hex("#2B3B3A");
        public static readonly Color GroundWarm = Hex("#2E1E14");

        public static readonly Color KeyLightWarm = Hex("#FFE8C8");
        public static readonly Color RimLightCool = Hex("#B8D4E8");

        /// <summary>
        /// Parses a 6-digit hex color string (with or without leading '#') into a UnityEngine.Color.
        /// </summary>
        public static Color Hex(string hex, float alpha = 1f)
        {
            if (string.IsNullOrEmpty(hex))
                return new Color(1f, 0f, 1f, alpha);

            if (hex[0] == '#')
                hex = hex.Substring(1);

            if (hex.Length >= 6 &&
                int.TryParse(hex.Substring(0, 2), System.Globalization.NumberStyles.HexNumber, null, out int r) &&
                int.TryParse(hex.Substring(2, 2), System.Globalization.NumberStyles.HexNumber, null, out int g) &&
                int.TryParse(hex.Substring(4, 2), System.Globalization.NumberStyles.HexNumber, null, out int b))
            {
                return new Color(r / 255f, g / 255f, b / 255f, alpha);
            }

            return new Color(1f, 0f, 1f, alpha);
        }
    }
}
