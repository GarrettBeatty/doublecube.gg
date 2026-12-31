using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>Teaches a brain by having it play itself.</summary>
    public sealed class SelfPlay
    {
        public Brain Brain;
        public int Threads;
        public double Minutes;
        public float StartRate;
        public float EndRate;

        /// <summary>How much a position learns from the end of the game, rather than from the very next position.</summary>
        public float Lambda;

        /// <summary>Learn from the average over all 21 rolls instead of from the one that happened. Slower but far more exact.</summary>
        public bool LooksAhead;

        /// <summary>How often a play is picked at random, to also learn about unusual positions.</summary>
        public double Wander;

        public string SavePath;

        private long _games;
        private long _positions;
        private double _loss;
        private long _lossCount;

        public void Run()
        {
            var clock = Stopwatch.StartNew();
            double Progress() => Math.Min(1.0, clock.Elapsed.TotalMinutes / Minutes);

            var workers = new Task[Threads];
            for (int t = 0; t < Threads; t++)
            {
                int seed = Environment.TickCount * 31 + t * 7919;
                workers[t] = Task.Factory.StartNew(() => Work(new Random(seed), Progress), TaskCreationOptions.LongRunning);
            }

            var reportEvery = TimeSpan.FromMinutes(Math.Max(0.25, Minutes / 20));
            while (!Task.WaitAll(workers, reportEvery))
            {
                Report(clock, Progress());
                Save();
            }
            foreach (Task worker in workers) worker.GetAwaiter().GetResult();
            Report(clock, 1.0);
            Save();
        }

        private void Report(Stopwatch clock, double progress)
        {
            double loss = Interlocked.Exchange(ref _loss, 0.0);
            long count = Math.Max(1, Interlocked.Exchange(ref _lossCount, 0));
            Console.WriteLine($"{clock.Elapsed.TotalMinutes,6:F1} min  {progress,4:P0}  games {_games:N0}  positions {_positions:N0}  error {Math.Sqrt(loss / count):F4}");
        }

        private void Save()
        {
            byte[] bytes = Brain.ToBytes();
            System.IO.File.WriteAllBytes(SavePath + ".tmp", bytes);
            System.IO.File.Move(SavePath + ".tmp", SavePath, overwrite: true);
        }

        private void Work(Random rng, Func<double> progress)
        {
            var evaluator = new Evaluator(Brain);
            var learner = new Learner(Brain);
            var plays = new PlayGenerator();
            var positions = new List<sbyte[]>();
            var judged = new List<Chances>();

            while (true)
            {
                double done = progress();
                if (done >= 1.0) return;
                float rate = (float)(StartRate * Math.Pow(EndRate / StartRate, done));

                Chances result = PlayGame(rng, evaluator, plays, positions, judged);
                double loss = 0;
                Chances target = result;
                for (int i = positions.Count - 1; i >= 0; i--)
                {
                    if (LooksAhead)
                    {
                        target = evaluator.LookAhead(positions[i], 0, false, ResultValues.Even);
                    }
                    loss += learner.Learn(Brain, positions[i], target, rate);

                    // What the player before this one should have expected
                    var blend = new Chances();
                    blend.Add(target, Lambda);
                    blend.Add(judged[i], 1f - Lambda);
                    target = blend.ForOpponent();
                }

                Interlocked.Increment(ref _games);
                Interlocked.Add(ref _positions, positions.Count);
                Interlocked.Add(ref _lossCount, positions.Count);
                double seen;
                do seen = _loss; while (Interlocked.CompareExchange(ref _loss, seen + loss, seen) != seen);
            }
        }

        /// <summary>Plays one game, listing each position before its roll, with the roller's half first.</summary>
        /// <returns>The result for the player who rolled last, who is the winner.</returns>
        private Chances PlayGame(Random rng, Evaluator evaluator, PlayGenerator plays, List<sbyte[]> positions, List<Chances> judged)
        {
            positions.Clear();
            judged.Clear();
            sbyte[] cells = Match.StartingCells();
            var (die1, die2) = Match.OpeningRoll(rng);
            Chances expected = evaluator.Judge(cells, 0, false);

            while (true)
            {
                positions.Add(cells);
                judged.Add(expected);

                plays.Generate(cells, 0, die1, die2);
                int best = 0;
                if (Wander > 0 && rng.NextDouble() < Wander)
                {
                    best = rng.Next(plays.Count);
                    expected = evaluator.Judge(plays.Results, best * Cells.Length, true);
                }
                else
                {
                    float lowest = float.PositiveInfinity;
                    for (int i = 0; i < plays.Count; i++)
                    {
                        Chances theirs = evaluator.Judge(plays.Results, i * Cells.Length, true);
                        if (theirs.Equity >= lowest) continue;
                        lowest = theirs.Equity;
                        expected = theirs;
                        best = i;
                    }
                }

                int start = best * Cells.Length;
                if (plays.Results[start + Cells.Off] == 15) return expected.ForOpponent();

                cells = new sbyte[Cells.Length];
                Buffer.BlockCopy(plays.Results, start + Cells.Side, cells, 0, Cells.Side);
                Buffer.BlockCopy(plays.Results, start, cells, Cells.Side, Cells.Side);
                die1 = rng.Next(1, 7);
                die2 = rng.Next(1, 7);
            }
        }
    }
}
