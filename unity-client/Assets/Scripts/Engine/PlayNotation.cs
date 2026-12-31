using System.Collections.Generic;
using System.Text;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>
    /// Writes plays the way backgammon books do, with points numbered from the mover's side:
    /// "13/7, 8/7", "bar/22", "6/off(2)". A star marks a hit.
    /// </summary>
    public static class PlayNotation
    {
        public static string Describe(IReadOnlyList<Move> moves, PlayerColor player)
        {
            // Join the steps of one checker, unless it hits something along the way.
            var legs = new List<(int from, int to, bool isHit)>();
            foreach (Move move in moves)
            {
                int from = ToNumber(move.From, player);
                int to = ToNumber(move.To, player);
                int earlier = legs.FindIndex(leg => leg.to == from && !leg.isHit);
                if (earlier >= 0) legs[earlier] = (legs[earlier].from, to, move.IsHit);
                else legs.Add((from, to, move.IsHit));
            }
            legs.Sort((a, b) => a.from != b.from ? b.from.CompareTo(a.from) : b.to.CompareTo(a.to));

            var text = new StringBuilder();
            for (int i = 0; i < legs.Count;)
            {
                (int from, int to, _) = legs[i];
                int count = 0;
                bool isHit = false;
                for (; i < legs.Count && legs[i].from == from && legs[i].to == to; i++)
                {
                    count++;
                    isHit |= legs[i].isHit;
                }

                if (text.Length > 0) text.Append(", ");
                text.Append(from == Cells.Bar ? "bar" : from.ToString()).Append('/').Append(to == Cells.Off ? "off" : to.ToString());
                if (isHit) text.Append('*');
                if (count > 1) text.Append('(').Append(count).Append(')');
            }
            return text.ToString();
        }

        private static int ToNumber(int point, PlayerColor player)
        {
            return player == PlayerColor.White ? 24 - point : point + 1;
        }
    }
}
