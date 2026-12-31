#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem.UI;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Presentation;
using DoubleCube.UI;

namespace DoubleCube.Editor
{
    /// <summary>
    /// Editor bootstrapper that builds Assets/Scenes/Main.unity with a crisp 2D
    /// orthographic camera, true-palette sprite rendering (no HDR/post-processing washout),
    /// EventSystem with InputSystemUIInputModule, and DoubleCube 2D components.
    /// </summary>
    public static class SceneBootstrapper
    {
        private const string MainScenePath = "Assets/Scenes/Main.unity";

        [MenuItem("DoubleCube/Build Main Scene")]
        public static void BuildMainScene()
        {
            EnsureDirectory("Assets/Scenes");

            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // Clean flat ambient environment for unlit 2D sprites
            RenderSettings.skybox = null;
            RenderSettings.ambientMode = AmbientMode.Flat;
            RenderSettings.ambientLight = Palette.WhiteTint;

            // Pure 2D Orthographic Main Camera framed on the parlor tabletop
            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            camGo.transform.position = new Vector3(0f, 0f, -10f);
            camGo.transform.rotation = Quaternion.identity;

            var cam = camGo.AddComponent<Camera>();
            cam.orthographic = true;
            cam.orthographicSize = 5.4f;
            cam.nearClipPlane = 0.1f;
            cam.farClipPlane = 100f;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = Palette.SkyTop;
            cam.allowHDR = false;
            camGo.AddComponent<AudioListener>();

            var urpCamData = camGo.AddComponent<UniversalAdditionalCameraData>();
            urpCamData.renderPostProcessing = false;

            // DoubleCube Root GameObject with core gameplay & 2D presentation components
            var appGo = new GameObject("DoubleCubeApp");
            appGo.AddComponent<ProceduralAudio>();
            appGo.AddComponent<BoardView2D>();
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
            Debug.Log($"[DoubleCube] Built and saved 2D {MainScenePath} successfully.");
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
