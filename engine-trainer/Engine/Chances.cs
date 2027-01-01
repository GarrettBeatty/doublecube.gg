using System;

namespace DoubleCube.Engine
{
    /// <summary>
    /// How a game is likely to end, for the player about to roll. Each chance includes the bigger results:
    /// Win counts gammons, and WinGammon counts backgammons.
    /// </summary>
    public struct Chances
    {
        public float Win;
        public float WinGammon;
        public float WinBackgammon;
        public float LoseGammon;
        public float LoseBackgammon;

        /// <summary>Average points won per game at stake 1, without doubling.</summary>
        public float Equity => 2f * Win - 1f + WinGammon + WinBackgammon - LoseGammon - LoseBackgammon;

        /// <summary>The same position as the other player sees it.</summary>
        public Chances ForOpponent()
        {
            return new Chances
            {
                Win = 1f - Win,
                WinGammon = LoseGammon,
                WinBackgammon = LoseBackgammon,
                LoseGammon = WinGammon,
                LoseBackgammon = WinBackgammon
            };
        }

        /// <summary>A game already won, by 1, 2 or 3 times the stake.</summary>
        public static Chances Won(int size)
        {
            return new Chances { Win = 1f, WinGammon = size >= 2 ? 1f : 0f, WinBackgammon = size >= 3 ? 1f : 0f };
        }

        /// <summary>The same position as judged by someone a little too hopeful, or too gloomy when negative.</summary>
        public Chances Shifted(float win)
        {
            float shifted = Math.Max(0.001f, Math.Min(0.999f, Win + win));
            float won = Win > 0f ? shifted / Win : 0f;
            float lost = Win < 1f ? (1f - shifted) / (1f - Win) : 0f;
            return new Chances
            {
                Win = shifted,
                WinGammon = WinGammon * won,
                WinBackgammon = WinBackgammon * won,
                LoseGammon = LoseGammon * lost,
                LoseBackgammon = LoseBackgammon * lost
            };
        }

        public void Add(in Chances other, float weight)
        {
            Win += other.Win * weight;
            WinGammon += other.WinGammon * weight;
            WinBackgammon += other.WinBackgammon * weight;
            LoseGammon += other.LoseGammon * weight;
            LoseBackgammon += other.LoseBackgammon * weight;
        }
    }
}
