using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>
    /// Single-source color palette for the warm walnut-and-brass 2D parlor visual style.
    /// </summary>
    public static class Palette
    {
        public static readonly Color WalnutDark = Hex("#3A2214");
        public static readonly Color WalnutMid = Hex("#5D3820");
        public static readonly Color WalnutLight = Hex("#825334");

        public static readonly Color FeltEmerald = Hex("#1F5A3E");
        public static readonly Color FeltDark = Hex("#143E2A");

        public static readonly Color PointLight = Hex("#E2CAA0");
        public static readonly Color PointDark = Hex("#923D30");

        public static readonly Color CheckerIvory = Hex("#F7F0E0");
        public static readonly Color CheckerEbony = Hex("#28272A");

        public static readonly Color BrassAccent = Hex("#D4A543");
        public static readonly Color BrassBright = Hex("#F0CA72");

        public static readonly Color HighlightValid = Hex("#5AE08E");
        public static readonly Color HighlightSelect = Hex("#F7CF63");
        public static readonly Color HighlightDanger = Hex("#E65C47");

        public static readonly Color TextCream = Hex("#FAF4E8");
        public static readonly Color TextMuted = Hex("#C2B7A6");

        public static readonly Color PanelBg = Hex("#12261C", 0.92f);
        public static readonly Color PanelCard = Hex("#1D140E", 0.95f);
        public static readonly Color ScrimDark = Hex("#0B110E", 0.62f);

        public static readonly Color ShadowSlate = Hex("#131D1A");
        public static readonly Color SkyTop = Hex("#14221C");
        public static readonly Color SkyHorizon = Hex("#1F332B");
        public static readonly Color GroundWarm = Hex("#261A12");

        public static readonly Color KeyLightWarm = Hex("#FFE8C8");
        public static readonly Color RimLightCool = Hex("#B8D4E8");
        public static readonly Color WhiteTint = Hex("#FFFFFF");
        public static readonly Color Transparent = new Color(0f, 0f, 0f, 0f);
        public static readonly Color ShadowSoft = Hex("#000000", 0.42f);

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
