using System;

namespace OpenBackgammon.Core
{
    public enum PlayerColor
    {
        White = 0,
        Black = 1
    }

    public static class PlayerColorExtensions
    {
        public static PlayerColor Opponent(this PlayerColor color)
        {
            return color == PlayerColor.White ? PlayerColor.Black : PlayerColor.White;
        }
    }

    public enum TurnPhase
    {
        WaitingForRoll,
        Moving,
        DoubleOffered,
        GameOver
    }

    public enum WinType
    {
        None,
        Normal,
        Gammon,
        Backgammon
    }

    public readonly struct WinInfo : IEquatable<WinInfo>
    {
        public readonly PlayerColor Winner;
        public readonly WinType Type;
        public readonly int Points;

        public WinInfo(PlayerColor winner, WinType type, int points)
        {
            Winner = winner;
            Type = type;
            Points = points;
        }

        public bool Equals(WinInfo other)
        {
            return Winner == other.Winner && Type == other.Type && Points == other.Points;
        }

        public override bool Equals(object obj)
        {
            return obj is WinInfo other && Equals(other);
        }

        public override int GetHashCode()
        {
            unchecked
            {
                int hash = (int)Winner;
                hash = (hash * 397) ^ (int)Type;
                hash = (hash * 397) ^ Points;
                return hash;
            }
        }

        public static bool operator ==(WinInfo left, WinInfo right) => left.Equals(right);
        public static bool operator !=(WinInfo left, WinInfo right) => !left.Equals(right);

        public override string ToString()
        {
            return $"{Winner} wins ({Type}, {Points} pt{(Points == 1 ? "" : "s")})";
        }
    }

    public readonly struct Move : IEquatable<Move>
    {
        public const int WhiteBar = -1;
        public const int BlackBar = 24;
        public const int WhiteOff = 24;
        public const int BlackOff = -1;

        public readonly int From;
        public readonly int To;
        public readonly int DieUsed;
        public readonly bool IsHit;
        public readonly bool IsBearOff;
        public readonly bool IsBarEntry;

        public Move(int from, int to, int dieUsed, bool isHit, bool isBearOff, bool isBarEntry)
        {
            From = from;
            To = to;
            DieUsed = dieUsed;
            IsHit = isHit;
            IsBearOff = isBearOff;
            IsBarEntry = isBarEntry;
        }

        public bool Equals(Move other)
        {
            return From == other.From
                && To == other.To
                && DieUsed == other.DieUsed
                && IsHit == other.IsHit
                && IsBearOff == other.IsBearOff
                && IsBarEntry == other.IsBarEntry;
        }

        public override bool Equals(object obj)
        {
            return obj is Move other && Equals(other);
        }

        public override int GetHashCode()
        {
            unchecked
            {
                int hash = From;
                hash = (hash * 397) ^ To;
                hash = (hash * 397) ^ DieUsed;
                hash = (hash * 397) ^ (IsHit ? 1 : 0);
                hash = (hash * 397) ^ (IsBearOff ? 1 : 0);
                hash = (hash * 397) ^ (IsBarEntry ? 1 : 0);
                return hash;
            }
        }

        public static bool operator ==(Move left, Move right) => left.Equals(right);
        public static bool operator !=(Move left, Move right) => !left.Equals(right);

        public override string ToString()
        {
            string fromStr = IsBarEntry ? "Bar" : From.ToString();
            string toStr = IsBearOff ? "Off" : To.ToString();
            string hitStr = IsHit ? "*" : "";
            return $"{fromStr}->{toStr}{hitStr} (d{DieUsed})";
        }
    }
}
