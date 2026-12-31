using System;
using UnityEngine;
using UnityEngine.Rendering;
using OpenBackgammon.Core;

namespace OpenBackgammon.Presentation
{
    /// <summary>
    /// Creates and owns all URP Lit materials and procedural fallback textures
    /// strictly sourced from OpenBackgammon.Core.Palette.
    /// </summary>
    public sealed class BoardThemeMaterials : IDisposable
    {
        public Material WalnutFrame { get; private set; }
        public Material WalnutDarkTrim { get; private set; }
        public Material FeltSurface { get; private set; }
        public Material PointLight { get; private set; }
        public Material PointDark { get; private set; }
        public Material CheckerIvory { get; private set; }
        public Material CheckerEbony { get; private set; }
        public Material BrassMetal { get; private set; }
        public Material DiceIvory { get; private set; }
        public Material DicePipDark { get; private set; }
        public Material HighlightValid { get; private set; }
        public Material HighlightSelect { get; private set; }
        public Material HighlightDanger { get; private set; }
        public Material TableBackdrop { get; private set; }

        private Texture2D _proceduralWalnutTex;
        private Texture2D _proceduralFeltTex;
        private Texture2D _proceduralTableTex;
        private bool _disposed;

        public BoardThemeMaterials()
        {
            Shader litShader = ResolveUrpLitShader();

            Texture2D walnutTex = Resources.Load<Texture2D>("Art/walnut_wood_tile");
            if (walnutTex == null)
            {
                _proceduralWalnutTex = GenerateWoodTexture(256, 256, Palette.WalnutDark, Palette.WalnutMid, Palette.WalnutLight, 17);
                walnutTex = _proceduralWalnutTex;
            }

            _proceduralFeltTex = GenerateFeltTexture(256, 256, Palette.FeltEmerald, Palette.FeltDark, 53);
            _proceduralTableTex = GenerateWoodTexture(256, 256, Palette.ShadowSlate, Palette.GroundWarm, Palette.WalnutDark, 91);

            WalnutFrame = CreateLit(litShader, "OBG_WalnutFrame", Palette.WalnutLight, 0.04f, 0.44f, walnutTex, new Vector2(2f, 2f));
            WalnutDarkTrim = CreateLit(litShader, "OBG_WalnutDarkTrim", Palette.WalnutDark, 0.05f, 0.48f, walnutTex, new Vector2(1.5f, 1.5f));
            FeltSurface = CreateLit(litShader, "OBG_FeltSurface", Palette.FeltEmerald, 0.0f, 0.14f, _proceduralFeltTex, new Vector2(4f, 4f));

            PointLight = CreateLit(litShader, "OBG_PointLight", Palette.PointLight, 0.0f, 0.22f);
            PointDark = CreateLit(litShader, "OBG_PointDark", Palette.PointDark, 0.0f, 0.22f);

            CheckerIvory = CreateLit(litShader, "OBG_CheckerIvory", Palette.CheckerIvory, 0.04f, 0.68f);
            CheckerEbony = CreateLit(litShader, "OBG_CheckerEbony", Palette.CheckerEbony, 0.08f, 0.62f);

            BrassMetal = CreateLit(litShader, "OBG_BrassMetal", Palette.BrassAccent, 0.85f, 0.72f);

            DiceIvory = CreateLit(litShader, "OBG_DiceIvory", Palette.CheckerIvory, 0.02f, 0.74f);
            DicePipDark = CreateLit(litShader, "OBG_DicePipDark", Palette.CheckerEbony, 0.05f, 0.35f);

            HighlightValid = CreateEmissive(litShader, "OBG_HighlightValid", Palette.HighlightValid, 1.35f);
            HighlightSelect = CreateEmissive(litShader, "OBG_HighlightSelect", Palette.HighlightSelect, 1.55f);
            HighlightDanger = CreateEmissive(litShader, "OBG_HighlightDanger", Palette.HighlightDanger, 1.45f);

            TableBackdrop = CreateLit(litShader, "OBG_TableBackdrop", Palette.GroundWarm, 0.03f, 0.28f, _proceduralTableTex, new Vector2(6f, 6f));
        }

        public static void ApplyEnvironmentAndBackdrop(Camera cam)
        {
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = Palette.SkyTop;
            RenderSettings.ambientEquatorColor = Palette.SkyHorizon;
            RenderSettings.ambientGroundColor = Palette.GroundWarm;

            if (cam != null)
            {
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = Palette.SkyTop;
            }
        }

        private static Shader ResolveUrpLitShader()
        {
            Shader s = Shader.Find("Universal Render Pipeline/Lit");
            if (s != null) return s;

            if (GraphicsSettings.currentRenderPipeline != null &&
                GraphicsSettings.currentRenderPipeline.defaultMaterial != null)
            {
                return GraphicsSettings.currentRenderPipeline.defaultMaterial.shader;
            }

            return Shader.Find("Universal Render Pipeline/Simple Lit");
        }

        private static Material CreateLit(
            Shader shader,
            string name,
            Color baseColor,
            float metallic,
            float smoothness,
            Texture2D mainTex = null,
            Vector2? tiling = null)
        {
            Material mat;
            if (shader != null)
            {
                mat = new Material(shader);
            }
            else if (GraphicsSettings.currentRenderPipeline != null &&
                     GraphicsSettings.currentRenderPipeline.defaultMaterial != null)
            {
                mat = new Material(GraphicsSettings.currentRenderPipeline.defaultMaterial);
            }
            else
            {
                throw new InvalidOperationException("No URP Lit shader available for BoardThemeMaterials.");
            }

            mat.name = name;
            if (mat.HasProperty("_BaseColor"))
                mat.SetColor("_BaseColor", baseColor);
            if (mat.HasProperty("_Color"))
                mat.SetColor("_Color", baseColor);
            if (mat.HasProperty("_Metallic"))
                mat.SetFloat("_Metallic", metallic);
            if (mat.HasProperty("_Smoothness"))
                mat.SetFloat("_Smoothness", smoothness);

            if (mainTex != null)
            {
                if (mat.HasProperty("_BaseMap"))
                {
                    mat.SetTexture("_BaseMap", mainTex);
                    if (tiling.HasValue) mat.SetTextureScale("_BaseMap", tiling.Value);
                }
                else
                {
                    mat.mainTexture = mainTex;
                    if (tiling.HasValue) mat.mainTextureScale = tiling.Value;
                }
            }

            return mat;
        }

        private static Material CreateEmissive(Shader shader, string name, Color color, float intensity)
        {
            Material mat = CreateLit(shader, name, color, 0.1f, 0.65f);
            mat.EnableKeyword("_EMISSION");
            if (mat.HasProperty("_EmissionColor"))
                mat.SetColor("_EmissionColor", color * intensity);
            return mat;
        }

        private static Texture2D GenerateWoodTexture(int w, int h, Color dark, Color mid, Color light, int seed)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "OBG_ProceduralWood",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };

            Color[] pixels = new Color[w * h];
            float ox = seed * 3.17f;
            float oy = seed * 7.41f;

            for (int y = 0; y < h; y++)
            {
                float ny = (float)y / h;
                for (int x = 0; x < w; x++)
                {
                    float nx = (float)x / w;
                    float n1 = Mathf.PerlinNoise(nx * 3.5f + ox, ny * 18f + oy);
                    float grain = Mathf.Sin((ny * 26f + n1 * 4.5f) * Mathf.PI) * 0.5f + 0.5f;
                    float fine = Mathf.PerlinNoise(nx * 14f + ox, ny * 60f + oy);
                    float t = Mathf.Clamp01(grain * 0.72f + fine * 0.28f);

                    Color c = t < 0.5f
                        ? Color.Lerp(dark, mid, t * 2f)
                        : Color.Lerp(mid, light, (t - 0.5f) * 2f);
                    pixels[y * w + x] = c;
                }
            }

            tex.SetPixels(pixels);
            tex.Apply(true, false);
            return tex;
        }

        private static Texture2D GenerateFeltTexture(int w, int h, Color main, Color shadow, int seed)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = "OBG_ProceduralFelt",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear
            };

            Color[] pixels = new Color[w * h];
            float ox = seed * 2.13f;
            float oy = seed * 5.79f;

            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    float weave = (((x + y) & 1) == 0 ? 0.04f : -0.04f);
                    float noise = Mathf.PerlinNoise(x * 0.12f + ox, y * 0.12f + oy);
                    float t = Mathf.Clamp01(0.75f + (noise - 0.5f) * 0.35f + weave);
                    pixels[y * w + x] = Color.Lerp(shadow, main, t);
                }
            }

            tex.SetPixels(pixels);
            tex.Apply(true, false);
            return tex;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;

            DestroyObj(WalnutFrame);
            DestroyObj(WalnutDarkTrim);
            DestroyObj(FeltSurface);
            DestroyObj(PointLight);
            DestroyObj(PointDark);
            DestroyObj(CheckerIvory);
            DestroyObj(CheckerEbony);
            DestroyObj(BrassMetal);
            DestroyObj(DiceIvory);
            DestroyObj(DicePipDark);
            DestroyObj(HighlightValid);
            DestroyObj(HighlightSelect);
            DestroyObj(HighlightDanger);
            DestroyObj(TableBackdrop);

            DestroyObj(_proceduralWalnutTex);
            DestroyObj(_proceduralFeltTex);
            DestroyObj(_proceduralTableTex);
        }

        private static void DestroyObj(UnityEngine.Object obj)
        {
            if (obj == null) return;
            if (Application.isPlaying)
                UnityEngine.Object.Destroy(obj);
            else
                UnityEngine.Object.DestroyImmediate(obj);
        }
    }
}
