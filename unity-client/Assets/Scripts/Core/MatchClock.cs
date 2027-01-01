using System;

namespace DoubleCube.Core
{
    /// <summary>
    /// The time both players have left, as the server last told it. Times are in seconds, and "now" is this device's own
    /// running time, so the two clocks never have to agree. The server alone decides when somebody's time is up.
    /// </summary>
    public sealed class MatchClock
    {
        /// <summary>The server gives this much for every turn, and this much for the match per point it is played to.</summary>
        public const int FreeSecondsPerTurn = 12;
        public const int BankMinutesPerPoint = 2;

        /// <summary>From here on, the game warns the player.</summary>
        public const float ShortTime = 20f;

        private readonly float _free;
        private readonly float _whiteBank;
        private readonly float _blackBank;
        private readonly float? _nextGameIn;
        private readonly float? _startsWithin;
        private readonly float _toldAt;

        /// <summary>Whose time is running. Nobody's before both players have been there, and between games.</summary>
        public PlayerColor? Running { get; }

        public MatchClock(PlayerColor? running, float free, float whiteBank, float blackBank, float? nextGameIn, float toldAt, float? startsWithin = null)
        {
            Running = running;
            _free = free;
            _whiteBank = whiteBank;
            _blackBank = blackBank;
            _nextGameIn = nextGameIn;
            _toldAt = toldAt;
            _startsWithin = startsWithin;
        }

        /// <summary>What is left of this turn's free time. None for a player whose time isn't running.</summary>
        public float FreeOf(PlayerColor color, float now)
        {
            return color == Running ? Math.Max(0f, _free - (now - _toldAt)) : 0f;
        }

        public float BankOf(PlayerColor color, float now)
        {
            float bank = color == PlayerColor.White ? _whiteBank : _blackBank;
            return color == Running ? Math.Max(0f, bank - Math.Max(0f, now - _toldAt - _free)) : bank;
        }

        /// <summary>Whether the running player has to hurry.</summary>
        public bool IsShort(float now)
        {
            return Running.HasValue && FreeOf(Running.Value, now) + BankOf(Running.Value, now) <= ShortTime;
        }

        /// <summary>How long until the next game begins by itself, or null when it doesn't.</summary>
        public float? NextGameIn(float now)
        {
            return _nextGameIn.HasValue ? Math.Max(0f, _nextGameIn.Value - (now - _toldAt)) : (float?)null;
        }

        /// <summary>Whether a match between strangers doesn't count yet, because one of them hasn't played.</summary>
        public bool IsStarting => _startsWithin.HasValue;

        /// <summary>How long whoever has to play has left before such a match is called off, or null in every other one.</summary>
        public float? StartsWithin(float now)
        {
            return _startsWithin.HasValue ? Math.Max(0f, _startsWithin.Value - (now - _toldAt)) : (float?)null;
        }

        /// <summary>Rounds up, so that 0:00 really means that no time is left.</summary>
        public static int WholeSeconds(float seconds)
        {
            return (int)Math.Ceiling(seconds);
        }

        public static string Format(int seconds)
        {
            return $"{seconds / 60}:{seconds % 60:00}";
        }
    }

    /// <summary>The time both players have left, in milliseconds from when the message was sent.</summary>
    [Serializable]
    public class SerializedClock
    {
        /// <summary>white, black or none. Empty in a match without a clock.</summary>
        public string running;
        public int freeMs;
        public int whiteBankMs;
        public int blackBankMs;
        /// <summary>Only there between two games.</summary>
        public int nextGameMs;
        /// <summary>Only there in a match between strangers that doesn't count yet.</summary>
        public int startMs;

        /// <summary>Returns null when the message had no clock in it.</summary>
        public static MatchClock Read(SerializedClock clock, float now)
        {
            if (string.IsNullOrEmpty(clock?.running)) return null;
            PlayerColor? running = clock.running == "none" ? (PlayerColor?)null : clock.running == "black" ? PlayerColor.Black : PlayerColor.White;
            return new MatchClock(running, clock.freeMs / 1000f, clock.whiteBankMs / 1000f, clock.blackBankMs / 1000f,
                clock.nextGameMs > 0 ? clock.nextGameMs / 1000f : (float?)null, now,
                clock.startMs > 0 ? clock.startMs / 1000f : (float?)null);
        }
    }
}
