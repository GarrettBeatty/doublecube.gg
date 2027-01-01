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
        public const string HomePage = "/";
        public const string NewGamePage = "/new";
        public const string GamesPage = "/games";

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern int OB_CanShare();

        [DllImport("__Internal")]
        private static extern void OB_Share(string text, string url);

        [DllImport("__Internal")]
        private static extern void OB_CopyText(string text);

        [DllImport("__Internal")]
        private static extern void OB_ShowHomeUrl();

        [DllImport("__Internal")]
        private static extern void OB_ShowMatchUrl(string path);

        [DllImport("__Internal")]
        private static extern void OB_TellHomePage(string key, string text);

        [DllImport("__Internal")]
        private static extern string OB_ReadFromWebsite(string key);

        [DllImport("__Internal")]
        private static extern int OB_CameFromGames();

        [DllImport("__Internal")]
        private static extern void OB_Open(string url);

        /// <summary>Whether there is a website around the game. Its home page is then the main menu.</summary>
        public static bool HasHomePage => true;

        /// <summary>The address the page was opened with.</summary>
        public static string Url => Application.absoluteURL;

        /// <summary>The site this page is on, which is also the game server.</summary>
        public static string Origin => new Uri(Application.absoluteURL).GetLeftPart(UriPartial.Authority);

        /// <summary>Whether there is a share sheet, as on phones.</summary>
        public static bool CanShare => OB_CanShare() == 1;

        public static void Share(string text, string url) => OB_Share(text, url);

        public static void Copy(string text) => OB_CopyText(text);

        /// <summary>Takes a match or a request that has been dealt with out of the address bar, so reloading doesn't open it again.</summary>
        public static void ShowHomeUrl() => OB_ShowHomeUrl();

        /// <summary>Puts the link to a match in the address bar, so that reloading comes back to it.</summary>
        /// <param name="path">The match's code, and for one of its games a slash and the number.</param>
        public static void ShowMatchUrl(string path) => OB_ShowMatchUrl(path);

        /// <summary>Leaves a line for the home page to show, or takes it away when empty.</summary>
        public static void TellHomePage(string key, string text) => OB_TellHomePage(key, text);

        /// <summary>What was left under a key by <see cref="TellHomePage"/> or by the website, or null.</summary>
        public static string ReadFromWebsite(string key) => OB_ReadFromWebsite(key);

        public static void OpenHomePage() => OB_Open(HomePage);

        /// <summary>Whether the website's list of games opened this page.</summary>
        public static bool CameFromGames => OB_CameFromGames() == 1;

        /// <summary>Goes back to the page of the website that opened the game.</summary>
        public static void GoBack() => OB_Open(CameFromGames ? GamesPage : HomePage);

        /// <summary>Leaves the game for another page, in the same tab. Everything is saved before.</summary>
        public static void Open(string url) => OB_Open(url);

        /// <summary>Whether another page can lead back to the game, as signing in needs.</summary>
        public static bool CanComeBack => true;
#else
        public static bool HasHomePage => false;
        public static bool CanComeBack => false;
        public static bool CameFromGames => false;
        public static string Url => "";
        public static string Origin => "";
        public static bool CanShare => false;

        public static void Share(string text, string url) => Copy($"{text} {url}");

        public static void Copy(string text) => GUIUtility.systemCopyBuffer = text;

        public static void ShowHomeUrl()
        {
        }

        public static void ShowMatchUrl(string path)
        {
        }

        public static void TellHomePage(string key, string text)
        {
        }

        public static string ReadFromWebsite(string key) => null;

        public static void OpenHomePage()
        {
        }

        public static void GoBack()
        {
        }

        public static void Open(string url) => Application.OpenURL(url);
#endif
    }
}
