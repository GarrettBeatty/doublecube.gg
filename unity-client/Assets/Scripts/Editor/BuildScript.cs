#if UNITY_EDITOR
using System;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace DoubleCube.Editor
{
    /// <summary>
    /// Player builds, from the DoubleCube menu or the command line:
    /// Unity -batchmode -quit -projectPath unity-client -buildTarget WebGL -executeMethod DoubleCube.Editor.BuildScript.BuildWebGL
    /// </summary>
    public static class BuildScript
    {
        [MenuItem("DoubleCube/Build/WebGL")]
        public static void BuildWebGL()
        {
            // Unity keeps this setting per computer, and its default favors build time over download size.
            string platform = BuildPipeline.GetBuildTargetName(BuildTarget.WebGL);
            const string key = "CodeOptimization";
            string previous = EditorUserBuildSettings.GetPlatformSettings(platform, key);
            EditorUserBuildSettings.SetPlatformSettings(platform, key, "DiskSize");
            try
            {
                Build(BuildTarget.WebGL, "Builds/WebGL");
            }
            finally
            {
                EditorUserBuildSettings.SetPlatformSettings(platform, key, previous);
            }
        }

        [MenuItem("DoubleCube/Build/iOS (Device Xcode Project)")]
        public static void BuildIOS()
        {
            PlayerSettings.iOS.sdkVersion = iOSSdkVersion.DeviceSDK;
            Build(BuildTarget.iOS, "Builds/iOS");
        }

        [MenuItem("DoubleCube/Build/iOS (Simulator Xcode Project)")]
        public static void BuildIOSSimulator()
        {
            iOSSdkVersion previous = PlayerSettings.iOS.sdkVersion;
            PlayerSettings.iOS.sdkVersion = iOSSdkVersion.SimulatorSDK;
            try
            {
                Build(BuildTarget.iOS, "Builds/iOSSimulator");
            }
            finally
            {
                PlayerSettings.iOS.sdkVersion = previous;
            }
        }

        private static void Build(BuildTarget target, string outputPath)
        {
            BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray(),
                locationPathName = outputPath,
                target = target
            });

            BuildSummary summary = report.summary;
            if (summary.result != BuildResult.Succeeded)
            {
                // Makes a command-line build exit with an error code.
                throw new BuildFailedException($"{target} build failed with {summary.totalErrors} error(s).");
            }
            Debug.Log($"[DoubleCube] {target} build finished in {summary.totalTime.TotalSeconds:F0}s: {summary.outputPath}");
        }
    }
}
#endif
