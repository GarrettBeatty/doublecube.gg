using System;

namespace DoubleCube.Core
{
    public enum WebMode
    {
        /// <summary>Just the game's address: go on with whatever is unfinished.</summary>
        Any,

        /// <summary>The unfinished match on this device, even if an online one was on screen last.</summary>
        Resume,
        Computer,
        Local,
        Friend,

        /// <summary>Finding an opponent among strangers.</summary>
        Opponent,
        Puzzle,
        Learn,
        History,
        Settings,
        Support,
        Profile
    }

    /// <summary>
    /// What a button on the website asks the game to open, such as /play?mode=computer&amp;level=3&amp;length=3.
    /// Anything it doesn't understand is left out, so that an old or mistyped link still opens the game.
    /// </summary>
    public sealed class PlayRequest
    {
        public WebMode Mode { get; private set; }

        /// <summary>The index of the computer's level (<see cref="ComputerLevel"/>), or null for the one played last.</summary>
        public int? Level { get; private set; }

        /// <summary>A match length, or null for the one played last.</summary>
        public int? Length { get; private set; }

        /// <summary>The lesson's ID, or null for the list of lessons.</summary>
        public string Lesson { get; private set; }

        /// <summary>When the finished game to replay ended, as in its record, or null for the list of games.</summary>
        public long? Game { get; private set; }

        public static PlayRequest FromUrl(string url)
        {
            var request = new PlayRequest();
            int start = url?.IndexOf('?') ?? -1;
            if (start < 0) return request;

            foreach (string pair in url.Substring(start + 1).Split('#')[0].Split('&'))
            {
                int equals = pair.IndexOf('=');
                if (equals < 0) continue;
                string value = pair.Substring(equals + 1).ToLowerInvariant();
                switch (pair.Substring(0, equals))
                {
                    case "mode":
                        // TryParse takes numbers too, which aren't part of these addresses.
                        if (value != "" && char.IsLetter(value[0]) && Enum.TryParse(value, true, out WebMode mode)) request.Mode = mode;
                        break;
                    case "opponent":
                        // From when the levels had names
                        request.Level ??= ComputerLevel.FindOldName(value);
                        break;
                    case "level":
                        if (int.TryParse(value, out int level) && level >= 1 && level <= ComputerLevel.Count) request.Level = level - 1;
                        break;
                    case "length":
                        if (int.TryParse(value, out int length) && MatchState.IsSupportedLength(length)) request.Length = length;
                        break;
                    case "game":
                        if (long.TryParse(value, out long game) && game > 0) request.Game = game;
                        break;
                    case "lesson":
                        request.Lesson = value;
                        break;
                }
            }
            return request;
        }
    }
}
