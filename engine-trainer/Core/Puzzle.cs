using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace DoubleCube.Core
{
    /// <summary>
    /// A position and a roll, with one play to find. Puzzles are stored one to a line, such as
    /// "-BB-BCb--b---a--A-abbbbB-A 52": the other player's bar, then the points as the player to move numbers them,
    /// from 1 to 24, then that player's own bar. Capitals are the player's checkers and small letters the other's,
    /// with A for one, B for two and so on. Checkers that aren't there have been borne off.
    /// </summary>
    public sealed class Puzzle
    {
        private const int Places = 26;
        private const int BarPlace = 25;
        private const int Checkers = 15;

        // By place: positive for the player to move, who is always White
        private readonly int[] _places;

        public int Die1 { get; }
        public int Die2 { get; }

        private Puzzle(int[] places, int die1, int die2)
        {
            _places = places;
            Die1 = die1;
            Die2 = die2;
        }

        public static Puzzle FromText(string text)
        {
            if (text.Length != Places + 3 || text[Places] != ' ') throw new FormatException($"\"{text}\" is not a puzzle.");
            var places = new int[Places];
            for (int i = 0; i < Places; i++)
            {
                char c = text[i];
                places[i] = c == '-' ? 0
                          : c >= 'A' && c < 'A' + Checkers ? c - 'A' + 1
                          : c >= 'a' && c < 'a' + Checkers ? 'a' - c - 1
                          : throw new FormatException($"\"{c}\" is not a number of checkers.");
            }
            int die1 = text[Places + 1] - '0', die2 = text[Places + 2] - '0';
            if (die1 < 1 || die1 > 6 || die2 < 1 || die2 > 6) throw new FormatException($"\"{text}\" has no such dice.");
            if (places[0] > 0 || places[BarPlace] < 0) throw new FormatException($"\"{text}\" has a checker on the wrong bar.");
            if (places.Where(n => n > 0).Sum() > Checkers || places.Where(n => n < 0).Sum() < -Checkers) throw new FormatException($"\"{text}\" has too many checkers.");
            return new Puzzle(places, die1, die2);
        }

        /// <param name="board">With White to move and the dice on the table.</param>
        public static Puzzle FromBoard(BoardState board)
        {
            var places = new int[Places];
            places[0] = -board.BlackBar;
            places[BarPlace] = board.WhiteBar;
            for (int point = 0; point < 24; point++) places[24 - point] = board.Points[point];
            return new Puzzle(places, board.Dice[0], board.Dice[1]);
        }

        public override string ToString()
        {
            var text = new StringBuilder();
            foreach (int n in _places) text.Append(n == 0 ? '-' : n > 0 ? (char)('A' + n - 1) : (char)('a' - n - 1));
            return text.Append(' ').Append(Die1).Append(Die2).ToString();
        }

        /// <summary>The position with White to move and the dice rolled. There is no doubling in a puzzle.</summary>
        public BoardState CreateBoard()
        {
            var board = new BoardState { CubeEnabled = false, BlackBar = -_places[0], WhiteBar = _places[BarPlace] };
            for (int point = 0; point < 24; point++) board.Points[point] = _places[24 - point];
            board.WhiteOff = Checkers - _places.Where(n => n > 0).Sum();
            board.BlackOff = Checkers + _places.Where(n => n < 0).Sum();
            BackgammonRules.SetDice(board, Die1, Die2);
            return board;
        }

        // ------------------------------------------------------------------
        // Answers
        // ------------------------------------------------------------------

        /// <summary>Writes a play as the starting point and die of each move, such as "11.5,16.2".</summary>
        public static string WritePlay(IEnumerable<Move> moves)
        {
            return string.Join(",", moves.Select(m => string.Format(CultureInfo.InvariantCulture, "{0}.{1}", m.From, m.DieUsed)));
        }

        /// <summary>Returns null when the text isn't a whole legal turn here.</summary>
        public List<Move> ReadPlay(string text)
        {
            var moves = new List<Move>();
            BoardState board = CreateBoard();
            foreach (string part in (text ?? "").Split(','))
            {
                string[] fields = part.Split('.');
                if (fields.Length != 2 || !int.TryParse(fields[0], NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out int from)
                    || !int.TryParse(fields[1], NumberStyles.None, CultureInfo.InvariantCulture, out int die)) return null;
                int index = BackgammonRules.GetLegalMoves(board).FindIndex(m => m.From == from && m.DieUsed == die);
                if (index < 0) return null;
                Move move = BackgammonRules.GetLegalMoves(board)[index];
                BackgammonRules.ApplyMove(board, move);
                moves.Add(move);
            }
            return BackgammonRules.GetLegalMoves(board).Count == 0 ? moves : null;
        }
    }
}
