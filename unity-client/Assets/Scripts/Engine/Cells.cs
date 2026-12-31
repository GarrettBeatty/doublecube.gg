using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>
    /// The engine's compact board: one row of 52 checker counts, 26 for each player.
    /// Each player's half counts from their own side: 0 is borne off, 1 to 24 is the distance left to bear off,
    /// and 25 is the bar. So both players look the same, and point p for one is point 25 - p for the other.
    /// </summary>
    public static class Cells
    {
        public const int Off = 0;
        public const int Bar = 25;
        public const int Side = 26;
        public const int Length = 2 * Side;

        /// <summary>Writes the board with <paramref name="first"/>'s checkers in the first half.</summary>
        public static void Write(BoardState board, PlayerColor first, sbyte[] cells)
        {
            WriteSide(board, first, cells, 0);
            WriteSide(board, first.Opponent(), cells, Side);
        }

        private static void WriteSide(BoardState board, PlayerColor color, sbyte[] cells, int start)
        {
            cells[start + Off] = (sbyte)board.GetOffCount(color);
            cells[start + Bar] = (sbyte)board.GetBarCount(color);
            for (int distance = 1; distance <= 24; distance++)
            {
                cells[start + distance] = (sbyte)board.CountAt(ToPoint(distance, color), color);
            }
        }

        /// <summary>Converts a distance to the board's numbering, including the bar and borne-off places.</summary>
        public static int ToPoint(int distance, PlayerColor color)
        {
            return color == PlayerColor.White ? 24 - distance : distance - 1;
        }

        /// <summary>The distance of the checker furthest from home, or 0 when all are off.</summary>
        public static int Furthest(sbyte[] cells, int start)
        {
            for (int i = Bar; i > 0; i--)
            {
                if (cells[start + i] > 0) return i;
            }
            return 0;
        }

        /// <summary>True while the players can still block or hit each other.</summary>
        public static bool HasContact(sbyte[] cells, int start)
        {
            return Furthest(cells, start) + Furthest(cells, start + Side) > 25;
        }

        /// <summary>What a player who has just borne off everything wins: 1, 2 for a gammon, 3 for a backgammon.</summary>
        public static int WinSize(sbyte[] cells, int loserStart)
        {
            if (cells[loserStart + Off] > 0) return 1;
            return Furthest(cells, loserStart) >= 19 ? 3 : 2;
        }
    }
}
