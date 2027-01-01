using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>
    /// Finds positions for the daily puzzle: ones from the engine's own games where one play is clearly best, yet casual
    /// players often miss it. The engine judges every play in full, as it will in the game, and then plays each
    /// promising one out many times to check that judgement.
    /// </summary>
    public sealed class PuzzleFinder
    {
        // Above the line between a fine play and a mistake, so that only one answer is right. Much more would be obvious.
        private const float SmallestLead = 0.055f;
        private const float LargestLead = 0.3f;
        private const int FewestPlays = 10;

        // How often the two casual opponents may find the best play, out of this many tries
        private const int CasualTries = 24;
        private const int MostCasualHits = 13;

        // Playing out: how many games, how many turns before judging, and by how much the best play has to win
        private const int Games = 2592;
        private const int Turns = 12;
        private const double ProvenLead = 0.04;
        private const double Certainty = 2.5; // standard errors above zero

        private readonly Brain _brain;
        private int _nextGame;
        private int _tried;

        public PuzzleFinder(Brain brain)
        {
            _brain = brain;
        }

        public void Run(string path, int count, int threads)
        {
            List<string> lines = File.Exists(path) ? File.ReadAllLines(path).ToList() : new List<string>();
            var known = new HashSet<string>(lines);
            // Games are numbered, so the same number always gives the same game. Go on with new ones when adding.
            int firstGame = _nextGame = lines.Count * 1000;
            var found = new SortedDictionary<int, string>();

            var workers = new Task[threads];
            for (int t = 0; t < threads; t++)
            {
                workers[t] = Task.Factory.StartNew(() =>
                {
                    var worker = new Worker(_brain);
                    while (true)
                    {
                        lock (found)
                        {
                            if (found.Count >= count) return;
                        }
                        int game = Interlocked.Increment(ref _nextGame);
                        string puzzle = worker.Search(game, ref _tried);
                        if (puzzle == null) continue;
                        lock (found)
                        {
                            if (!known.Add(puzzle)) continue;
                            found[game] = puzzle;
                            if (found.Count % 20 == 0) Console.WriteLine($"{found.Count} found, {_tried} played out, {_nextGame - firstGame} games");
                        }
                    }
                }, TaskCreationOptions.LongRunning);
            }
            Task.WaitAll(workers);

            if (lines.Count == 0)
            {
                lines.Add("# The daily puzzles, one a day from DailyPuzzles.FirstDate on. Found by engine-trainer with our own engine.");
                lines.Add("# Only ever add to the end: changing the order would give people different puzzles on the same day.");
            }
            lines.AddRange(found.Values.Take(count));
            File.WriteAllText(path, string.Join("\n", lines) + "\n");
            Console.WriteLine($"{lines.Count(l => !l.StartsWith("#"))} puzzles in {path}");
        }

        /// <summary>Judges every puzzle as the game does, and lists those where the best play isn't the only good one.</summary>
        public static int Check(string path, Brain brain, int threads)
        {
            var puzzles = new DailyPuzzles(File.ReadAllText(path));
            int unclear = 0;
            Parallel.For(1, puzzles.Count + 1, new ParallelOptions { MaxDegreeOfParallelism = threads }, () => new TurnAnalyzer(brain), (number, _, analyst) =>
            {
                analyst.StartPlays(puzzles.Get(number).CreateBoard(), null, Effort.Full);
                analyst.Finish();
                float lead = analyst.Plays.Count > 1 ? analyst.Plays[0].Score - analyst.Plays[1].Score : 1f;
                if (lead < 0.04f)
                {
                    Interlocked.Increment(ref unclear);
                    Console.WriteLine($"Puzzle {number} is no longer clear: {puzzles.Get(number)} leads by {lead:F3}");
                }
                return analyst;
            }, _ => { });
            Console.WriteLine($"{puzzles.Count - unclear} of {puzzles.Count} puzzles have one clear answer.");
            return unclear == 0 ? 0 : 1;
        }

        private sealed class Worker
        {
            private readonly Evaluator _evaluator;
            private readonly TurnAnalyzer _analyst;
            private readonly TurnAnalyzer _glance;
            private readonly PlayGenerator _plays = new PlayGenerator();
            private readonly sbyte[] _after = new sbyte[Cells.Length];

            public Worker(Brain brain)
            {
                _evaluator = new Evaluator(brain);
                _analyst = new TurnAnalyzer(brain);
                _glance = new TurnAnalyzer(brain);
            }

            /// <summary>Plays one slightly careless game, and returns the first good puzzle in it, or null.</summary>
            public string Search(int game, ref int tried)
            {
                var rng = new Random(game);
                sbyte[] cells = Match.StartingCells();
                var (die1, die2) = Match.OpeningRoll(rng);
                // Looking from a random turn on gives positions from every part of a game.
                int from = rng.Next(4, 40);
                for (int turn = 0; ; turn++)
                {
                    if (turn >= from && Cells.HasContact(cells, 0))
                    {
                        BoardState board = Match.ToBoard(cells);
                        board.CubeEnabled = false;
                        BackgammonRules.SetDice(board, Math.Max(die1, die2), Math.Min(die1, die2));
                        if (IsGood(board, rng, ref tried)) return Puzzle.FromBoard(board).ToString();
                    }

                    _plays.Generate(cells, 0, die1, die2);
                    int best = 0;
                    float highest = float.NegativeInfinity;
                    for (int i = 0; i < _plays.Count; i++)
                    {
                        float score = -_evaluator.Judge(_plays.Results, i * Cells.Length, true).Equity + 0.12f * (float)rng.NextDouble();
                        if (score <= highest) continue;
                        highest = score;
                        best = i;
                    }
                    int start = best * Cells.Length;
                    if (_plays.Results[start + Cells.Off] == 15) return null;
                    cells = Turned(_plays.Results, start);
                    die1 = rng.Next(1, 7);
                    die2 = rng.Next(1, 7);
                }
            }

            private bool IsGood(BoardState board, Random rng, ref int tried)
            {
                _glance.StartPlays(board, null, Effort.Glance);
                _glance.Finish();
                IReadOnlyList<RankedPlay> glance = _glance.Plays;
                if (glance.Count < FewestPlays || glance[0].Score - glance[1].Score > LargestLead) return false;

                _analyst.StartPlays(board, null, Effort.Full);
                _analyst.Finish();
                List<RankedPlay> plays = _analyst.Plays.ToList();
                RankedPlay best = plays[0];
                if (best.Chances.Win < 0.15f || best.Chances.Win > 0.85f) return false;
                if (best.Moves.Count < board.RemainingDice.Count) return false;
                if (plays.Count > 1 && plays[0].Score - plays[1].Score < SmallestLead) return false;

                string answer = PositionAfter(board, best.Moves);
                string temptation = Temptation(board, answer, rng);
                if (temptation == null) return false;

                // Its rivals: what the engine likes next, and what casual players like
                var rivals = new List<RankedPlay>();
                foreach (RankedPlay play in plays.Skip(1).Take(3).Concat(glance.Take(4)).Concat(glance.Where(p => PositionAfter(board, p.Moves) == temptation)))
                {
                    string position = PositionAfter(board, play.Moves);
                    if (position != answer && rivals.All(r => PositionAfter(board, r.Moves) != position)) rivals.Add(play);
                }
                Interlocked.Increment(ref tried);
                int seed = rng.Next();
                float[] points = PlayOut(board, best.Moves, seed);
                return rivals.All(rival => IsProven(points, PlayOut(board, rival.Moves, seed)));
            }

            /// <summary>The wrong play that casual players pick most, or null when too many of them get it right.</summary>
            private string Temptation(BoardState board, string answer, Random rng)
            {
                var picks = new List<string>();
                foreach (Opponent casual in new[] { Opponent.All[1], Opponent.All[2] })
                {
                    for (int i = 0; i < CasualTries / 2; i++)
                    {
                        float highest = float.NegativeInfinity;
                        RankedPlay pick = null;
                        foreach (RankedPlay play in _glance.Plays)
                        {
                            CellsAfter(board, play.Moves);
                            float score = play.Score + casual.Misjudge(_after, 0, rng);
                            if (score <= highest) continue;
                            highest = score;
                            pick = play;
                        }
                        picks.Add(PositionAfter(board, pick.Moves));
                    }
                }
                if (picks.Count(p => p == answer) > MostCasualHits) return null;
                return picks.Where(p => p != answer).GroupBy(p => p).OrderByDescending(g => g.Count()).First().Key;
            }

            /// <summary>The points each game is worth after a play. Every play gets the same dice, so that luck mostly cancels out.</summary>
            private float[] PlayOut(BoardState board, List<Move> moves, int seed)
            {
                CellsAfter(board, moves);
                sbyte[] start = Turned(_after, 0);
                var points = new float[Games];
                for (int game = 0; game < Games; game++)
                {
                    var rng = new Random(seed + game);
                    sbyte[] cells = start;
                    float sign = -1f;
                    for (int turn = 0; ; turn++)
                    {
                        // The first two rolls take turns through all possible ones.
                        int die1 = turn == 0 ? game % 6 + 1 : turn == 1 ? game / 36 % 6 + 1 : rng.Next(1, 7);
                        int die2 = turn == 0 ? game / 6 % 6 + 1 : turn == 1 ? game / 216 % 6 + 1 : rng.Next(1, 7);
                        _plays.Generate(cells, 0, die1, die2);
                        Chances after = _evaluator.FindBest(_plays, ResultValues.Even, out int best);
                        int at = best * Cells.Length;
                        if (turn == Turns - 1 || _plays.Results[at + Cells.Off] == 15)
                        {
                            points[game] = sign * after.Equity;
                            break;
                        }
                        cells = Turned(_plays.Results, at);
                        sign = -sign;
                    }
                }
                return points;
            }

            private static bool IsProven(float[] best, float[] rival)
            {
                double mean = 0, squares = 0;
                for (int i = 0; i < Games; i++) mean += (best[i] - rival[i]) / Games;
                for (int i = 0; i < Games; i++) squares += Math.Pow(best[i] - rival[i] - mean, 2);
                double error = Math.Sqrt(squares / (Games - 1.0) / Games);
                return mean >= ProvenLead && mean >= Certainty * error;
            }

            private void CellsAfter(BoardState board, List<Move> moves)
            {
                BoardState after = board.Clone();
                foreach (Move move in moves) BackgammonRules.ApplyMove(after, move);
                Cells.Write(after, PlayerColor.White, _after);
            }

            private string PositionAfter(BoardState board, List<Move> moves)
            {
                CellsAfter(board, moves);
                return string.Join(",", _after);
            }

            /// <summary>The same position with the other player's half first.</summary>
            private static sbyte[] Turned(sbyte[] cells, int start)
            {
                var turned = new sbyte[Cells.Length];
                Buffer.BlockCopy(cells, start + Cells.Side, turned, 0, Cells.Side);
                Buffer.BlockCopy(cells, start, turned, Cells.Side, Cells.Side);
                return turned;
            }
        }
    }
}
