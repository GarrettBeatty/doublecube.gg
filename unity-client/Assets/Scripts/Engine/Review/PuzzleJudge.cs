using System;
using System.Collections.Generic;
using System.Linq;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>
    /// Compares an answer to a puzzle with the best play, just as game review does.
    /// Call <see cref="Step"/> until it returns false, then read <see cref="Decision"/>.
    /// </summary>
    public sealed class PuzzleJudge
    {
        private readonly IAnalyst _analyst;
        private readonly BoardState _board;
        private readonly List<Move> _played;

        public ReviewedDecision Decision { get; private set; }

        /// <param name="played">A whole turn, or null to find only the best play.</param>
        public PuzzleJudge(Puzzle puzzle, List<Move> played, IEngine engine)
        {
            _board = puzzle.CreateBoard();
            _played = played;
            _analyst = engine.CreateAnalyst();
            // Without a match, a gammon is worth two games and a backgammon three, which is how the puzzles were chosen.
            _analyst.StartPlays(_board, null, Effort.Full, played);
        }

        public bool Step()
        {
            if (Decision != null) return false;
            if (_analyst.Step()) return true;

            RankedPlay best = _analyst.Plays[0];
            var decision = new ReviewedDecision { Kind = DecisionKind.Play, Player = _board.CurrentTurn, Board = _board, Played = _played, Best = best.Moves };
            if (_played != null)
            {
                BoardState result = GameReview.After(_board, _played);
                RankedPlay own = _analyst.Plays.First(p => GameReview.IsSamePosition(GameReview.After(_board, p.Moves), result));
                decision.Loss = Math.Max(0f, best.Score - own.Score);
                if (own == best) decision.Best = _played; // The same position, perhaps reached in another order
            }
            Decision = decision;
            return false;
        }
    }

    /// <summary>What to tell others about an answer without giving the puzzle away.</summary>
    public static class PuzzleShare
    {
        private const int Squares = 5;

        /// <summary>From 0 to 100, on the same scale as game review.</summary>
        public static int ScoreOf(float loss)
        {
            return new SkillResult(1, loss).Score;
        }

        public static string Describe(int number, float loss, int streak)
        {
            bool isBest = ReviewedDecision.VerdictOf(loss) == Verdict.Best;
            int full = isBest ? Squares : Math.Min(Squares - 1, ScoreOf(loss) * Squares / 100);
            string squares = string.Concat(Enumerable.Repeat("\U0001F7E9", full)) + string.Concat(Enumerable.Repeat("\u2B1C", Squares - full));
            string result = isBest ? "Found the best play!" : $"{ScoreOf(loss)}/100";
            string days = streak > 1 ? $"\n{streak} days in a row" : "";
            return $"DoubleCube daily puzzle #{number}\n{squares} {result}{days}\n";
        }
    }
}
