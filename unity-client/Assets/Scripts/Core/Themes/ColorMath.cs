using System.Globalization;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>Color conversions and the readability checks that themes rely on.</summary>
    public static class ColorMath
    {
        /// <summary>Reads a 6-digit hex color, with or without the leading '#'.</summary>
        public static bool TryParseHex(string text, out Color color)
        {
            color = Color.magenta;
            string hex = (text ?? "").Trim().TrimStart('#');
            if (hex.Length != 6 || !int.TryParse(hex, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out int rgb)) return false;
            color = new Color((rgb >> 16) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f);
            return true;
        }

        /// <summary>Like <see cref="TryParseHex"/>, but gives magenta when the text isn't a color.</summary>
        public static Color Hex(string text, float alpha = 1f)
        {
            TryParseHex(text, out Color color);
            color.a = alpha;
            return color;
        }

        public static string ToHex(Color color)
        {
            Color32 c = color;
            return $"#{c.r:X2}{c.g:X2}{c.b:X2}";
        }

        /// <summary>The WCAG contrast ratio, from 1 (the same) to 21 (black on white).</summary>
        public static float Contrast(Color a, Color b)
        {
            float la = Luminance(a), lb = Luminance(b);
            return (Mathf.Max(la, lb) + 0.05f) / (Mathf.Min(la, lb) + 0.05f);
        }

        public static float Luminance(Color c)
        {
            return 0.2126f * Linear(c.r) + 0.7152f * Linear(c.g) + 0.0722f * Linear(c.b);
        }

        private static float Linear(float v)
        {
            return v <= 0.04045f ? v / 12.92f : Mathf.Pow((v + 0.055f) / 1.055f, 2.4f);
        }

        /// <summary>Darkens a color, if it has to be, until light text stands out on it.</summary>
        public static Color DarkenUntilReadable(Color background, Color text, float contrast)
        {
            for (int i = 0; i < 60 && Contrast(background, text) < contrast; i++)
                background = Fade(background, Color.black);
            return background;
        }

        /// <summary>Lightens a color, if it has to be, until it stands out on a dark background.</summary>
        public static Color LightenUntilReadable(Color color, Color background, float contrast)
        {
            for (int i = 0; i < 60 && Contrast(color, background) < contrast; i++)
                color = Fade(color, Color.white);
            return color;
        }

        private static Color Fade(Color color, Color target)
        {
            Color faded = Color.Lerp(color, target, 0.08f);
            faded.a = color.a;
            return faded;
        }

        /// <summary>
        /// Finds the shade that relates to <paramref name="color"/> as <paramref name="sampleShade"/> relates to
        /// <paramref name="sample"/>: as much lighter or darker, and more or less vivid, but in the hue of the new color.
        /// </summary>
        public static Color ShadeLike(Color color, Color sample, Color sampleShade)
        {
            if (ToHex(color) == ToHex(sample)) return sampleShade;

            Color.RGBToHSV(color, out float h, out float s, out float v);
            Color.RGBToHSV(sample, out _, out float sampleS, out float sampleV);
            Color.RGBToHSV(sampleShade, out _, out float shadeS, out float shadeV);

            // Without the limit, a sample that is nearly gray would make every shade garish.
            float newS = Mathf.Min(s * shadeS / Mathf.Max(sampleS, 0.01f), s + 0.25f);
            Color shade = Color.HSVToRGB(h, Mathf.Clamp01(newS), Mathf.Clamp01(v * shadeV / Mathf.Max(sampleV, 0.01f)));
            shade.a = sampleShade.a;
            return shade;
        }
    }
}
