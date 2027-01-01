using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>A player's offer to lose the current game, which waits for the other one's answer.</summary>
    public readonly struct ResignOffer
    {
        public readonly PlayerColor By;
        public readonly WinType Type;

        public ResignOffer(PlayerColor by, WinType type)
        {
            By = by;
            Type = type;
        }
    }

    /// <summary>What a player can offer when giving up a game. The same rules as on the server.</summary>
    public static class Resignation
    {
        /// <summary>How many times the cube's value a game costs.</summary>
        public static int Factor(WinType type)
        {
            return type == WinType.Backgammon ? 3 : type == WinType.Gammon ? 2 : 1;
        }

        /// <summary>Whether the offer needs no answer, because the opponent couldn't win more by playing on.</summary>
        /// <param name="pointsToWin">What the opponent still needs to win the match.</param>
        public static bool EndsAtOnce(BoardState state, PlayerColor player, WinType type, int pointsToWin)
        {
            return state.GetOffCount(player) > 0
                   || type == WinType.Backgammon
                   || Factor(type) * state.DoublingCube >= pointsToWin;
        }

        /// <summary>The offers that make sense, from the smallest up. Every one except the last needs an answer.</summary>
        public static List<WinType> Choices(BoardState state, PlayerColor player, int pointsToWin)
        {
            var choices = new List<WinType>();
            foreach (WinType type in new[] { WinType.Normal, WinType.Gammon, WinType.Backgammon })
            {
                choices.Add(type);
                if (EndsAtOnce(state, player, type, pointsToWin)) break;
            }
            return choices;
        }
    }
}
