using System;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Cached procedural high-resolution anti-aliased SDF sprite generator for
    /// DoubleCube's luxury 2D tabletop Backgammon presentation.
    /// Every color is sourced strictly from <see cref="DoubleCube.Core.Palette"/>.
    /// </summary>
    public static class SpriteFactory2D
    {
        private static readonly Dictionary<string, Sprite> SpriteCache = new Dictionary<string, Sprite>();
        private static readonly Dictionary<string, Action> ThemedDrawings = new Dictionary<string, Action>();
        private static Material _defaultSpriteMaterial;

        /// <summary>Draws the sprites that have theme colors in them again. Whatever shows them updates by itself.</summary>
        public static void RepaintThemed()
        {
            foreach (Action draw in ThemedDrawings.Values) draw();
        }

        private static void DrawThemed(string key, Action draw)
        {
            draw();
            ThemedDrawings[key] = draw;
        }

        /// <summary>
        /// Returns a shared Sprites/Default material so 2D SpriteRenderers always render
        /// at full crisp brightness independent of 3D scene lighting.
        /// </summary>
        public static Material GetDefaultSpriteMaterial()
        {
            if (_defaultSpriteMaterial == null)
            {
                Shader shader = Shader.Find("Sprites/Default");
                if (shader != null)
                {
                    _defaultSpriteMaterial = new Material(shader)
                    {
                        name = "DC_SpritesDefault",
                        hideFlags = HideFlags.HideAndDontSave
                    };
                }
            }
            return _defaultSpriteMaterial;
        }

        /// <summary>
        /// Crisp anti-aliased 9-sliced rounded rectangle sprite with white fill so any
        /// UI Image (Image.Type.Sliced) or SpriteRenderer (SpriteDrawMode.Sliced) can tint cleanly.
        /// </summary>
        public static Sprite GetRoundedRectSprite(int size = 128, int radius = 24)
        {
            size = Mathf.Max(16, size);
            radius = Mathf.Clamp(radius, 1, size / 2 - 1);
            string key = $"RoundedRect_{size}_{radius}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float r = radius;
            float bx = half - r - 1f;
            float by = half - r - 1f;
            Color baseCol = Palette.WhiteTint;

            for (int y = 0; y < size; y++)
            {
                float py = Mathf.Abs((y + 0.5f) - half) - by;
                for (int x = 0; x < size; x++)
                {
                    float px = Mathf.Abs((x + 0.5f) - half) - bx;
                    float dist = SdfRoundedBox(px, py, r);
                    float alpha = SmoothAlpha(-dist, 1.0f);
                    pixels[y * size + x] = ToColor32(WithAlpha(baseCol, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            var border = new Vector4(radius, radius, radius, radius);
            Sprite sprite = Sprite.Create(
                tex,
                new Rect(0, 0, size, size),
                new Vector2(0.5f, 0.5f),
                100f,
                0,
                SpriteMeshType.FullRect,
                border);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Crisp anti-aliased 9-sliced rounded border frame sprite with white fill for clean tinting.
        /// </summary>
        public static Sprite GetRoundedOutlineSprite(int size = 128, int radius = 24, int thickness = 4)
        {
            size = Mathf.Max(16, size);
            radius = Mathf.Clamp(radius, 1, size / 2 - 1);
            thickness = Mathf.Clamp(thickness, 1, size / 4);
            string key = $"RoundedOutline_{size}_{radius}_{thickness}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float r = radius;
            float bx = half - r - 1f;
            float by = half - r - 1f;
            float halfThick = thickness * 0.5f;
            Color baseCol = Palette.WhiteTint;

            for (int y = 0; y < size; y++)
            {
                float py = Mathf.Abs((y + 0.5f) - half) - by;
                for (int x = 0; x < size; x++)
                {
                    float px = Mathf.Abs((x + 0.5f) - half) - bx;
                    float dist = SdfRoundedBox(px, py, r);
                    // Ring band centered at dist = -halfThick
                    float ringDist = Mathf.Abs(dist + halfThick) - halfThick;
                    float alpha = SmoothAlpha(-ringDist, 1.0f);
                    pixels[y * size + x] = ToColor32(WithAlpha(baseCol, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            var border = new Vector4(radius, radius, radius, radius);
            Sprite sprite = Sprite.Create(
                tex,
                new Rect(0, 0, size, size),
                new Vector2(0.5f, 0.5f),
                100f,
                0,
                SpriteMeshType.FullRect,
                border);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Smooth anti-aliased filled circle sprite (white fill for tinting).
        /// </summary>
        public static Sprite GetCircleSprite(int size = 128)
        {
            size = Mathf.Max(16, size);
            string key = $"Circle_{size}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float radius = half - 1.5f;
            Color baseCol = Palette.WhiteTint;

            for (int y = 0; y < size; y++)
            {
                float dy = (y + 0.5f) - half;
                for (int x = 0; x < size; x++)
                {
                    float dx = (x + 0.5f) - half;
                    float dist = Mathf.Sqrt(dx * dx + dy * dy) - radius;
                    float alpha = SmoothAlpha(-dist, 1.2f);
                    pixels[y * size + x] = ToColor32(WithAlpha(baseCol, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>A speech bubble with three dots in it (white fill for tinting).</summary>
        public static Sprite GetChatSprite()
        {
            const int size = 128;
            const string key = "Chat";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float px = x + 0.5f - 64f;
                    float py = y + 0.5f - 74f;
                    float body = SdfRoundedBox(Mathf.Abs(px) - 32f, Mathf.Abs(py) - 18f, 24f);
                    // The tail is the triangle between the lower edge and a tip at the bottom left.
                    float tail = Mathf.Max(-(px + 34f), (py + 62f) * -0.77f + (px + 34f) * 0.64f, py + 30f);
                    float dots = Mathf.Min(Mathf.Min(Length(px + 26f, py), Length(px, py)), Length(px - 26f, py)) - 7.5f;
                    float dist = Mathf.Max(Mathf.Min(body, tail), -dots);
                    pixels[y * size + x] = ToColor32(WithAlpha(Palette.WhiteTint, SmoothAlpha(-dist, 2f)));
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        private static float Length(float x, float y) => Mathf.Sqrt(x * x + y * y);

        /// <summary>
        /// Smooth anti-aliased glowing highlight ring sprite (white fill for tinting).
        /// </summary>
        public static Sprite GetRingSprite(int size = 128, float innerRatio = 0.72f)
        {
            size = Mathf.Max(16, size);
            innerRatio = Mathf.Clamp(innerRatio, 0.1f, 0.94f);
            int ratioKey = Mathf.RoundToInt(innerRatio * 1000f);
            string key = $"Ring_{size}_{ratioKey}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float outerR = half * 0.88f;
            float innerR = outerR * innerRatio;
            float midR = (outerR + innerR) * 0.5f;
            float halfBand = (outerR - innerR) * 0.5f;
            Color baseCol = Palette.WhiteTint;

            for (int y = 0; y < size; y++)
            {
                float dy = (y + 0.5f) - half;
                for (int x = 0; x < size; x++)
                {
                    float dx = (x + 0.5f) - half;
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    float distFromBand = Mathf.Abs(r - midR) - halfBand;

                    // Crisp core ring + soft luminous halo
                    float core = SmoothAlpha(-distFromBand, 1.5f);
                    float halo = Mathf.Exp(-Mathf.Max(0f, distFromBand) / (size * 0.045f)) * 0.42f;
                    // Fade halo gently at texture boundary so it never clips
                    float edgeFade = SmoothAlpha((half - 1.5f) - r, 4.0f);
                    float alpha = Mathf.Clamp01(Mathf.Max(core, halo)) * edgeFade;

                    pixels[y * size + x] = ToColor32(WithAlpha(baseCol, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Luxury turned 2D backgammon checker with outer bevel rim, top-left directional
        /// sheen, concave inner finger-dish, concentric lathe ridges, and an inner
        /// accent ring on the dark checkers.
        /// </summary>
        public static Sprite GetCheckerSprite(bool isWhite, int size = 256)
        {
            size = Mathf.Max(32, size);
            string key = $"Checker_{(isWhite ? "Ivory" : "Ebony")}_{size}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            DrawThemed(key, () => DrawChecker(tex, isWhite, size));

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        private static void DrawChecker(Texture2D tex, bool isWhite, int size)
        {
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float outerRadius = half - 2.0f;

            // Light direction from top-left
            const float lightX = -0.7071f;
            const float lightY = 0.7071f;

            Color baseCol = isWhite ? Palette.CheckerLight : Palette.CheckerDark;
            Color shadeCol = isWhite ? Palette.CheckerLightShade : Palette.CheckerDarkShade;
            Color deepCol = isWhite ? Palette.CheckerLightDeep : Palette.CheckerDarkDeep;
            Color sheenCol = isWhite ? Palette.WhiteTint : Palette.RimLightCool;
            Color rimCol = isWhite ? Palette.CheckerLightRim : Palette.CheckerDarkShade;
            Color keyLightCol = Palette.KeyLightWarm;
            Color crestCol = isWhite ? Palette.WhiteTint : Palette.Trim;
            Color ringCol = Palette.Trim;
            Color ringBrightCol = Palette.TrimBright;

            for (int y = 0; y < size; y++)
            {
                float dy = (y + 0.5f) - half;
                for (int x = 0; x < size; x++)
                {
                    float dx = (x + 0.5f) - half;
                    float distPx = Mathf.Sqrt(dx * dx + dy * dy);
                    float alpha = SmoothAlpha(outerRadius - distPx, 1.35f);

                    if (alpha <= 0.001f)
                    {
                        pixels[y * size + x] = ToColor32(WithAlpha(baseCol, 0f));
                        continue;
                    }

                    float rn = distPx / outerRadius; // 0 at center, 1 at outer rim
                    float nx = distPx > 0.0001f ? dx / distPx : 0f;
                    float ny = distPx > 0.0001f ? dy / distPx : 0f;
                    float dirLight = nx * lightX + ny * lightY; // +1 top-left, -1 bottom-right

                    Color c = baseCol;

                    // Subtle directional top-left sheen across whole face
                    float topLeftSheen = Mathf.Clamp01(dirLight * 0.5f + 0.5f);
                    c = Color.Lerp(c, sheenCol, (isWhite ? 0.14f : 0.10f) * topLeftSheen);
                    c = Color.Lerp(c, shadeCol, (isWhite ? 0.14f : 0.22f) * (1f - topLeftSheen));

                    // Concave inner finger-dish (rn < 0.62)
                    // Concave surfaces catch light on the OPPOSITE (bottom-right) inner slope
                    // and fall into shadow on the top-left inner slope.
                    if (rn < 0.64f)
                    {
                        float dishSlope = Mathf.SmoothStep(0f, 1f, rn / 0.62f);
                        float concaveLight = (-dirLight) * dishSlope;
                        if (concaveLight > 0f)
                        {
                            c = Color.Lerp(c, sheenCol, (isWhite ? 0.20f : 0.13f) * concaveLight);
                        }
                        else
                        {
                            c = Color.Lerp(c, deepCol, (isWhite ? 0.24f : 0.36f) * (-concaveLight));
                        }

                        // Subtle center recess darkening
                        float dishDepth = 1f - dishSlope * dishSlope;
                        c = Color.Lerp(c, shadeCol, (isWhite ? 0.08f : 0.16f) * dishDepth);
                    }

                    // Concentric turned ridge around r = 0.65
                    float ridgeDist = Mathf.Abs(rn - 0.64f);
                    if (ridgeDist < 0.045f)
                    {
                        float t = 1f - ridgeDist / 0.045f;
                        float ridgeFactor = t * t * (3f - 2f * t);
                        if (isWhite)
                        {
                            Color grooveCol = Color.Lerp(deepCol, keyLightCol, topLeftSheen);
                            c = Color.Lerp(c, grooveCol, 0.22f * ridgeFactor);
                        }
                        else
                        {
                            // Accent ring on the dark checkers, so they stand out on the felt
                            Color ring = Color.Lerp(ringCol, ringBrightCol, topLeftSheen * 0.75f);
                            c = Color.Lerp(c, ring, 0.78f * ridgeFactor);
                        }
                    }

                    // Secondary subtle outer lathe groove around r = 0.84
                    float outerGroove = Mathf.Abs(rn - 0.84f);
                    if (outerGroove < 0.025f)
                    {
                        float g = 1f - outerGroove / 0.025f;
                        c = Color.Lerp(c, deepCol, (isWhite ? 0.16f : 0.28f) * g);
                    }

                    // Outer soft bevel rim (rn > 0.86)
                    if (rn > 0.86f)
                    {
                        float bevelT = Mathf.Clamp01((rn - 0.86f) / 0.14f);
                        // Bright highlight crest on top-left, dark rim on bottom-right & outer edge
                        float crest = Mathf.Sin(bevelT * Mathf.PI);
                        if (dirLight > 0f)
                        {
                            c = Color.Lerp(c, crestCol, (isWhite ? 0.35f : 0.24f) * crest * dirLight);
                        }
                        else
                        {
                            c = Color.Lerp(c, deepCol, (isWhite ? 0.34f : 0.45f) * crest * (-dirLight));
                        }

                        // Crisp outer rim definition
                        float rimDark = Mathf.SmoothStep(0.92f, 1.0f, rn);
                        c = Color.Lerp(c, rimCol, (isWhite ? 0.42f : 0.55f) * rimDark);
                    }

                    pixels[y * size + x] = ToColor32(WithAlpha(c, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);
        }

        /// <summary>
        /// Smooth radial alpha drop-shadow circle for checkers, dice, and cube.
        /// </summary>
        public static Sprite GetSoftShadowSprite(int size = 128)
        {
            size = Mathf.Max(16, size);
            string key = $"SoftShadow_{size}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            Color shadowBase = Palette.ShadowSoft;

            for (int y = 0; y < size; y++)
            {
                float dy = ((y + 0.5f) - half) / half;
                for (int x = 0; x < size; x++)
                {
                    float dx = ((x + 0.5f) - half) / half;
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    // Solid core tapering smoothly to zero at r = 1
                    float falloff = 1f - Mathf.SmoothStep(0.32f, 1.0f, r);
                    float alpha = falloff * falloff * shadowBase.a;
                    pixels[y * size + x] = ToColor32(new Color(shadowBase.r, shadowBase.g, shadowBase.b, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Razor-sharp anti-aliased inlaid triangle point sprite with subtle darker edge
        /// shading (white base so BoardView2D tints cleanly with Palette.PointLight / PointDark).
        /// </summary>
        public static Sprite GetTrianglePointSprite(int width = 128, int height = 512, bool pointUp = true)
        {
            width = Mathf.Max(16, width);
            height = Mathf.Max(32, height);
            string key = $"TrianglePoint_{width}_{height}_{(pointUp ? "Up" : "Down")}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(width, height, key);
            var pixels = new Color32[width * height];

            float halfW = width * 0.5f;
            float usableHalfW = halfW - 1.5f;
            float usableH = height - 2.0f;

            // Slanted side normal (pointing outward)
            float sideLen = Mathf.Sqrt(usableHalfW * usableHalfW + usableH * usableH);
            float nSideX = usableH / sideLen;
            float nSideY = usableHalfW / sideLen;

            Color bright = Palette.WhiteTint;
            Color edgeTint = Palette.TextMuted;

            for (int y = 0; y < height; y++)
            {
                float fy = pointUp ? (y + 0.5f) : (height - (y + 0.5f));
                float vNorm = Mathf.Clamp01(fy / usableH);

                for (int x = 0; x < width; x++)
                {
                    float fx = Mathf.Abs((x + 0.5f) - halfW);

                    // Signed distance to slanted edge (negative inside, positive outside)
                    float dSide = (fx - usableHalfW) * nSideX + fy * nSideY;
                    // Signed distance to base edge (y = 0)
                    float dBase = 1.0f - fy;
                    // Signed distance to tip cap (slightly blunted 2px for crisp AA)
                    float dTip = fy - usableH;

                    float dist = Mathf.Max(dSide, Mathf.Max(dBase, dTip));
                    float alpha = SmoothAlpha(-dist, 1.15f);

                    if (alpha <= 0.001f)
                    {
                        pixels[y * width + x] = ToColor32(WithAlpha(bright, 0f));
                        continue;
                    }

                    // Subtle darker veneer inlay shading along the edges and slight base-to-tip depth
                    float inwardPx = Mathf.Max(0f, -dist);
                    float edgeShade = 1f - Mathf.SmoothStep(0f, width * 0.14f, inwardPx);
                    float lengthShade = (1f - vNorm) * 0.08f;

                    Color c = Color.Lerp(bright, edgeTint, Mathf.Clamp01(edgeShade * 0.24f + lengthShade));
                    pixels[y * width + x] = ToColor32(WithAlpha(c, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, width, height), new Vector2(0.5f, 0.5f), width, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Woven baize texture (Palette.Felt / Palette.FeltDark,
        /// subtle diagonal cloth weave + warm parlor vignette).
        /// </summary>
        public static Sprite GetFeltSprite()
        {
            const string key = "FeltBaize_512";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            const int size = 512;
            var tex = CreateTexture(size, size, key);
            DrawThemed(key, () => DrawFelt(tex, size));

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        private static void DrawFelt(Texture2D tex, int size)
        {
            var pixels = new Color32[size * size];

            Color lightFelt = Palette.Felt;
            Color darkFelt = Palette.FeltDark;
            Color deepShadow = Palette.FeltShadow;

            for (int y = 0; y < size; y++)
            {
                float ny = (y + 0.5f) / size * 2f - 1f;
                for (int x = 0; x < size; x++)
                {
                    float nx = (x + 0.5f) / size * 2f - 1f;

                    // Diagonal woven twill pattern
                    float diagA = Mathf.Sin((x + y) * 0.85f) * 0.5f + 0.5f;
                    float diagB = Mathf.Sin((x - y) * 1.15f) * 0.5f + 0.5f;
                    float weave = (diagA * 0.6f + diagB * 0.4f);

                    // Deterministic fine felt fiber hash
                    float fiber = Hash01(x, y) * 0.14f - 0.07f;

                    // Soft radial vignette toward frame rails
                    float vig = Mathf.Clamp01((nx * nx * 0.65f + ny * ny * 0.85f) * 0.72f);

                    float t = Mathf.Clamp01(0.28f + weave * 0.22f + fiber + vig * 0.48f);
                    Color c = Color.Lerp(lightFelt, darkFelt, t);
                    c = Color.Lerp(c, deepShadow, vig * 0.22f);

                    pixels[y * size + x] = ToColor32(WithAlpha(c, 1f));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);
        }

        /// <summary>
        /// Wood grain for the frame and dividers. The texture is neutral, so its tint decides the kind of wood.
        /// </summary>
        public static Sprite GetWoodSprite()
        {
            const string key = "WoodGrain";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            Texture2D grain = Resources.Load<Texture2D>("Art/wood_grain");
            Sprite sprite = Sprite.Create(grain, new Rect(0, 0, grain.width, grain.height), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Rounded ivory die face with subtle inner bevel shading and crisp dark circular
        /// pips for values 1..6.
        /// </summary>
        public static Sprite GetDieFaceSprite(int value, int size = 160)
        {
            value = Mathf.Clamp(value, 1, 6);
            size = Mathf.Max(32, size);
            string key = $"DieFace_{value}_{size}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float cornerR = size * 0.20f;
            float boxHalf = half - cornerR - 2.0f;
            float pipSpread = size * 0.24f;
            float pipRadius = size * 0.088f;

            Vector2[] pips = GetDiePipOffsets(value);

            Color ivory = Palette.Die;
            Color bright = Palette.WhiteTint;
            Color warmShade = Palette.DieShade;
            Color rimDark = Palette.DieRim;
            Color pipCol = Palette.DiePip;
            Color pipDeep = Palette.DiePipDeep;

            for (int y = 0; y < size; y++)
            {
                float cy = (y + 0.5f) - half;
                float py = Mathf.Abs(cy) - boxHalf;
                for (int x = 0; x < size; x++)
                {
                    float cx = (x + 0.5f) - half;
                    float px = Mathf.Abs(cx) - boxHalf;

                    float dist = SdfRoundedBox(px, py, cornerR);
                    float alpha = SmoothAlpha(-dist, 1.25f);
                    if (alpha <= 0.001f)
                    {
                        pixels[y * size + x] = ToColor32(WithAlpha(ivory, 0f));
                        continue;
                    }

                    // Directional top-left sheen
                    float diag = (-cx + cy) / (size * 0.9f); // +top-left, -bottom-right
                    Color c = ivory;
                    if (diag > 0f)
                        c = Color.Lerp(c, bright, Mathf.Clamp01(diag) * 0.32f);
                    else
                        c = Color.Lerp(c, warmShade, Mathf.Clamp01(-diag) * 0.32f);

                    // Subtle inner bevel around die perimeter
                    float inset = Mathf.Max(0f, -dist);
                    float bevelBand = 1f - Mathf.SmoothStep(0f, size * 0.10f, inset);
                    if (bevelBand > 0f)
                    {
                        Color bevelCol = diag >= 0f ? bright : warmShade;
                        c = Color.Lerp(c, bevelCol, bevelBand * 0.28f);
                    }

                    // Crisp subtle outer contour
                    float rimT = 1f - Mathf.SmoothStep(0f, size * 0.028f, inset);
                    c = Color.Lerp(c, rimDark, rimT * 0.38f);

                    // Circular pips with subtle recessed inner shading
                    for (int p = 0; p < pips.Length; p++)
                    {
                        float pdx = cx - pips[p].x * pipSpread;
                        float pdy = cy - pips[p].y * pipSpread;
                        float pDist = Mathf.Sqrt(pdx * pdx + pdy * pdy) - pipRadius;
                        float pipMask = SmoothAlpha(-pDist, 1.25f);
                        if (pipMask > 0.001f)
                        {
                            // Tiny highlight on bottom-right edge of recessed pip
                            float pipGrad = Mathf.Clamp01((pdx - pdy) / (pipRadius * 2f) + 0.5f);
                            Color pc = Color.Lerp(pipDeep, pipCol, pipGrad);
                            c = Color.Lerp(c, pc, pipMask);
                        }
                    }

                    pixels[y * size + x] = ToColor32(WithAlpha(c, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        /// <summary>
        /// Brushed brass rounded square with dark engraved inner border for the Doubling Cube.
        /// Numeric value is rendered cleanly on top via world-space TextMesh or Canvas label.
        /// </summary>
        public static Sprite GetDoublingCubeSprite(int value, int size = 160)
        {
            size = Mathf.Max(32, size);
            string key = $"DoublingCube_{value}_{size}";
            if (SpriteCache.TryGetValue(key, out Sprite cached) && cached != null)
                return cached;

            var tex = CreateTexture(size, size, key);
            DrawThemed(key, () => DrawDoublingCube(tex, size));

            Sprite sprite = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), size, 0, SpriteMeshType.FullRect);
            sprite.name = key;
            SpriteCache[key] = sprite;
            return sprite;
        }

        private static void DrawDoublingCube(Texture2D tex, int size)
        {
            var pixels = new Color32[size * size];

            float half = size * 0.5f;
            float cornerR = size * 0.18f;
            float boxHalf = half - cornerR - 2.0f;

            Color brassMid = Palette.Accent;
            Color brassBright = Palette.AccentBright;
            Color engraved = Palette.ButtonDark;
            Color warmDeep = Palette.ButtonMid;

            for (int y = 0; y < size; y++)
            {
                float cy = (y + 0.5f) - half;
                float py = Mathf.Abs(cy) - boxHalf;
                // Subtle horizontal brushed-metal streak per scanline
                float brushRow = (Hash01(17, y) - 0.5f) * 0.10f;

                for (int x = 0; x < size; x++)
                {
                    float cx = (x + 0.5f) - half;
                    float px = Mathf.Abs(cx) - boxHalf;

                    float dist = SdfRoundedBox(px, py, cornerR);
                    float alpha = SmoothAlpha(-dist, 1.25f);
                    if (alpha <= 0.001f)
                    {
                        pixels[y * size + x] = ToColor32(WithAlpha(brassMid, 0f));
                        continue;
                    }

                    // Brushed metallic gradient (diagonal sheen + micro brush grain)
                    float diag = (-cx * 0.7f + cy * 0.7f) / (size * 0.85f);
                    float fineBrush = (Hash01(x / 3, y) - 0.5f) * 0.06f + brushRow;
                    float sheenT = Mathf.Clamp01(0.45f + diag * 0.45f + fineBrush);

                    Color c = Color.Lerp(brassMid, brassBright, sheenT);
                    if (diag < -0.1f)
                    {
                        c = Color.Lerp(c, warmDeep, Mathf.Clamp01((-diag - 0.1f) * 0.55f));
                    }

                    // Dark engraved inner border frame
                    float inset = Mathf.Max(0f, -dist);
                    float grooveCenter = size * 0.085f;
                    float grooveHalfW = size * 0.018f;
                    float grooveDist = Mathf.Abs(inset - grooveCenter) - grooveHalfW;
                    float grooveMask = SmoothAlpha(-grooveDist, 1.1f);
                    if (grooveMask > 0.001f)
                    {
                        c = Color.Lerp(c, engraved, grooveMask * 0.85f);
                    }

                    // Crisp outer chamfered rim
                    float rimT = 1f - Mathf.SmoothStep(0f, size * 0.032f, inset);
                    c = Color.Lerp(c, engraved, rimT * 0.55f);

                    pixels[y * size + x] = ToColor32(WithAlpha(c, alpha));
                }
            }

            tex.SetPixels32(pixels);
            tex.Apply(false, false);
        }

        // ------------------------------------------------------------------
        // Internal SDF & Texture Helpers
        // ------------------------------------------------------------------

        private static Texture2D CreateTexture(int width, int height, string name)
        {
            return new Texture2D(width, height, TextureFormat.RGBA32, false)
            {
                name = $"Tex_{name}",
                filterMode = FilterMode.Bilinear,
                wrapMode = TextureWrapMode.Clamp,
                hideFlags = HideFlags.HideAndDontSave
            };
        }

        private static float SdfRoundedBox(float qx, float qy, float radius)
        {
            float ox = Mathf.Max(qx, 0f);
            float oy = Mathf.Max(qy, 0f);
            float outside = Mathf.Sqrt(ox * ox + oy * oy);
            float inside = Mathf.Min(Mathf.Max(qx, qy), 0f);
            return outside + inside - radius;
        }

        private static float SmoothAlpha(float signedInsidePx, float aaWidth)
        {
            float t = Mathf.Clamp01((signedInsidePx + aaWidth * 0.5f) / aaWidth);
            return t * t * (3f - 2f * t);
        }

        private static float Hash01(int x, int y)
        {
            unchecked
            {
                uint h = (uint)(x * 374761393 + y * 668265263);
                h = (h ^ (h >> 13)) * 1274126177u;
                h ^= h >> 16;
                return (h & 0x00FFFFFFu) / 16777215f;
            }
        }

        private static Color WithAlpha(Color c, float a)
        {
            return new Color(c.r, c.g, c.b, a);
        }

        private static Color32 ToColor32(Color c)
        {
            return new Color32(
                (byte)Mathf.RoundToInt(Mathf.Clamp01(c.r) * 255f),
                (byte)Mathf.RoundToInt(Mathf.Clamp01(c.g) * 255f),
                (byte)Mathf.RoundToInt(Mathf.Clamp01(c.b) * 255f),
                (byte)Mathf.RoundToInt(Mathf.Clamp01(c.a) * 255f));
        }

        private static Vector2[] GetDiePipOffsets(int value)
        {
            switch (value)
            {
                case 1:
                    return new[] { Vector2.zero };
                case 2:
                    return new[] { new Vector2(-1f, 1f), new Vector2(1f, -1f) };
                case 3:
                    return new[] { new Vector2(-1f, 1f), Vector2.zero, new Vector2(1f, -1f) };
                case 4:
                    return new[]
                    {
                        new Vector2(-1f, 1f), new Vector2(1f, 1f),
                        new Vector2(-1f, -1f), new Vector2(1f, -1f)
                    };
                case 5:
                    return new[]
                    {
                        new Vector2(-1f, 1f), new Vector2(1f, 1f),
                        Vector2.zero,
                        new Vector2(-1f, -1f), new Vector2(1f, -1f)
                    };
                case 6:
                    return new[]
                    {
                        new Vector2(-1f, 1f), new Vector2(1f, 1f),
                        new Vector2(-1f, 0f), new Vector2(1f, 0f),
                        new Vector2(-1f, -1f), new Vector2(1f, -1f)
                    };
                default:
                    return new[] { Vector2.zero };
            }
        }
    }
}
