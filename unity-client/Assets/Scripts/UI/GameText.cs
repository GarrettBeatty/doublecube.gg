using UnityEngine;
using UnityEngine.UI;
#if UNITY_WEBGL && !UNITY_EDITOR
using System;
using System.Runtime.InteropServices;
using DoubleCube.Core;
#endif

namespace DoubleCube.UI
{
    /// <summary>
    /// Text in the game's font. In a browser, text with characters the font lacks, such as a name in Arabic or Chinese,
    /// is drawn by the browser instead. On other platforms Unity borrows missing characters from the system's fonts.
    /// </summary>
    public sealed class GameText : Text
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        private const int HeaderBytes = 16;

        [DllImport("__Internal")]
        private static extern IntPtr OB_DrawText(string text, float width, float height, float maxSize, float minSize,
            bool bold, bool italic, int alignX, int alignY, bool wraps);

        [DllImport("__Internal")]
        private static extern void OB_FreeText(IntPtr drawing);

        private Texture2D _drawing;
        private (string, Vector2, Vector2, FontStyle, TextAnchor) _drawn;
        private Vector2 _margin;

        public override Texture mainTexture => _drawing != null ? _drawing : base.mainTexture;

        protected override void OnPopulateMesh(VertexHelper toFill)
        {
            if (font == null || FontCoverage.CanShow(text))
            {
                if (_drawing != null)
                {
                    Forget();
                    canvasRenderer.SetTexture(mainTexture);
                }
                base.OnPopulateMesh(toFill);
                return;
            }

            Rect rect = rectTransform.rect;
            float scale = pixelsPerUnit;
            toFill.Clear();
            if (rect.width <= 0f || rect.height <= 0f) return;
            Draw(rect.size * scale, scale);

            float left = rect.xMin - _margin.x / scale;
            float top = rect.yMax + _margin.y / scale;
            float right = left + _drawing.width / scale;
            float bottom = top - _drawing.height / scale;
            toFill.AddVert(new Vector3(left, bottom), color, new Vector2(0f, 0f));
            toFill.AddVert(new Vector3(left, top), color, new Vector2(0f, 1f));
            toFill.AddVert(new Vector3(right, top), color, new Vector2(1f, 1f));
            toFill.AddVert(new Vector3(right, bottom), color, new Vector2(1f, 0f));
            toFill.AddTriangle(0, 1, 2);
            toFill.AddTriangle(2, 3, 0);
        }

        private void Draw(Vector2 size, float scale)
        {
            float largest = (resizeTextForBestFit ? resizeTextMaxSize : fontSize) * scale;
            float smallest = resizeTextForBestFit ? resizeTextMinSize * scale : largest;
            var wanted = (text, size, new Vector2(largest, smallest), fontStyle, alignment);
            if (_drawing != null && _drawn.Equals(wanted)) return;
            Forget();
            _drawn = wanted;

            IntPtr drawing = OB_DrawText(text, size.x, size.y, largest, smallest,
                fontStyle == FontStyle.Bold || fontStyle == FontStyle.BoldAndItalic,
                fontStyle == FontStyle.Italic || fontStyle == FontStyle.BoldAndItalic,
                (int)alignment % 3, (int)alignment / 3, horizontalOverflow == HorizontalWrapMode.Wrap);
            var header = new int[HeaderBytes / sizeof(int)];
            Marshal.Copy(drawing, header, 0, header.Length);
            _margin = new Vector2(header[2], header[3]);
            _drawing = new Texture2D(header[0], header[1], TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            _drawing.LoadRawTextureData(drawing + HeaderBytes, header[0] * header[1] * 4);
            _drawing.Apply(false, true);
            OB_FreeText(drawing);
            canvasRenderer.SetTexture(_drawing);
        }

        private void Forget()
        {
            Destroy(_drawing);
            _drawing = null;
        }

        protected override void OnDestroy()
        {
            Forget();
            base.OnDestroy();
        }
#endif
    }
}
