using UnityEngine;
#if UNITY_WEBGL && !UNITY_EDITOR
using System;
using System.Runtime.InteropServices;
#endif

namespace DoubleCube.Network
{
    /// <summary>What the game can do with the page around it in a browser, with the closest thing on other platforms.</summary>
    public static class WebPage
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern int OB_CanShare();

        [DllImport("__Internal")]
        private static extern void OB_Share(string text, string url);

        [DllImport("__Internal")]
        private static extern void OB_CopyText(string text);

        [DllImport("__Internal")]
        private static extern void OB_ShowHomeUrl();

        /// <summary>The address the page was opened with.</summary>
        public static string Url => Application.absoluteURL;

        /// <summary>The site this page is on, which is also the game server.</summary>
        public static string Origin => new Uri(Application.absoluteURL).GetLeftPart(UriPartial.Authority);

        /// <summary>Whether there is a share sheet, as on phones.</summary>
        public static bool CanShare => OB_CanShare() == 1;

        public static void Share(string text, string url) => OB_Share(text, url);

        public static void Copy(string text) => OB_CopyText(text);

        /// <summary>Takes an invite that has been dealt with out of the address bar, so reloading doesn't open it again.</summary>
        public static void ShowHomeUrl() => OB_ShowHomeUrl();
#else
        public static string Url => "";
        public static bool CanShare => false;

        public static void Share(string text, string url) => Copy($"{text} {url}");

        public static void Copy(string text) => GUIUtility.systemCopyBuffer = text;

        public static void ShowHomeUrl()
        {
        }
#endif
    }
}
