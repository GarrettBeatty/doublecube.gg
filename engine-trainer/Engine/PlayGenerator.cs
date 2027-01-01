using System;
using System.Collections.Generic;

namespace DoubleCube.Engine
{
    /// <summary>
    /// Finds every different position the first player can legally reach with a roll.
    /// One instance reuses its memory between rolls, so keep one per thread.
    /// </summary>
    public sealed class PlayGenerator
    {
        private static readonly ulong[] CellKeys = CreateCellKeys();

        private readonly sbyte[][] _work = new sbyte[5][];
        private readonly int[] _dice = new int[4];
        private int _diceCount;
        private bool _diceDiffer;
        private int _mostDiceUsed;

        // Set when one die can be played but not both, and the larger one can: then it has to be that one.
        private bool _isSmallDieAloneBarred;

        private sbyte[] _results = new sbyte[256 * Cells.Length];
        private int[] _steps = new int[256];
        private readonly ulong[] _seenKeys = new ulong[4096];
        private readonly int[] _seenStamps = new int[4096];
        private int _stamp;

        /// <summary>The resulting positions, one after another. Result i starts at i * Cells.Length.</summary>
        public sbyte[] Results => _results;

        /// <summary>How many results there are. A roll that can't be played gives one: the unchanged position.</summary>
        public int Count { get; private set; }

        public PlayGenerator()
        {
            for (int i = 0; i < _work.Length; i++) _work[i] = new sbyte[Cells.Length];
        }

        public void Generate(sbyte[] cells, int start, int die1, int die2)
        {
            _dice[0] = Math.Max(die1, die2);
            _dice[1] = Math.Min(die1, die2);
            _dice[2] = _dice[3] = die1;
            Generate(cells, start, die1 == die2 ? 4 : 2);
        }

        /// <summary>For a turn that may be partly played: finds what can be done with the dice that are left.</summary>
        public void Generate(sbyte[] cells, int start, IReadOnlyList<int> diceLeft)
        {
            for (int i = 0; i < diceLeft.Count; i++) _dice[i] = diceLeft[i];
            if (diceLeft.Count == 2 && _dice[0] < _dice[1]) (_dice[0], _dice[1]) = (_dice[1], _dice[0]);
            Generate(cells, start, diceLeft.Count);
        }

        private void Generate(sbyte[] cells, int start, int diceCount)
        {
            Buffer.BlockCopy(cells, start, _work[0], 0, Cells.Length);
            _mostDiceUsed = 0;
            _diceCount = diceCount;
            _diceDiffer = diceCount == 2 && _dice[0] != _dice[1];
            _isSmallDieAloneBarred = false;
            Clear();
            Explore(0, Cells.Bar, 0UL, 0);
            if (!_diceDiffer) return;

            _isSmallDieAloneBarred = _mostDiceUsed == 1;
            (_dice[0], _dice[1]) = (_dice[1], _dice[0]);
            Explore(0, Cells.Bar, 0UL, 0);
            _isSmallDieAloneBarred = false;
        }

        /// <summary>How many checker moves lead to a result.</summary>
        public int StepCount(int result)
        {
            int steps = _steps[result];
            int count = 0;
            while (steps != 0)
            {
                count++;
                steps = (int)((uint)steps >> 8);
            }
            return count;
        }

        /// <summary>One checker move of a result: the distance it starts from and the die it uses.</summary>
        public (int from, int die) StepAt(int result, int step)
        {
            int packed = (_steps[result] >> (8 * step)) & 0xFF;
            return (packed >> 3, packed & 7);
        }

        private void Clear()
        {
            Count = 0;
            _stamp++;
        }

        private void Explore(int depth, int highestStart, ulong key, int steps)
        {
            sbyte[] cells = _work[depth];
            if (depth == _diceCount || cells[Cells.Off] == 15)
            {
                // Bearing off the last checker wins at once, whatever dice are left.
                Add(cells, _diceCount, key, steps);
                return;
            }

            int die = _dice[depth];
            int furthest = Cells.Furthest(cells, 0);
            bool moved = false;

            // The order of equal dice makes no difference, so they are always played from the back.
            int from = furthest == Cells.Bar || _diceDiffer ? furthest : Math.Min(furthest, highestStart);
            int last = furthest == Cells.Bar ? Cells.Bar : 1;
            for (; from >= last; from--)
            {
                if (cells[from] == 0) continue;

                int to = from - die;
                if (to > 0)
                {
                    if (cells[Cells.Length - 1 - to] > 1) continue;
                }
                else
                {
                    if (furthest > 6 || (to < 0 && from != furthest)) continue;
                    to = Cells.Off;
                }

                moved = true;
                sbyte[] next = _work[depth + 1];
                Buffer.BlockCopy(cells, 0, next, 0, Cells.Length);
                ulong nextKey = key - CellKeys[from] + CellKeys[to];
                next[from]--;
                next[to]++;
                int theirs = Cells.Length - 1 - to;
                if (to > 0 && next[theirs] == 1)
                {
                    next[theirs] = 0;
                    next[Cells.Side + Cells.Bar]++;
                    nextKey += CellKeys[Cells.Side + Cells.Bar] - CellKeys[theirs];
                }
                Explore(depth + 1, from, nextKey, steps | (((from << 3) | die) << (8 * depth)));
            }

            if (!moved) Add(cells, depth, key, steps);
        }

        private void Add(sbyte[] cells, int diceUsed, ulong key, int steps)
        {
            // As many dice as possible must be played.
            if (diceUsed < _mostDiceUsed) return;
            if (diceUsed > _mostDiceUsed)
            {
                _mostDiceUsed = diceUsed;
                Clear();
            }
            else if (_isSmallDieAloneBarred && diceUsed == 1)
            {
                return;
            }

            if (WasSeen(key)) return;

            if (Count == _steps.Length)
            {
                Array.Resize(ref _steps, 2 * Count);
                Array.Resize(ref _results, 2 * Count * Cells.Length);
            }
            Buffer.BlockCopy(cells, 0, _results, Count * Cells.Length, Cells.Length);
            _steps[Count] = steps;
            Count++;
        }

        private bool WasSeen(ulong key)
        {
            int slot = (int)(key >> 52);
            while (_seenStamps[slot] == _stamp)
            {
                if (_seenKeys[slot] == key) return true;
                slot = (slot + 1) & 4095;
            }
            _seenStamps[slot] = _stamp;
            _seenKeys[slot] = key;
            return false;
        }

        private static ulong[] CreateCellKeys()
        {
            // Fixed, well-mixed numbers (splitmix64). Their sums identify positions.
            var keys = new ulong[Cells.Length];
            ulong seed = 0x9E3779B97F4A7C15UL;
            for (int i = 0; i < keys.Length; i++)
            {
                seed += 0x9E3779B97F4A7C15UL;
                ulong z = seed;
                z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
                z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
                keys[i] = z ^ (z >> 31);
            }
            return keys;
        }
    }
}
