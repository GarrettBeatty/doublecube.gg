namespace DoubleCube.Core
{
    /// <summary>
    /// Knows which characters the game's font has in a browser: Latin letters with their accents, and little else. It
    /// leaves out all others without a trace, and Unity's <c>Font.HasCharacter</c> claims there that it has them.
    /// </summary>
    public static class FontCoverage
    {
        /// <summary>The end of Unicode's Latin Extended-A. Everything up to here has been seen in a browser build.</summary>
        private const char LastCharacter = '\u017F';

        public static bool CanShow(string text)
        {
            if (text == null) return true;
            foreach (char c in text)
            {
                if (c > LastCharacter) return false;
            }
            return true;
        }
    }
}
