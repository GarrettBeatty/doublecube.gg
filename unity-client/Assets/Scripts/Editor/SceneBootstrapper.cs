#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem.UI;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using OpenBackgammon.Core;
using OpenBackgammon.Network;
using OpenBackgammon.Presentation;
using OpenBackgammon.UI;

namespace OpenBackgammon.Editor
{
    /// <summary>
    /// Editor bootstrapper that builds Assets/Scenes/Main.unity with URP lighting,
    /// ACES post-processing volume profile, angled parlor camera, EventSystem with
    /// InputSystemUIInputModule, and OpenBackgammon game components.
    /// </summary>
    public static class SceneBootstrapper
    {
        private const string MainScenePath = "Assets/Scenes/Main.unity";
        private const string VolumeProfilePath = "Assets/Settings/BackgammonVolumeProfile.asset";

        [MenuItem("OpenBackgammon/Build Main Scene")]
        public static void BuildMainScene()
        {
            EnsureDirectory("Assets/Scenes");
            EnsureDirectory("Assets/Settings");

            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // Environment lighting (no default skybox)
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = Palette.SkyTop;
            RenderSettings.ambientEquatorColor = Palette.SkyHorizon;
            RenderSettings.ambientGroundColor = Palette.GroundWarm;

            // Main Camera framed on parlor tabletop board + bear-off trays
            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            camGo.transform.position = new Vector3(0.4f, 15.6f, -8.8f);
            camGo.transform.LookAt(new Vector3(0.4f, 0f, -0.25f), Vector3.up);

            var cam = camGo.AddComponent<Camera>();
            cam.fieldOfView = 40f;
            cam.nearClipPlane = 0.3f;
            cam.farClipPlane = 100f;
            cam.allowHDR = true;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = Palette.SkyTop;
            camGo.AddComponent<AudioListener>();

            var urpCamData = camGo.AddComponent<UniversalAdditionalCameraData>();
            urpCamData.renderPostProcessing = true;

            // Warm Key Directional Light
            var keyLightGo = new GameObject("Key Directional Light");
            keyLightGo.transform.rotation = Quaternion.Euler(46f, 30f, 0f);
            var keyLight = keyLightGo.AddComponent<Light>();
            keyLight.type = LightType.Directional;
            keyLight.color = Palette.KeyLightWarm;
            keyLight.intensity = 1.55f;
            keyLight.shadows = LightShadows.Soft;
            keyLight.shadowStrength = 0.58f;

            // Warm Overhead Parlor Lamp Point Light (brings out emerald felt, walnut grain, and brass highlights)
            var lampGo = new GameObject("Parlor Overhead Lamp");
            lampGo.transform.position = new Vector3(0f, 6.8f, 0.4f);
            var lamp = lampGo.AddComponent<Light>();
            lamp.type = LightType.Point;
            lamp.color = Palette.KeyLightWarm;
            lamp.intensity = 14f;
            lamp.range = 24f;
            lamp.shadows = LightShadows.None;

            // Subtle Cool Rim Directional Light
            var rimLightGo = new GameObject("Rim Directional Light");
            rimLightGo.transform.rotation = Quaternion.Euler(28f, -145f, 0f);
            var rimLight = rimLightGo.AddComponent<Light>();
            rimLight.type = LightType.Directional;
            rimLight.color = Palette.RimLightCool;
            rimLight.intensity = 0.45f;
            rimLight.shadows = LightShadows.None;

            // Global URP Post-Processing Volume
            var volumeProfile = CreateOrUpdateVolumeProfile();
            var volGo = new GameObject("Global PostProcess Volume");
            var volume = volGo.AddComponent<Volume>();
            volume.isGlobal = true;
            volume.priority = 1f;
            volume.sharedProfile = volumeProfile;

            // OpenBackgammon Root GameObject with core gameplay & presentation components
            var appGo = new GameObject("OpenBackgammonApp");
            appGo.AddComponent<ProceduralAudio>();
            appGo.AddComponent<BoardView3D>();
            appGo.AddComponent<BackgammonNetClient>();
            appGo.AddComponent<GameHUD>();
            appGo.AddComponent<GameController>();

            // EventSystem using the New Input System UI module
            var eventSystemGo = new GameObject("EventSystem");
            eventSystemGo.AddComponent<EventSystem>();
            eventSystemGo.AddComponent<InputSystemUIInputModule>();

            EditorSceneManager.SaveScene(scene, MainScenePath);

            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(MainScenePath, true)
            };

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log($"[OpenBackgammon] Built and saved {MainScenePath} successfully.");
        }

        private static VolumeProfile CreateOrUpdateVolumeProfile()
        {
            VolumeProfile profile = AssetDatabase.LoadAssetAtPath<VolumeProfile>(VolumeProfilePath);
            if (profile == null)
            {
                profile = ScriptableObject.CreateInstance<VolumeProfile>();
                AssetDatabase.CreateAsset(profile, VolumeProfilePath);
            }

            // ACES Tonemapping
            if (!profile.TryGet<Tonemapping>(out var tonemapping))
                tonemapping = profile.Add<Tonemapping>(true);
            tonemapping.active = true;
            tonemapping.mode.overrideState = true;
            tonemapping.mode.value = TonemappingMode.ACES;

            // Subtle Bloom
            if (!profile.TryGet<Bloom>(out var bloom))
                bloom = profile.Add<Bloom>(true);
            bloom.active = true;
            bloom.intensity.overrideState = true;
            bloom.intensity.value = 0.3f;
            bloom.threshold.overrideState = true;
            bloom.threshold.value = 1.1f;

            // Parlor Vignette
            if (!profile.TryGet<Vignette>(out var vignette))
                vignette = profile.Add<Vignette>(true);
            vignette.active = true;
            vignette.intensity.overrideState = true;
            vignette.intensity.value = 0.22f;

            // Warm Color Adjustments
            if (!profile.TryGet<ColorAdjustments>(out var colorAdj))
                colorAdj = profile.Add<ColorAdjustments>(true);
            colorAdj.active = true;
            colorAdj.saturation.overrideState = true;
            colorAdj.saturation.value = 8f;
            colorAdj.contrast.overrideState = true;
            colorAdj.contrast.value = 5f;

            EditorUtility.SetDirty(profile);
            return profile;
        }

        private static void EnsureDirectory(string assetRelativePath)
        {
            string fullPath = Path.Combine(Application.dataPath, assetRelativePath.Substring("Assets/".Length));
            if (!Directory.Exists(fullPath))
            {
                Directory.CreateDirectory(fullPath);
            }
        }
    }
}
#endif
