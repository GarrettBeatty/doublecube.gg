using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>One of the player's own online matches, as the server describes it ("MatchSummary" there).</summary>
    [Serializable]
    public class OnlineMatch
    {
        public string roomCode;
        public string seatToken;
        public int matchLength;
        /// <summary>waiting, playing, finished or closed</summary>
        public string status;
        /// <summary>Empty while nobody has joined.</summary>
        public string opponentName;
        public bool opponentIsHere;
        public bool opponentLeft;
        /// <summary>"left" or "time" when the match was lost that way. Empty for every other one.</summary>
        public string endedBy;
        public bool youWon;
        public bool hasClock;
        public bool isYourTurn;
        public int yourScore;
        public int opponentScore;
        /// <summary>In seconds since 1970.</summary>
        public long updatedAt;

        /// <summary>An invite that nobody has answered.</summary>
        public bool IsWaiting => status == "waiting";
        /// <summary>Over for good; it's only listed so the player finds out.</summary>
        public bool IsClosed => status == "closed";

        public string Title => IsWaiting ? $"Invite {roomCode}" : $"vs {opponentName}";

        public string Badge => IsClosed ? "CLEAR"
                             : IsWaiting ? "WAITING"
                             : isYourTurn ? "YOUR TURN"
                             : status == "finished" ? "FINISHED"
                             : "THEIR TURN";

        public string Describe(long now)
        {
            if (IsClosed && youWon && endedBy == "left") return $"{opponentName} left, so you won the match";
            if (IsClosed) return opponentLeft ? $"{opponentName} left the match" : "Ended because nobody played for three days";
            string length = matchLength == 1 ? "1 point" : $"{matchLength} points";
            if (endedBy == "time") return $"{length}  ·  {(youWon ? opponentName : "You")} ran out of time";
            if (hasClock) length += " with a clock";
            if (IsWaiting) return $"{length}  ·  Waiting for your friend to join";
            string score = matchLength > 1 ? $"  ·  {yourScore}-{opponentScore}" : "";
            string activity = opponentIsHere ? "Here now" : Ago(now - updatedAt);
            return $"{length}{score}  ·  {activity}";
        }

        private static string Ago(long seconds)
        {
            if (seconds < 60) return "Just now";
            if (seconds < 3600) return $"{seconds / 60} min ago";
            if (seconds < 86400) return $"{seconds / 3600} h ago";
            long days = seconds / 86400;
            return days == 1 ? "Yesterday" : $"{days} days ago";
        }

        /// <summary>Puts matches that wait for the player first, and then the most recent ones.</summary>
        public static int Compare(OnlineMatch a, OnlineMatch b)
        {
            int byTurn = b.isYourTurn.CompareTo(a.isYourTurn);
            return byTurn != 0 ? byTurn : b.updatedAt.CompareTo(a.updatedAt);
        }
    }

    /// <summary>What happened in the player's matches since they were last looked at.</summary>
    public sealed class OnlineMatchNews
    {
        /// <summary>Invites that a friend has answered.</summary>
        public readonly List<OnlineMatch> Joined = new List<OnlineMatch>();
        /// <summary>Matches where the opponent has moved.</summary>
        public readonly List<OnlineMatch> YourTurn = new List<OnlineMatch>();

        /// <param name="isKnown">Tells which matches the player is following already, by code.</param>
        public static OnlineMatchNews Between(IEnumerable<OnlineMatch> before, IEnumerable<OnlineMatch> after, Predicate<string> isKnown)
        {
            var old = new Dictionary<string, OnlineMatch>();
            foreach (OnlineMatch match in before) old[match.roomCode] = match;

            var news = new OnlineMatchNews();
            foreach (OnlineMatch match in after)
            {
                if (match.IsClosed || isKnown(match.roomCode) || !old.TryGetValue(match.roomCode, out OnlineMatch previous)) continue;
                if (previous.IsWaiting && !match.IsWaiting) news.Joined.Add(match);
                else if (match.isYourTurn && !previous.isYourTurn) news.YourTurn.Add(match);
            }
            return news;
        }
    }
}
