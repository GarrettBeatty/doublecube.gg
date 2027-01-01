using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace DoubleCube.Core
{
    /// <summary>The player's first answer to one day's puzzle, which is the one that counts.</summary>
    public sealed class PuzzleAnswer
    {
        public int Number;

        /// <summary>What it cost compared with the best play, where 1 is the value of a plain win compared with an even game.</summary>
        public float Loss;

        /// <summary>The moves, as <see cref="Puzzle.WritePlay"/> writes them.</summary>
        public string Play;
    }

    /// <summary>
    /// Which daily puzzles the player has answered. Everything is worked out from the answers, and none is ever dropped.
    /// So a wrong clock can't lose a streak: answers from the future wait until their day comes, and after the clock is
    /// put right everything is as it was.
    /// </summary>
    public sealed class PuzzleProgress
    {
        // Losses are stored as whole numbers of this size.
        private const float StoredUnit = 0.0001f;

        private readonly SortedList<int, PuzzleAnswer> _answers = new SortedList<int, PuzzleAnswer>();

        /// <summary>Returns null when that puzzle hasn't been answered.</summary>
        public PuzzleAnswer AnswerTo(int number)
        {
            return _answers.TryGetValue(number, out PuzzleAnswer answer) ? answer : null;
        }

        /// <summary>Returns false, changing nothing, when there is an answer already.</summary>
        public bool Add(PuzzleAnswer answer)
        {
            if (_answers.ContainsKey(answer.Number)) return false;
            _answers.Add(answer.Number, answer);
            return true;
        }

        /// <summary>
        /// How many days in a row the player has answered. Today doesn't break it while there's still time.
        /// Tomorrow counts too: someone who flies west can get a date they already had.
        /// </summary>
        public int StreakOn(int today)
        {
            int last = today + 1;
            while (!_answers.ContainsKey(last))
            {
                if (--last < today - 1) return 0;
            }
            int first = last;
            while (_answers.ContainsKey(first)) first--;
            return last - first;
        }

        /// <summary>One answer after another, as number:loss:play.</summary>
        public string ToText()
        {
            return string.Join(";", _answers.Values.Select(a => string.Format(CultureInfo.InvariantCulture, "{0}:{1}:{2}",
                a.Number, (long)Math.Round(a.Loss / StoredUnit), a.Play)));
        }

        /// <summary>Skips anything it can't read.</summary>
        public static PuzzleProgress FromText(string text)
        {
            var progress = new PuzzleProgress();
            foreach (string part in (text ?? "").Split(';'))
            {
                string[] fields = part.Split(':');
                if (fields.Length < 3
                    || !int.TryParse(fields[0], NumberStyles.None, CultureInfo.InvariantCulture, out int number)
                    || !int.TryParse(fields[1], NumberStyles.None, CultureInfo.InvariantCulture, out int loss)) continue;
                progress.Add(new PuzzleAnswer { Number = number, Loss = loss * StoredUnit, Play = fields[2] });
            }
            return progress;
        }
    }
}
