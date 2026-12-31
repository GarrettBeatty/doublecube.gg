using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>The colors a player can choose. The others are worked out from these in <see cref="Palette"/>.</summary>
    public enum ThemeSlot
    {
        Table,
        Frame,
        Board,
        LightPoints,
        DarkPoints,
        LightCheckers,
        DarkCheckers,
        Accent
    }

    /// <summary>A named set of colors for the board and the menus. It never changes; editing makes a new one.</summary>
    public sealed class Theme
    {
        public const int MaxNameLength = 18;
        public static readonly int SlotCount = Enum.GetValues(typeof(ThemeSlot)).Length;

        private readonly Color[] _colors;

        public string Id { get; }
        public string Name { get; }

        /// <param name="colors">One for each <see cref="ThemeSlot"/>, in order.</param>
        public Theme(string id, string name, IReadOnlyList<Color> colors)
        {
            if (colors.Count != SlotCount) throw new ArgumentException($"A theme needs {SlotCount} colors.", nameof(colors));
            Id = id;
            Name = name;
            _colors = new Color[SlotCount];
            for (int i = 0; i < SlotCount; i++) _colors[i] = new Color(colors[i].r, colors[i].g, colors[i].b);
        }

        public Color this[ThemeSlot slot] => _colors[(int)slot];

        public Theme With(ThemeSlot slot, Color color)
        {
            var colors = (Color[])_colors.Clone();
            colors[(int)slot] = color;
            return new Theme(Id, Name, colors);
        }

        public Theme Named(string id, string name)
        {
            return new Theme(id, name, _colors);
        }

        /// <summary>Points out checkers that would be hard to play with, or returns null when they're fine.</summary>
        public string FindProblem()
        {
            Color light = this[ThemeSlot.LightCheckers], dark = this[ThemeSlot.DarkCheckers];
            if (ColorMath.Contrast(light, dark) < 1.8f) return "The two sides' checkers are hard to tell apart.";
            if (ColorMath.Luminance(light) < ColorMath.Luminance(dark)) return "The light checkers are darker than the dark ones.";
            return null;
        }
    }
}
