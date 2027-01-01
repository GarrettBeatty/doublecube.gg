using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>One of the things that players can say to each other. There is no free text. The server has the same list.</summary>
    public sealed class QuickChat
    {
        public readonly string Id;
        public readonly string Text;

        private QuickChat(string id, string text)
        {
            Id = id;
            Text = text;
        }

        public static readonly IReadOnlyList<QuickChat> All = new[]
        {
            new QuickChat("good_luck", "Good luck!"),
            new QuickChat("nice_roll", "Nice roll!"),
            new QuickChat("well_played", "Well played!"),
            new QuickChat("oops", "Oops!"),
            new QuickChat("thanks", "Thanks!"),
            new QuickChat("good_game", "Good game!")
        };

        /// <summary>Returns null for a phrase that only a newer version knows.</summary>
        public static string TextOf(string id)
        {
            foreach (QuickChat phrase in All)
            {
                if (phrase.Id == id) return phrase.Text;
            }
            return null;
        }
    }
}
