using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Presentation
{
    /// <summary>Draws dotted, arrow-tipped paths between board positions, reusing its sprites between draws.</summary>
    public class MovePathRenderer
    {
        private const float DotSpacing = 0.30f;
        private const float DotDiameter = 0.13f;
        private const float StopDiameter = 0.30f;
        private static readonly Vector2 ArrowSize = new Vector2(0.34f, 0.36f);

        private readonly Transform _root;
        private readonly int _sortingOrder;
        private readonly float _bowTowardY;
        private readonly List<SpriteRenderer> _dots = new List<SpriteRenderer>();
        private readonly List<SpriteRenderer> _arrows = new List<SpriteRenderer>();
        private int _dotsUsed;
        private int _arrowsUsed;

        /// <param name="bowTowardY">Paths curve toward this height, the middle of the board, to stay clear of the stacks.</param>
        public MovePathRenderer(string name, Transform parent, int sortingOrder, float bowTowardY)
        {
            _root = new GameObject(name).transform;
            _root.SetParent(parent, false);
            _sortingOrder = sortingOrder;
            _bowTowardY = bowTowardY;
        }

        public void SetVisible(bool visible)
        {
            _root.gameObject.SetActive(visible);
        }

        public void Clear()
        {
            for (int i = 0; i < _dotsUsed; i++) _dots[i].gameObject.SetActive(false);
            for (int i = 0; i < _arrowsUsed; i++) _arrows[i].gameObject.SetActive(false);
            _dotsUsed = 0;
            _arrowsUsed = 0;
        }

        public void AddStop(Vector3 position, PaletteColor color)
        {
            PlaceDot(position, StopDiameter, color);
        }

        public void AddLeg(Vector3 start, Vector3 end, PaletteColor color, bool withArrow)
        {
            Vector3 control = (start + end) * 0.5f;
            control.y = Mathf.Lerp(control.y, _bowTowardY, 0.9f);

            float length = Vector3.Distance(start, control) + Vector3.Distance(control, end);
            int steps = Mathf.Max(4, Mathf.RoundToInt(length / DotSpacing));
            int lastDot = withArrow ? steps - 2 : steps - 1;
            for (int i = 1; i <= lastDot; i++)
            {
                PlaceDot(CurvePoint(start, control, end, i / (float)steps), DotDiameter, color);
            }

            if (withArrow)
                PlaceArrow(CurvePoint(start, control, end, (steps - 0.6f) / steps), end - control, color);
        }

        private void PlaceDot(Vector3 position, float diameter, PaletteColor color)
        {
            SpriteRenderer dot = Take(_dots, ref _dotsUsed, "Dot", SpriteFactory2D.GetCircleSprite(128), _sortingOrder);
            dot.Paint(color);
            dot.transform.localPosition = position;
            SetWorldSize(dot, new Vector2(diameter, diameter));
        }

        private void PlaceArrow(Vector3 position, Vector3 direction, PaletteColor color)
        {
            SpriteRenderer arrow = Take(_arrows, ref _arrowsUsed, "Arrow",
                SpriteFactory2D.GetTrianglePointSprite(128, 512, pointUp: true), _sortingOrder + 1);
            arrow.Paint(color);
            arrow.transform.localPosition = position;
            arrow.transform.localRotation = Quaternion.Euler(0f, 0f, Mathf.Atan2(direction.y, direction.x) * Mathf.Rad2Deg - 90f);
            SetWorldSize(arrow, ArrowSize);
        }

        private SpriteRenderer Take(List<SpriteRenderer> pool, ref int used, string name, Sprite sprite, int sortingOrder)
        {
            if (used == pool.Count)
            {
                var go = new GameObject($"{name}_{pool.Count:00}");
                go.transform.SetParent(_root, false);
                var created = go.AddComponent<SpriteRenderer>();
                created.sprite = sprite;
                created.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
                created.sortingOrder = sortingOrder;
                pool.Add(created);
            }

            SpriteRenderer renderer = pool[used++];
            renderer.gameObject.SetActive(true);
            return renderer;
        }

        private static void SetWorldSize(SpriteRenderer renderer, Vector2 size)
        {
            Vector3 spriteSize = renderer.sprite.bounds.size;
            renderer.transform.localScale = new Vector3(size.x / spriteSize.x, size.y / spriteSize.y, 1f);
        }

        private static Vector3 CurvePoint(Vector3 a, Vector3 control, Vector3 b, float t)
        {
            return Vector3.Lerp(Vector3.Lerp(a, control, t), Vector3.Lerp(control, b, t), t);
        }
    }
}
