using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>Reads the positions and plays in lessons. See <see cref="LessonStep"/> for how they are written.</summary>
    public static class LessonNotation
    {
        /// <summary>Converts between a point's index and the number printed next to it. It is its own inverse.</summary>
        public static int Printed(int point)
        {
            return 24 - point;
        }

        public static BoardState ReadPosition(LessonStep step)
        {
            var state = new BoardState { CubeEnabled = step.Cube };
            Place(state, step.White, PlayerColor.White);
            Place(state, step.Black, PlayerColor.Black);
            if (step.BlackDoubles)
            {
                state.CurrentTurn = PlayerColor.Black;
                if (!BackgammonRules.OfferDouble(state)) throw new FormatException("Black can't double here.");
            }
            else if (step.Kind == LessonStepKind.Move && step.Dice.HasValue)
            {
                BackgammonRules.SetDice(state, step.Dice.Value.Item1, step.Dice.Value.Item2);
            }
            return state;
        }

        /// <summary>The moves of a play as (from, to) pairs, each made with a single die.</summary>
        public static List<(int from, int to)> ReadPlay(string play, PlayerColor player)
        {
            var moves = new List<(int, int)>();
            foreach (string part in Words(play))
            {
                string[] ends = part.Split('/');
                if (ends.Length != 2) throw new FormatException($"\"{part}\" is not a move.");
                moves.Add((ReadPlace(ends[0], player), ReadPlace(ends[1], player)));
            }
            return moves;
        }

        private static void Place(BoardState state, string checkers, PlayerColor player)
        {
            bool isWhite = player == PlayerColor.White;
            foreach (string part in Words(checkers))
            {
                string[] pieces = part.Split('x');
                int count = pieces.Length > 1 ? int.Parse(pieces[1]) : 1;
                if (pieces[0] == "bar")
                {
                    if (isWhite) state.WhiteBar += count;
                    else state.BlackBar += count;
                }
                else if (pieces[0] == "off")
                {
                    if (isWhite) state.WhiteOff += count;
                    else state.BlackOff += count;
                }
                else
                {
                    int point = ReadPlace(pieces[0], player);
                    if (state.Points[point] != 0) throw new FormatException($"The {pieces[0]}-point is used twice.");
                    state.Points[point] = isWhite ? count : -count;
                }
            }
        }

        private static int ReadPlace(string place, PlayerColor player)
        {
            bool isWhite = player == PlayerColor.White;
            if (place == "bar") return isWhite ? Move.WhiteBar : Move.BlackBar;
            if (place == "off") return isWhite ? Move.WhiteOff : Move.BlackOff;
            int printed = int.Parse(place);
            if (printed < 1 || printed > 24) throw new FormatException($"There is no {printed}-point.");
            return Printed(printed);
        }

        private static string[] Words(string text)
        {
            return (text ?? "").Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
        }
    }
}
