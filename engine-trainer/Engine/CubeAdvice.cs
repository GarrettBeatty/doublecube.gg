using System;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>
    /// The three ways a doubling decision can go, each as the doubling player's chance of winning the match.
    /// </summary>
    public struct CubeAdvice
    {
        public float NoDouble;
        public float DoubleTake;
        public float DoubleDrop;

        /// <summary>The match chance that a difference of 1 in a play's score is worth, to compare the two kinds of decisions.</summary>
        public float ScoreUnit;

        /// <summary>The position itself, for the player who may double.</summary>
        public Chances Chances;

        public bool ShouldTake => DoubleTake <= DoubleDrop;
        /// <summary>Asks for a small gain, so nobody turns a cube that no longer matters.</summary>
        public bool ShouldDouble => Math.Min(DoubleTake, DoubleDrop) > NoDouble + 0.0005f;

        /// <summary>So far ahead that playing on for a gammon is worth more than the drop.</summary>
        public bool IsTooGood => !ShouldTake && NoDouble >= DoubleDrop;

        /// <param name="board">The position before the roll. The player on turn is the one who may double.</param>
        public static CubeAdvice For(BoardState board, MatchState match, in Chances chances)
        {
            PlayerColor me = board.CurrentTurn;
            int stake = board.DoublingCube;
            CubeMath math = MathFor(match, me, chances);
            float liveliness = Liveliness(board);
            CubeHolder holder = !board.CubeOwner.HasValue ? CubeHolder.Nobody
                              : board.CubeOwner.Value == me ? CubeHolder.Me
                              : CubeHolder.Them;
            return new CubeAdvice
            {
                Chances = chances,
                NoDouble = math.Value(stake, holder, liveliness),
                DoubleTake = math.Value(2 * stake, CubeHolder.Them, liveliness),
                DoubleDrop = math.After(stake),
                ScoreUnit = (math.After(stake) - math.After(-stake)) * 0.5f
            };
        }

        /// <summary>What each kind of result is worth to a player at the current score and stake.</summary>
        public static ResultValues ValuesFor(BoardState board, MatchState match, PlayerColor player)
        {
            return match == null ? ResultValues.Even : MathFor(match, player, default).Values(board.DoublingCube);
        }

        /// <summary>The match chance that a difference of 1 in a play's score is worth to a player.</summary>
        public static float ScoreUnitFor(BoardState board, MatchState match, PlayerColor player)
        {
            CubeMath math = MathFor(match, player, default);
            return (math.After(board.DoublingCube) - math.After(-board.DoublingCube)) * 0.5f;
        }

        private static CubeMath MathFor(MatchState match, PlayerColor me, in Chances chances)
        {
            bool crawfordPlayed = match.CrawfordPlayed || match.IsCrawfordGame;
            return new CubeMath((mine, theirs) => MatchTable.ChanceToWin(mine, theirs, crawfordPlayed),
                match.PointsNeeded(me), match.PointsNeeded(me.Opponent()), chances);
        }

        /// <summary>Near the end of a race there's little time left to turn the cube at the right moment.</summary>
        private static float Liveliness(BoardState board)
        {
            int fewestPips = Math.Min(board.GetPipCount(PlayerColor.White), board.GetPipCount(PlayerColor.Black));
            float timeLeft = Math.Max(0f, Math.Min(1f, (fewestPips - 8) / 40f));
            return CubeMath.UsualLiveliness * timeLeft;
        }
    }
}
