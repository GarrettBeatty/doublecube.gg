using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Presentation
{
    /// <summary>A short burst of confetti over the board when a player wins.</summary>
    public class WinCelebration : MonoBehaviour
    {
        private const int PieceCount = 70;
        private const float Lifetime = 2.6f;
        private const float Gravity = -7.5f;
        private const int SortingOrder = 60;

        private class Piece
        {
            public SpriteRenderer Renderer;
            public Vector3 Velocity;
            public float Spin;
        }

        private readonly List<Piece> _pieces = new List<Piece>(PieceCount);
        private float _timeLeft;

        public void Play()
        {
            BuildIfNeeded();
            _timeLeft = Lifetime;
            Color[] colors = { Palette.AccentBright, Palette.CheckerLight, Palette.HighlightValid, Palette.HighlightDanger, Palette.Accent };
            for (int i = 0; i < _pieces.Count; i++)
            {
                // Two fountains, from the bottom corners toward the middle.
                float side = i % 2 == 0 ? -1f : 1f;
                Piece piece = _pieces[i];
                piece.Renderer.transform.localPosition = new Vector3(side * 6.2f, -3.8f, 0f);
                piece.Renderer.color = colors[i % colors.Length];
                piece.Velocity = new Vector3(-side * Random.Range(1f, 6.5f), Random.Range(6f, 11f), 0f);
                piece.Spin = Random.Range(-540f, 540f);
                piece.Renderer.gameObject.SetActive(true);
            }
        }

        private void Update()
        {
            if (_timeLeft <= 0f) return;
            _timeLeft -= Time.deltaTime;
            float alpha = Mathf.Clamp01(_timeLeft / 0.7f);

            for (int i = 0; i < _pieces.Count; i++)
            {
                Piece piece = _pieces[i];
                piece.Velocity.y += Gravity * Time.deltaTime;
                piece.Velocity *= 1f - 0.5f * Time.deltaTime;
                piece.Renderer.transform.localPosition += piece.Velocity * Time.deltaTime;
                piece.Renderer.transform.Rotate(0f, 0f, piece.Spin * Time.deltaTime);

                Color color = piece.Renderer.color;
                color.a = alpha;
                piece.Renderer.color = color;
                if (_timeLeft <= 0f) piece.Renderer.gameObject.SetActive(false);
            }
        }

        private void BuildIfNeeded()
        {
            if (_pieces.Count > 0) return;

            Sprite sprite = SpriteFactory2D.GetRoundedRectSprite(128, 24);
            Vector3 spriteSize = sprite.bounds.size;
            for (int i = 0; i < PieceCount; i++)
            {
                var go = new GameObject($"Confetti_{i:00}");
                go.transform.SetParent(transform, false);
                go.transform.localScale = new Vector3(0.13f / spriteSize.x, 0.24f / spriteSize.y, 1f);
                var renderer = go.AddComponent<SpriteRenderer>();
                renderer.sprite = sprite;
                renderer.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
                renderer.sortingOrder = SortingOrder;
                go.SetActive(false);
                _pieces.Add(new Piece { Renderer = renderer });
            }
        }
    }
}
