using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>Picks a play. Positions have the player's own half first.</summary>
    public interface IPlayer
    {
        int Choose(sbyte[] cells, int die1, int die2, PlayGenerator plays);
    }

    /// <summary>The engine, optionally looking one roll further ahead for its best few candidates.</summary>
    public sealed class EnginePlayer : IPlayer
    {
        private const int Candidates = 8;
        private readonly Evaluator _evaluator;
        private readonly bool _looksAhead;

        public EnginePlayer(Brain brain, bool looksAhead)
        {
            _evaluator = new Evaluator(brain);
            _looksAhead = looksAhead;
        }

        public int Choose(sbyte[] cells, int die1, int die2, PlayGenerator plays)
        {
            var equities = new float[plays.Count];
            var order = new int[plays.Count];
            for (int i = 0; i < plays.Count; i++)
            {
                order[i] = i;
                equities[i] = _evaluator.Judge(plays.Results, i * Cells.Length, true).Equity;
            }
            Array.Sort(equities, order);
            if (!_looksAhead || plays.Count == 1) return order[0];

            int best = order[0];
            float lowest = float.PositiveInfinity;
            for (int c = 0; c < Math.Min(Candidates, plays.Count) && equities[c] < equities[0] + 0.16f; c++)
            {
                float equity = _evaluator.LookAhead(plays.Results, order[c] * Cells.Length, true, ResultValues.Even).Equity;
                if (equity >= lowest) continue;
                lowest = equity;
                best = order[c];
            }
            return best;
        }
    }

    /// <summary>The hand-written AI the engine has to beat.</summary>
    public sealed class ClassicPlayer : IPlayer
    {
        private readonly AIDifficulty _difficulty;
        private readonly Random _rng;
        private readonly sbyte[] _after = new sbyte[Cells.Length];

        public ClassicPlayer(AIDifficulty difficulty, int seed)
        {
            _difficulty = difficulty;
            _rng = new Random(seed);
        }

        public int Choose(sbyte[] cells, int die1, int die2, PlayGenerator plays)
        {
            BoardState board = Match.ToBoard(cells);
            BackgammonRules.SetDice(board, die1, die2);
            foreach (Move move in BackgammonAI.ChooseTurnMoves(board, _difficulty, _rng)) BackgammonRules.ApplyMove(board, move);

            Cells.Write(board, PlayerColor.White, _after);
            for (int i = 0; i < plays.Count; i++)
            {
                if (_after.AsSpan().SequenceEqual(plays.Results.AsSpan(i * Cells.Length, Cells.Length))) return i;
            }
            throw new InvalidOperationException("The rules and the engine disagree about this roll.");
        }
    }

    public static class Match
    {
        public static sbyte[] StartingCells()
        {
            var board = new BoardState();
            board.ResetStandard();
            var cells = new sbyte[Cells.Length];
            Cells.Write(board, PlayerColor.White, cells);
            return cells;
        }

        public static (int, int) OpeningRoll(Random rng)
        {
            int die1 = rng.Next(1, 7), die2;
            do die2 = rng.Next(1, 7); while (die1 == die2);
            return (die1, die2);
        }

        /// <summary>A board with White to play and White's checkers from the first half.</summary>
        public static BoardState ToBoard(sbyte[] cells)
        {
            var board = new BoardState();
            Array.Clear(board.Points, 0, 24);
            for (int distance = 1; distance <= 24; distance++)
            {
                if (cells[distance] > 0) board.Points[Cells.ToPoint(distance, PlayerColor.White)] = cells[distance];
                if (cells[Cells.Side + distance] > 0) board.Points[Cells.ToPoint(distance, PlayerColor.Black)] = -cells[Cells.Side + distance];
            }
            board.WhiteOff = cells[Cells.Off];
            board.WhiteBar = cells[Cells.Bar];
            board.BlackOff = cells[Cells.Side + Cells.Off];
            board.BlackBar = cells[Cells.Side + Cells.Bar];
            board.CurrentTurn = PlayerColor.White;
            return board;
        }

        /// <summary>Plays pairs of games with the same dice, swapping seats, so luck mostly cancels out.</summary>
        public static void Run(string nameA, string nameB, int pairs, int threads)
        {
            var differences = new List<double>();
            long wins = 0, gammonsWon = 0, gammonsLost = 0;
            int next = 0;
            var tasks = new Task[threads];
            for (int t = 0; t < threads; t++)
            {
                int thread = t;
                tasks[t] = Task.Factory.StartNew(() =>
                {
                    IPlayer a = CreatePlayer(nameA, 100 + thread), b = CreatePlayer(nameB, 200 + thread);
                    var plays = new PlayGenerator();
                    int seed;
                    while ((seed = Interlocked.Increment(ref next)) <= pairs)
                    {
                        int first = PlayGame(a, b, new Random(seed), plays);
                        int second = -PlayGame(b, a, new Random(seed), plays);
                        lock (differences)
                        {
                            differences.Add((first + second) / 2.0);
                            foreach (int points in new[] { first, second })
                            {
                                if (points > 0) wins++;
                                if (points > 1) gammonsWon++;
                                if (points < -1) gammonsLost++;
                            }
                        }
                    }
                }, TaskCreationOptions.LongRunning);
            }
            Task.WaitAll(tasks);

            double mean = 0, squares = 0;
            foreach (double d in differences) mean += d / pairs;
            foreach (double d in differences) squares += (d - mean) * (d - mean);
            double error = Math.Sqrt(squares / (pairs - 1.0) / pairs);
            double games = 2.0 * pairs;
            Console.WriteLine($"{nameA} vs {nameB}: {mean:+0.000;-0.000} points per game (±{1.96 * error:F3}), wins {wins / games:P1}, gammons {gammonsWon / games:P1} won {gammonsLost / games:P1} lost, {games:N0} games");
        }

        /// <returns>Points won by the first player, negative when lost.</returns>
        private static int PlayGame(IPlayer first, IPlayer second, Random rng, PlayGenerator plays)
        {
            sbyte[] cells = StartingCells();
            // Which seat starts is part of the shared luck.
            bool firstToPlay = rng.Next(2) == 0;
            var (die1, die2) = OpeningRoll(rng);
            var swapped = new sbyte[Cells.Length];
            while (true)
            {
                plays.Generate(cells, 0, die1, die2);
                int choice = plays.Count == 1 ? 0 : (firstToPlay ? first : second).Choose(cells, die1, die2, plays);
                int start = choice * Cells.Length;
                if (plays.Results[start + Cells.Off] == 15)
                {
                    int points = Cells.WinSize(plays.Results, start + Cells.Side);
                    return firstToPlay ? points : -points;
                }
                Buffer.BlockCopy(plays.Results, start + Cells.Side, swapped, 0, Cells.Side);
                Buffer.BlockCopy(plays.Results, start, swapped, Cells.Side, Cells.Side);
                (cells, swapped) = (swapped, cells);
                firstToPlay = !firstToPlay;
                die1 = rng.Next(1, 7);
                die2 = rng.Next(1, 7);
            }
        }

        private static IPlayer CreatePlayer(string name, int seed)
        {
            if (Enum.TryParse(name, ignoreCase: true, out AIDifficulty difficulty)) return new ClassicPlayer(difficulty, seed);
            bool looksAhead = name.EndsWith("+");
            return new EnginePlayer(Program.LoadBrain(name.TrimEnd('+')), looksAhead);
        }
    }
}
