namespace DoubleCube.Engine
{
    /// <summary>
    /// What gammons and backgammons are worth on top of a plain win, where a plain win is worth 1.
    /// In a long match each adds about 1 more. Near the end of one they can be worth nothing, or everything.
    /// </summary>
    public struct ResultValues
    {
        public float WinGammon;
        public float WinBackgammon;
        public float LoseGammon;
        public float LoseBackgammon;

        public static readonly ResultValues Even = new ResultValues { WinGammon = 1f, WinBackgammon = 1f, LoseGammon = 1f, LoseBackgammon = 1f };

        /// <summary>From -1 for a certain plain loss to 1 for a certain plain win, and beyond for the bigger results.</summary>
        public float Score(in Chances chances)
        {
            return 2f * chances.Win - 1f
                   + chances.WinGammon * WinGammon + chances.WinBackgammon * WinBackgammon
                   - chances.LoseGammon * LoseGammon - chances.LoseBackgammon * LoseBackgammon;
        }

        public ResultValues ForOpponent()
        {
            return new ResultValues { WinGammon = LoseGammon, WinBackgammon = LoseBackgammon, LoseGammon = WinGammon, LoseBackgammon = WinBackgammon };
        }
    }
}
