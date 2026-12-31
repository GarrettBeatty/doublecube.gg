using System;

namespace DoubleCube.Engine
{
    /// <summary>
    /// The chance of winning a match from any score, between equal players.
    /// It's worked out from the rules and one assumption: how many wins are gammons.
    /// </summary>
    public static class MatchTable
    {
        /// <summary>The longest match covered, in points.</summary>
        public const int MaxLength = 15;

        private const float GammonShare = 0.24f;

        private static readonly float[] AfterCrawford = new float[MaxLength + 1];
        private static readonly float[,] Table = CreateTable();

        /// <param name="mine">Points I still need. Zero or less means I've won.</param>
        /// <param name="theirs">Points the other player still needs.</param>
        /// <param name="crawfordPlayed">True once the one game without the cube has been played.</param>
        public static float ChanceToWin(int mine, int theirs, bool crawfordPlayed)
        {
            if (mine <= 0) return 1f;
            if (theirs <= 0) return 0f;
            if (crawfordPlayed && theirs == 1) return AfterCrawford[mine];
            if (crawfordPlayed && mine == 1) return 1f - AfterCrawford[theirs];
            return Table[mine, theirs];
        }

        private static float[,] CreateTable()
        {
            // With the opponent one point away, the trailer doubles at once, so each game is worth 2 points or 4.
            float Trailing(int need) => need <= 0 ? 1f : AfterCrawford[need];
            AfterCrawford[1] = 0.5f;
            for (int need = 2; need <= MaxLength; need++)
            {
                AfterCrawford[need] = 0.5f * ((1f - GammonShare) * Trailing(need - 2) + GammonShare * Trailing(need - 4));
            }

            var table = new float[MaxLength + 1, MaxLength + 1];
            table[1, 1] = 0.5f;
            for (int need = 2; need <= MaxLength; need++)
            {
                // The Crawford game itself is played without the cube.
                table[need, 1] = 0.5f * ((1f - GammonShare) * Trailing(need - 1) + GammonShare * Trailing(need - 2));
                table[1, need] = 1f - table[need, 1];
            }

            var start = new Chances { Win = 0.5f, WinGammon = 0.5f * GammonShare, LoseGammon = 0.5f * GammonShare };
            for (int mine = 2; mine <= MaxLength; mine++)
            {
                for (int theirs = 2; theirs <= mine; theirs++)
                {
                    int m = mine, t = theirs;
                    var cube = new CubeMath((a, b) => a <= 0 ? 1f : b <= 0 ? 0f : table[a, b], m, t, start);
                    table[m, t] = m == t ? 0.5f : cube.Value(1, CubeHolder.Nobody, CubeMath.UsualLiveliness);
                    table[t, m] = 1f - table[m, t];
                }
            }
            return table;
        }
    }

    public enum CubeHolder
    {
        Nobody,
        Me,
        Them
    }

    /// <summary>
    /// What a position is worth with the doubling cube in play, as a chance of winning the match.
    /// It blends two simple extremes: a cube that's never turned again, and one that both players
    /// always turn at exactly the right moment. Real games fall in between.
    /// </summary>
    public sealed class CubeMath
    {
        /// <summary>How close a normal position is to the "right moment" extreme.</summary>
        public const float UsualLiveliness = 0.68f;

        private readonly Func<int, int, float> _chanceAtScore;
        private readonly int _mine;
        private readonly int _theirs;
        private readonly Chances _chances;

        // By stake. Zero means not worked out yet.
        private readonly float[] _myCashPoints = new float[MatchTable.MaxLength + 1];
        private readonly float[] _theirCashPoints = new float[MatchTable.MaxLength + 1];

        /// <param name="chanceAtScore">My chance of winning the match, from the points each player needs.</param>
        public CubeMath(Func<int, int, float> chanceAtScore, int mine, int theirs, in Chances chances)
        {
            _chanceAtScore = chanceAtScore;
            _mine = mine;
            _theirs = theirs;
            _chances = chances;
        }

        /// <summary>The match chance after winning this many points, or losing them when negative.</summary>
        public float After(int points)
        {
            return points >= 0 ? _chanceAtScore(_mine - points, _theirs) : _chanceAtScore(_mine, _theirs + points);
        }

        public float Value(int stake, CubeHolder holder, float liveliness)
        {
            float dead = _chances.Win * WhenWon(stake) + (1f - _chances.Win) * WhenLost(stake);
            return liveliness * LiveValue(_chances.Win, stake, holder) + (1f - liveliness) * dead;
        }

        /// <summary>What the bigger results are worth at this stake and score.</summary>
        public ResultValues Values(int stake)
        {
            float half = (After(stake) - After(-stake)) * 0.5f;
            return new ResultValues
            {
                WinGammon = (After(2 * stake) - After(stake)) / half,
                WinBackgammon = (After(3 * stake) - After(2 * stake)) / half,
                LoseGammon = (After(-stake) - After(-2 * stake)) / half,
                LoseBackgammon = (After(-2 * stake) - After(-3 * stake)) / half
            };
        }

        private float WhenWon(int stake)
        {
            return Average(stake, _chances.Win, _chances.WinGammon, _chances.WinBackgammon);
        }

        private float WhenLost(int stake)
        {
            return Average(-stake, 1f - _chances.Win, _chances.LoseGammon, _chances.LoseBackgammon);
        }

        private float Average(int points, float all, float gammons, float backgammons)
        {
            if (all <= 0f) return After(points);
            float gammonShare = gammons / all;
            float backgammonShare = backgammons / all;
            return (1f - gammonShare) * After(points)
                   + (gammonShare - backgammonShare) * After(2 * points)
                   + backgammonShare * After(3 * points);
        }

        /// <summary>
        /// With perfectly timed doubles, the value runs in straight lines between certain loss, the point where
        /// they can cash the game with a double, the point where I can, and certain win.
        /// </summary>
        private float LiveValue(float win, int stake, CubeHolder holder)
        {
            float low = 0f, lowValue = WhenLost(stake);
            float high = 1f, highValue = WhenWon(stake);

            if (holder != CubeHolder.Me && _theirs > stake)
            {
                float point = TheirCashPoint(stake);
                if (win >= point) { low = point; lowValue = After(-stake); }
                else { high = point; highValue = After(-stake); }
            }
            if (holder != CubeHolder.Them && _mine > stake)
            {
                float point = MyCashPoint(stake);
                if (win <= point)
                {
                    if (point < high) { high = point; highValue = After(stake); }
                }
                else if (point > low) { low = point; lowValue = After(stake); }
            }
            return high <= low ? highValue : lowValue + (highValue - lowValue) * (win - low) / (high - low);
        }

        /// <summary>The win chance at which they would do equally well to drop my double.</summary>
        private float MyCashPoint(int stake)
        {
            if (_myCashPoints[stake] == 0f) _myCashPoints[stake] = FindWin(After(stake), 2 * stake, CubeHolder.Them);
            return _myCashPoints[stake];
        }

        private float TheirCashPoint(int stake)
        {
            if (_theirCashPoints[stake] == 0f) _theirCashPoints[stake] = FindWin(After(-stake), 2 * stake, CubeHolder.Me);
            return _theirCashPoints[stake];
        }

        private float FindWin(float value, int stake, CubeHolder holder)
        {
            float low = 0f, high = 1f;
            for (int i = 0; i < 14; i++)
            {
                float middle = (low + high) * 0.5f;
                if (LiveValue(middle, stake, holder) < value) low = middle;
                else high = middle;
            }
            return (low + high) * 0.5f;
        }
    }
}
