using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    public static class Program
    {
        /// <summary>The brain inside the game, relative to this folder.</summary>
        public const string ShippedBrain = "../unity-client/Assets/Resources/Engine/brain.bytes";

        /// <summary>For matches. Set DOUBLECUBE_THREADS to leave more of the computer free.</summary>
        private static readonly int Threads = int.TryParse(Environment.GetEnvironmentVariable("DOUBLECUBE_THREADS"), out int threads) ? threads : 12;

        private const string Usage = @"
  verify [positions]                 check the engine's plays against the game's rules
  learn  <file> [options]            train a new brain, or go on with an existing file
         --minutes 5  --threads 12  --hidden 128  --race-hidden 48
         --rate 0.02  --end-rate 0.002  --lambda 0.5  --wander 0  --look-ahead
  match  <player> <player> [pairs]   play two players against each other
         a player is a file, a file followed by + to look ahead, or easy, medium, hard
  tournament <player> <player> [matches] [length]
                                     whole matches with the doubling cube, played as in the game
         a player is easy, medium, hard, or an opponent's name, optionally followed by @file
  puzzles <file> [count]             find positions for the daily puzzle, and add them to the file
  check-puzzles <file>               make sure a changed engine still finds one clear answer to each
  cases  <file> [count]              write down what the engine decides, for the tests of the one in TypeScript
  reviews <file>                     write down a few reviewed games, for the same tests
  scores                             print the chance of winning from each match score
  speed  <file>                      measure how fast positions are judged";

        public static int Main(string[] args)
        {
            CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
            try
            {
                // Long runs shouldn't make the computer sluggish.
                Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal;
            }
            catch (Exception)
            {
                // Not allowed everywhere, and not essential.
            }

            string command = args.Length > 0 ? args[0] : "";
            switch (command)
            {
                case "verify":
                    return Verify(args.Length > 1 ? int.Parse(args[1]) : 20000);
                case "learn" when args.Length > 1:
                    Learn(args);
                    return 0;
                case "match" when args.Length > 2:
                    Match.Run(args[1], args[2], args.Length > 3 ? int.Parse(args[3]) : 2000, Threads);
                    return 0;
                case "tournament" when args.Length > 2:
                    Tournament.Run(args[1], args[2], args.Length > 3 ? int.Parse(args[3]) : 1000, args.Length > 4 ? int.Parse(args[4]) : 5, Threads);
                    return 0;
                case "puzzles" when args.Length > 1:
                    new PuzzleFinder(LoadBrain(ShippedBrain)).Run(args[1], args.Length > 2 ? int.Parse(args[2]) : 365, Threads);
                    return 0;
                case "check-puzzles" when args.Length > 1:
                    return PuzzleFinder.Check(args[1], LoadBrain(ShippedBrain), Threads);
                case "cases" when args.Length > 1:
                    CaseWriter.Run(args[1], LoadBrain(ShippedBrain), args.Length > 2 ? int.Parse(args[2]) : 150);
                    return 0;
                case "reviews" when args.Length > 1:
                    ReviewWriter.Run(args[1], LoadBrain(ShippedBrain));
                    return 0;
                case "scores":
                    PrintScores();
                    return 0;
                case "speed" when args.Length > 1:
                    Speed(args[1]);
                    return 0;
                default:
                    Console.WriteLine(Usage);
                    return 1;
            }
        }

        public static Brain LoadBrain(string path)
        {
            return Brain.FromBytes(File.ReadAllBytes(path));
        }

        private static void Learn(string[] args)
        {
            string path = args[1];
            string Option(string name, string fallback)
            {
                int i = Array.IndexOf(args, "--" + name);
                return i > 0 && i + 1 < args.Length ? args[i + 1] : fallback;
            }

            var rng = new Random(1);
            Brain brain = File.Exists(path)
                ? LoadBrain(path)
                : new Brain(Learner.CreateNetwork(int.Parse(Option("hidden", "128")), rng), Learner.CreateNetwork(int.Parse(Option("race-hidden", "48")), rng));

            new SelfPlay
            {
                Brain = brain,
                SavePath = path,
                Threads = int.Parse(Option("threads", "12")),
                Minutes = double.Parse(Option("minutes", "5")),
                StartRate = float.Parse(Option("rate", "0.02")),
                EndRate = float.Parse(Option("end-rate", "0.002")),
                Lambda = float.Parse(Option("lambda", "0.5")),
                Wander = double.Parse(Option("wander", "0")),
                LooksAhead = args.Contains("--look-ahead")
            }.Run();
        }

        /// <summary>Plays random games and compares every roll's possible results with the game's own rules.</summary>
        private static int Verify(int positions)
        {
            var rng = new Random(5);
            var plays = new PlayGenerator();
            sbyte[] cells = Match.StartingCells();
            var after = new sbyte[Cells.Length];
            int most = 0;
            for (int n = 0; n < positions; n++)
            {
                int die1 = rng.Next(1, 7), die2 = rng.Next(1, 7);
                plays.Generate(cells, 0, die1, die2);
                most = Math.Max(most, plays.Count);
                var mine = new HashSet<string>();
                for (int i = 0; i < plays.Count; i++) mine.Add(string.Join(",", plays.Results.Skip(i * Cells.Length).Take(Cells.Length)));

                BoardState board = Match.ToBoard(cells);
                BackgammonRules.SetDice(board, die1, die2);
                var theirs = new HashSet<string>();
                foreach (List<Move> sequence in BackgammonRules.GetAllLegalTurnSequences(board))
                {
                    BoardState end = board.Clone();
                    foreach (Move move in sequence) BackgammonRules.ApplyMove(end, move);
                    Cells.Write(end, PlayerColor.White, after);
                    theirs.Add(string.Join(",", after));
                }
                if (theirs.Count == 0) theirs.Add(string.Join(",", cells));

                if (mine.Count != plays.Count || !mine.SetEquals(theirs))
                {
                    Console.WriteLine($"Different after {n} positions: roll {die1}-{die2}, engine {plays.Count}, rules {theirs.Count}\n{string.Join(",", cells)}");
                    return 1;
                }

                int start = rng.Next(plays.Count) * Cells.Length;
                if (plays.Results[start + Cells.Off] == 15)
                {
                    cells = Match.StartingCells();
                    continue;
                }
                var next = new sbyte[Cells.Length];
                Buffer.BlockCopy(plays.Results, start + Cells.Side, next, 0, Cells.Side);
                Buffer.BlockCopy(plays.Results, start, next, Cells.Side, Cells.Side);
                cells = next;
            }
            Console.WriteLine($"The engine and the rules agree on {positions:N0} rolls. Most plays for one roll: {most}.");
            return 0;
        }

        private static void PrintScores()
        {
            Console.WriteLine("Chance of winning (%) with this many points to go, down for me and across for them.");
            for (int mine = 1; mine <= 7; mine++)
            {
                Console.WriteLine(mine + ": " + string.Join(" ", Enumerable.Range(1, 7).Select(theirs => $"{100 * MatchTable.ChanceToWin(mine, theirs, false),5:F1}")));
            }
        }

        private static void Speed(string path)
        {
            var evaluator = new Evaluator(LoadBrain(path));
            sbyte[] cells = Match.StartingCells();
            for (int i = 0; i < 300; i++) evaluator.LookAhead(cells, 0, false, ResultValues.Even);

            var clock = Stopwatch.StartNew();
            for (int i = 0; i < 1000000; i++) evaluator.Judge(cells, 0, false);
            Console.WriteLine($"Judge: {clock.Elapsed.TotalMilliseconds / 1000:F2} microseconds");
            clock.Restart();
            for (int i = 0; i < 2000; i++) evaluator.LookAhead(cells, 0, false, ResultValues.Even);
            Console.WriteLine($"Look ahead: {clock.Elapsed.TotalMilliseconds * 1000 / 2000:F0} microseconds");
        }
    }
}
