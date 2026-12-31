using System;

namespace DoubleCube.Engine
{
    /// <summary>
    /// Judges positions with a <see cref="Brain"/>, by itself or by looking ahead over every possible roll.
    /// It reuses its memory, so keep one per thread.
    /// </summary>
    public sealed class Evaluator
    {
        public readonly Brain Brain;

        private readonly Memory _contact;
        private readonly Memory _race;
        private readonly float[] _hidden;
        private readonly float[] _outputs = new float[Network.OutputCount];
        private readonly sbyte[] _position = new sbyte[Cells.Length];
        private readonly PlayGenerator _replies = new PlayGenerator();

        public Evaluator(Brain brain)
        {
            Brain = brain;
            _contact = new Memory(brain.Contact);
            _race = new Memory(brain.Race);
            _hidden = new float[Math.Max(brain.Contact.HiddenCount, brain.Race.HiddenCount)];
        }

        /// <summary>The chances of the player in the given half, who is about to roll.</summary>
        /// <param name="start">Where the 52 cells start.</param>
        /// <param name="rollerIsSecond">True when the player about to roll has the second half.</param>
        public Chances Judge(sbyte[] cells, int start, bool rollerIsSecond)
        {
            int roller = rollerIsSecond ? start + Cells.Side : start;
            int other = rollerIsSecond ? start : start + Cells.Side;
            if (cells[other + Cells.Off] == 15) return Chances.Won(Cells.WinSize(cells, roller)).ForOpponent();

            Memory memory = Cells.HasContact(cells, start) ? _contact : _race;
            memory.MoveTo(cells, roller, other);
            memory.Network.Finish(memory.Sums, _hidden, _outputs);
            return ToChances(_outputs, canWinGammon: cells[other + Cells.Off] == 0, canLoseGammon: cells[roller + Cells.Off] == 0);
        }

        /// <summary>Like <see cref="Judge"/>, but averaged over the best play of each of the 21 rolls. About 400 times the work.</summary>
        /// <param name="rollerValues">What the results are worth to the player about to roll, which decides their best plays.</param>
        public Chances LookAhead(sbyte[] cells, int start, bool rollerIsSecond, in ResultValues rollerValues)
        {
            int roller = rollerIsSecond ? start + Cells.Side : start;
            int other = rollerIsSecond ? start : start + Cells.Side;
            if (cells[other + Cells.Off] == 15) return Judge(cells, start, rollerIsSecond);

            Buffer.BlockCopy(cells, roller, _position, 0, Cells.Side);
            Buffer.BlockCopy(cells, other, _position, Cells.Side, Cells.Side);

            var average = new Chances();
            for (int die1 = 1; die1 <= 6; die1++)
            {
                for (int die2 = die1; die2 <= 6; die2++)
                {
                    _replies.Generate(_position, 0, die1, die2);
                    average.Add(FindBest(_replies, rollerValues, out _), (die1 == die2 ? 1f : 2f) / 36f);
                }
            }
            return average;
        }

        /// <summary>Finds the generated play that the mover, who has the first half, should like best.</summary>
        /// <returns>The mover's chances after that play.</returns>
        public Chances FindBest(PlayGenerator plays, in ResultValues moverValues, out int index)
        {
            Chances best = default;
            float bestScore = float.NegativeInfinity;
            index = 0;
            for (int i = 0; i < plays.Count; i++)
            {
                Chances chances = Judge(plays.Results, i * Cells.Length, rollerIsSecond: true).ForOpponent();
                float score = moverValues.Score(chances);
                if (score <= bestScore) continue;
                bestScore = score;
                best = chances;
                index = i;
            }
            return best;
        }

        private static Chances ToChances(float[] outputs, bool canWinGammon, bool canLoseGammon)
        {
            // The network answers each question separately, so make sure the answers fit together.
            float win = outputs[0];
            float winGammon = canWinGammon ? Math.Min(outputs[1], win) : 0f;
            float loseGammon = canLoseGammon ? Math.Min(outputs[3], 1f - win) : 0f;
            return new Chances
            {
                Win = win,
                WinGammon = winGammon,
                WinBackgammon = Math.Min(outputs[2], winGammon),
                LoseGammon = loseGammon,
                LoseBackgammon = Math.Min(outputs[4], loseGammon)
            };
        }

        /// <summary>
        /// A network's hidden layer for the last position it saw. The plays of one roll differ by only
        /// a few checkers, so moving on to the next position takes much less work than starting over.
        /// </summary>
        private sealed class Memory
        {
            // Rounding errors pile up slowly, so start over once in a while.
            private const int MovesBeforeRefresh = 200;

            public readonly Network Network;
            public readonly float[] Sums;
            private readonly sbyte[] _cells = new sbyte[Cells.Length];
            private int _movesLeft;

            public Memory(Network network)
            {
                Network = network;
                Sums = new float[network.HiddenCount];
            }

            public void MoveTo(sbyte[] cells, int roller, int other)
            {
                if (_movesLeft-- <= 0)
                {
                    _movesLeft = MovesBeforeRefresh;
                    Array.Clear(_cells, 0, Cells.Length);
                    Network.StartSums(Sums);
                }

                for (int cell = 0; cell < Cells.Length; cell++)
                {
                    int checkers = Network.CellAt(cells, roller, other, cell);
                    if (checkers == _cells[cell]) continue;
                    Network.ChangeCell(Sums, cell, _cells[cell], checkers);
                    _cells[cell] = (sbyte)checkers;
                }
            }
        }
    }
}
