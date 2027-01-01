using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace DoubleCube.Core
{
    /// <summary>The player's own themes, and which theme is in use.</summary>
    public sealed class ThemeCollection
    {
        public const int MaxOwn = 6;
        private const string OwnIdPrefix = "own-";

        private readonly List<Theme> _own = new List<Theme>();

        public IReadOnlyList<Theme> Own => _own;
        public Theme Current { get; private set; } = Themes.Default;
        public bool HasRoom => _own.Count < MaxOwn;

        public IEnumerable<Theme> All => Themes.BuiltIn.Concat(_own);

        public bool IsOwn(Theme theme)
        {
            return _own.Any(own => own.Id == theme.Id);
        }

        public void Select(Theme theme)
        {
            Current = theme;
        }

        /// <summary>A copy to edit. It isn't part of the collection until it is saved.</summary>
        public Theme CreateCopy(Theme source)
        {
            int number = 1;
            while (_own.Any(own => own.Id == OwnIdPrefix + number)) number++;
            return source.Named(OwnIdPrefix + number, $"My Theme {number}");
        }

        /// <summary>Adds or replaces one of the player's own themes, and starts using it.</summary>
        public void Save(Theme theme)
        {
            int index = _own.FindIndex(own => own.Id == theme.Id);
            if (index >= 0) _own[index] = theme;
            else if (HasRoom) _own.Add(theme);
            else throw new InvalidOperationException("There is no room for another theme.");
            Current = theme;
        }

        public void Delete(Theme theme)
        {
            _own.RemoveAll(own => own.Id == theme.Id);
            if (Current.Id == theme.Id) Current = Themes.Default;
        }

        // ------------------------------------------------------------------
        // Storage
        // ------------------------------------------------------------------

        [Serializable]
        private class SavedCollection
        {
            public string current;
            public List<SavedTheme> own = new List<SavedTheme>();
        }

        [Serializable]
        private class SavedTheme
        {
            public string id;
            public string name;
            /// <summary>Hex colors in the order of <see cref="ThemeSlot"/>.</summary>
            public string[] colors;
        }

        public string ToJson()
        {
            var saved = new SavedCollection { current = Current.Id };
            foreach (Theme theme in _own)
            {
                var colors = new string[Theme.SlotCount];
                for (int i = 0; i < colors.Length; i++) colors[i] = ColorMath.ToHex(theme[(ThemeSlot)i]);
                saved.own.Add(new SavedTheme { id = theme.Id, name = theme.Name, colors = colors });
            }
            return JsonUtility.ToJson(saved);
        }

        /// <summary>Reads what it can. Damaged themes are left out, and a missing choice becomes the default theme.</summary>
        public static ThemeCollection FromJson(string json)
        {
            var collection = new ThemeCollection();
            SavedCollection saved = null;
            try
            {
                if (!string.IsNullOrEmpty(json)) saved = JsonUtility.FromJson<SavedCollection>(json);
            }
            catch (ArgumentException)
            {
                // Not JSON at all: start over.
            }
            if (saved == null) return collection;

            foreach (SavedTheme theme in saved.own ?? new List<SavedTheme>())
            {
                if (collection.HasRoom && TryRead(theme, out Theme own) && !collection.IsOwn(own)) collection._own.Add(own);
            }
            collection.Current = collection.All.FirstOrDefault(theme => theme.Id == saved.current) ?? Themes.Default;
            return collection;
        }

        private static bool TryRead(SavedTheme saved, out Theme theme)
        {
            theme = null;
            if (saved?.id == null || !saved.id.StartsWith(OwnIdPrefix, StringComparison.Ordinal)) return false;
            if (saved.colors == null || saved.colors.Length != Theme.SlotCount) return false;

            var colors = new Color[Theme.SlotCount];
            for (int i = 0; i < colors.Length; i++)
            {
                if (!ColorMath.TryParseHex(saved.colors[i], out colors[i])) return false;
            }
            theme = new Theme(saved.id, CleanName(saved.name), colors);
            return true;
        }

        public static string CleanName(string name)
        {
            string clean = (name ?? "").Trim();
            if (clean.Length > Theme.MaxNameLength) clean = clean.Substring(0, Theme.MaxNameLength).TrimEnd();
            return clean.Length > 0 ? clean : "My Theme";
        }
    }
}
