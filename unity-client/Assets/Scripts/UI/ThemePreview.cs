using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>A small picture of the board in a theme that doesn't have to be the current one.</summary>
    public class ThemePreview
    {
        public RectTransform Root { get; }

        private readonly Dictionary<ThemeSlot, List<Image>> _parts = new Dictionary<ThemeSlot, List<Image>>();
        private readonly List<Outline> _rings = new List<Outline>();
        private readonly Sprite _rounded;
        private readonly Sprite _circle;

        /// <param name="pointsPerSide">Points in each quarter of the board: 6 for a real one, fewer when it is tiny.</param>
        public ThemePreview(RectTransform root, Vector2 size, int pointsPerSide, Sprite rounded, Sprite circle)
        {
            Root = root;
            _rounded = rounded;
            _circle = circle;

            float rail = size.y * 0.09f;
            var frame = size - Vector2.one * rail * 1.4f;
            AddBox(ThemeSlot.Table, Vector2.zero, size);
            AddBox(ThemeSlot.Frame, Vector2.zero, frame);

            var half = new Vector2((frame.x - rail * 3f) * 0.5f, frame.y - rail * 2f);
            float pointWidth = half.x / pointsPerSide;
            float pointHeight = half.y * 0.42f;
            float checker = Mathf.Min(pointWidth * 0.86f, pointHeight * 0.44f);

            for (int side = -1; side <= 1; side += 2)
            {
                var center = new Vector2(side * (half.x + rail) * 0.5f, 0f);
                AddBox(ThemeSlot.Accent, center, half + Vector2.one * Mathf.Max(2f, rail * 0.3f), isFlat: true);
                AddBox(ThemeSlot.Board, center, half, isFlat: true);

                for (int i = 0; i < pointsPerSide; i++)
                {
                    float x = center.x + (i - (pointsPerSide - 1) * 0.5f) * pointWidth;
                    foreach (bool isTop in new[] { true, false })
                    {
                        float edge = isTop ? half.y * 0.5f : -half.y * 0.5f;
                        float inward = isTop ? -1f : 1f;
                        bool isLight = i % 2 == 0 == isTop;
                        Image point = AddPart(isLight ? ThemeSlot.LightPoints : ThemeSlot.DarkPoints,
                            new Vector2(x, edge + inward * pointHeight * 0.5f), new Vector2(pointWidth * 0.94f, pointHeight));
                        point.sprite = SpriteFactory2D.GetTrianglePointSprite(128, 512, pointUp: !isTop);

                        // A stack of each side's checkers in every half, on both colors of point.
                        if (i != 0 && i != pointsPerSide - 1) continue;
                        bool isLightChecker = (i == 0) == (side < 0) == isTop;
                        for (int n = 0; n < 2; n++)
                            AddChecker(isLightChecker, new Vector2(x, edge + inward * checker * (n + 0.55f)), checker);
                    }
                }
            }
        }

        public void Show(Theme theme)
        {
            foreach (KeyValuePair<ThemeSlot, List<Image>> part in _parts)
            {
                foreach (Image image in part.Value) image.color = theme[part.Key];
            }
            foreach (Outline ring in _rings) ring.effectColor = theme[ThemeSlot.Accent];
        }

        private void AddBox(ThemeSlot slot, Vector2 position, Vector2 size, bool isFlat = false)
        {
            Image image = AddPart(slot, position, size);
            if (isFlat) return;
            image.sprite = _rounded;
            image.type = Image.Type.Sliced;
            image.pixelsPerUnitMultiplier = 2f;
        }

        private void AddChecker(bool isLight, Vector2 position, float diameter)
        {
            Image image = AddPart(isLight ? ThemeSlot.LightCheckers : ThemeSlot.DarkCheckers, position, Vector2.one * diameter);
            image.sprite = _circle;
            if (isLight) return;
            // The real dark checkers have a ring in the accent color.
            var ring = image.gameObject.AddComponent<Outline>();
            ring.effectDistance = Vector2.one * Mathf.Max(0.6f, diameter * 0.03f);
            _rings.Add(ring);
        }

        private Image AddPart(ThemeSlot slot, Vector2 position, Vector2 size)
        {
            var go = new GameObject(slot.ToString());
            go.transform.SetParent(Root, false);
            var rect = go.AddComponent<RectTransform>();
            rect.anchoredPosition = position;
            rect.sizeDelta = size;
            var image = go.AddComponent<Image>();
            image.raycastTarget = false;
            if (!_parts.TryGetValue(slot, out List<Image> images)) _parts[slot] = images = new List<Image>();
            images.Add(image);
            return image;
        }
    }
}
