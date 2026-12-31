using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Colors things on screen, and remembers what it colored so that a new theme shows everywhere at once.
    /// Anything whose color comes from the <see cref="Palette"/> should be colored with Paint.
    /// </summary>
    public static class ThemePainter
    {
        private static readonly Dictionary<Object, PaletteColor> Painted = new Dictionary<Object, PaletteColor>();
        private static readonly List<Object> Destroyed = new List<Object>();

        public static void Paint(this Graphic target, PaletteColor color) => PaintNew(target, color);
        public static void Paint(this Shadow target, PaletteColor color) => PaintNew(target, color);
        public static void Paint(this SpriteRenderer target, PaletteColor color) => PaintNew(target, color);
        public static void Paint(this TextMesh target, PaletteColor color) => PaintNew(target, color);
        public static void Paint(this Camera target, PaletteColor color) => PaintNew(target, color);

        /// <summary>
        /// Switches to a theme. The checkers, felt and cube have their colors drawn into them, which takes a moment;
        /// call <see cref="SpriteFactory2D.RepaintThemed"/> afterwards to redraw those.
        /// </summary>
        public static void Apply(Theme theme)
        {
            Palette.Use(theme);
            foreach (KeyValuePair<Object, PaletteColor> entry in Painted)
            {
                if (entry.Key == null) Destroyed.Add(entry.Key);
                else SetColor(entry.Key, entry.Value, keepAlpha: true);
            }
            foreach (Object target in Destroyed) Painted.Remove(target);
            Destroyed.Clear();
        }

        private static void PaintNew(Object target, PaletteColor color)
        {
            Painted[target] = color;
            SetColor(target, color, keepAlpha: false);
        }

        /// <param name="keepAlpha">Whether to leave alone how faded something currently is, such as a disabled button.</param>
        private static void SetColor(Object target, Color color, bool keepAlpha)
        {
            switch (target)
            {
                case Graphic graphic:
                    if (keepAlpha) color.a = graphic.color.a;
                    graphic.color = color;
                    break;
                case Shadow shadow:
                    if (keepAlpha) color.a = shadow.effectColor.a;
                    shadow.effectColor = color;
                    break;
                case SpriteRenderer sprite:
                    if (keepAlpha) color.a = sprite.color.a;
                    sprite.color = color;
                    break;
                case TextMesh text:
                    if (keepAlpha) color.a = text.color.a;
                    text.color = color;
                    break;
                case Camera camera:
                    camera.backgroundColor = color;
                    break;
            }
        }
    }
}
