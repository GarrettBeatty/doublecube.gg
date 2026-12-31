using System;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>
    /// A color by its job, such as "the accent". Used as a <see cref="Color"/> it gives the current theme's value, and
    /// anything that holds on to it can ask again after the theme changes.
    /// </summary>
    public sealed class PaletteColor
    {
        private readonly Func<Color> _find;
        private Color _value;
        private int _valueVersion = -1;

        public PaletteColor(Func<Color> find)
        {
            _find = find;
        }

        public Color Value
        {
            get
            {
                if (_valueVersion != Palette.Version)
                {
                    _value = _find();
                    _valueVersion = Palette.Version;
                }
                return _value;
            }
        }

        public static implicit operator Color(PaletteColor color)
        {
            return color.Value;
        }

        public PaletteColor WithAlpha(float alpha)
        {
            return new PaletteColor(() =>
            {
                Color color = Value;
                color.a = alpha;
                return color;
            });
        }

        public static PaletteColor Mix(PaletteColor a, PaletteColor b, float t)
        {
            return new PaletteColor(() => Color.Lerp(a, b, t));
        }
    }
}
