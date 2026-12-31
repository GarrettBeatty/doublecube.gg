using System;
using System.Text;

namespace DoubleCube.Core
{
    /// <summary>The six characters that lead to an online match, and the links that carry them.</summary>
    public static class InviteCode
    {
        // The server leaves out letters and digits that are easy to mix up when read aloud.
        private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
        private const string LinkPath = "/j/";
        // What the web page turns such a link into while the game runs.
        private const string PageQuery = "?invite=";
        private const int Length = 6;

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
            return code.Length == Length ? code.ToString() : null;
        }

        /// <summary>The code in a link such as https://doublecube.gg/j/ABC234, or null when it isn't an invite.</summary>
        public static string FromLink(string url)
        {
            return url == null ? null : After(LinkPath, url) ?? After(PageQuery, url);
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
