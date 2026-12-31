using System.Collections.Generic;
using System.Linq;

namespace DoubleCube.Core
{
    /// <summary>
    /// Puts into words why a move isn't legal. The rules have already refused it by the time this is asked,
    /// so nothing here decides what may be played.
    /// </summary>
    public static class MoveExplainer
    {
        public static string WhyNot(BoardState state, int from, int to)
        {
            PlayerColor player = state.CurrentTurn;
            bool isWhite = player == PlayerColor.White;
            int bar = isWhite ? Move.WhiteBar : Move.BlackBar;
            int off = isWhite ? Move.WhiteOff : Move.BlackOff;

            if (state.GetBarCount(player) > 0 && from != bar) return "Your checker on the bar has to enter first.";
            if (from == to) return "That checker can't move with these dice.";
            if (to == off && !state.AllInHomeBoard(player)) return "You can only take checkers off once all of them are home.";
            if (state.CountAt(to, player.Opponent()) > 1) return "That point is blocked. You can't land on two or more of the other player's checkers.";

            int distance = isWhite ? to - from : from - to;
            if (distance < 0) return "That's backwards. Your checkers move toward the 1-point.";

            string dice = Describe(state.RemainingDice);
            if (to == off) return $"You have {dice} to play, and that doesn't take this checker off.";
            if (state.RemainingDice.Contains(distance)) return "You have to use both dice when you can, and that move would waste one.";
            if (CanAddUpTo(state.RemainingDice, distance)) return "Every stop on the way has to be open too, and here one is blocked.";
            return $"That's {distance} away, and you have {dice} to play.";
        }

        private static string Describe(List<int> dice)
        {
            if (dice.Count == 1) return Named(dice[0]);
            if (dice.Distinct().Count() == 1) return $"{dice.Count} moves of {dice[0]}";
            return $"{Named(dice[0])} and {Named(dice[1])}";
        }

        private static string Named(int die)
        {
            return $"a {die}";
        }

        private static bool CanAddUpTo(List<int> dice, int distance)
        {
            int sum = 0;
            bool isDouble = dice.Distinct().Count() == 1;
            foreach (int die in dice)
            {
                sum += die;
                if (isDouble && sum == distance) return true;
            }
            return sum == distance;
        }
    }
}
