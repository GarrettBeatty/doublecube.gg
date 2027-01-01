using System;
using System.Text;
using System.Text.RegularExpressions;

namespace DoubleCube.Core
{
    /// <summary>The letters and digits that lead to an online match, and the links that carry them.</summary>
    public static class InviteCode
    {
        // The server leaves out letters and digits that are easy to mix up when read aloud.
        private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
        private const string LinkPath = "/j/";
        // What the web page turns such a link into while the game runs.
        private const string PageQuery = "?invite=";
        private const int Length = 8;
        // Matches from before codes were permanent
        private const int OldLength = 6;

        /// <summary>Reads what a player typed or pasted: a code in any case and spacing, or a whole link. Null when it's neither.</summary>
        public static string Parse(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return null;
            if (text.Contains(LinkPath)) return FromLink(text);

            var code = new StringBuilder(Length);
            foreach (char c in text.ToUpperInvariant())
            {
                if (char.IsWhiteSpace(c) || c == '-') continue;
                if (Alphabet.IndexOf(c) < 0) return null;
                code.Append(c);
            }
            return code.Length == Length || code.Length == OldLength ? code.ToString() : null;
        }

        /// <summary>The code in a link such as https://doublecube.gg/j/ABC234, or null when it isn't an invite.</summary>
        public static string FromLink(string url)
        {
            return url == null ? null : After(LinkPath, url) ?? After(PageQuery, url);
        }

        /// <summary>The number of the game that a link such as https://doublecube.gg/j/ABCD2345/2 asks for, or 0 for the match itself.</summary>
        public static int GameNumberFromLink(string url)
        {
            Match found = Regex.Match(url ?? "", @"(?:/j/|\?invite=)[^/?#&]+/(\d{1,6})(?:[/?#&]|$)");
            return found.Success ? int.Parse(found.Groups[1].Value) : 0;
        }

        /// <summary>The end of the link to a finished game, such as ABCD2345/2, or null when its match has none.</summary>
        /// <param name="gameId">The server's ID, which begins with the match's code if that is permanent.</param>
        public static string GamePath(string gameId)
        {
            string[] parts = (gameId ?? "").Split(':');
            return parts.Length == 2 && parts[0].Length == Length ? $"{parts[0]}/{parts[1]}" : null;
        }

        private static string After(string marker, string url)
        {
            int start = url.IndexOf(marker, StringComparison.Ordinal);
            if (start < 0) return null;
            string code = url.Substring(start + marker.Length).Trim();
            int end = code.IndexOfAny(new[] { '/', '?', '#', '&' });
            return Parse(end < 0 ? code : code.Substring(0, end));
        }

        public static string ToLink(string serverUrl, string code) => serverUrl.TrimEnd('/') + LinkPath + code;
    }
}
