using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>Writes down what the engine decides in many positions, so that the game's TypeScript engine can be held to it.</summary>
    public static class CaseWriter
    {
        /// <summary>No chance involved, so that the opponents' habits can be compared exactly.</summary>
        private sealed class Steady : Random
        {
            public override double NextDouble() => 0.5;
        }

        public static void Run(string file, Brain brain, int count)
        {
            var rng = new Random(2027);
            var analyst = new NeuralEngine(brain).CreateAnalyst();
            var opponents = Opponent.All.Select(o => new ComputerPlayer(new NeuralEngine(brain), o, new Steady())).ToArray();
            var lines = new List<string>();
            var board = new BoardState();
            board.ResetStandard();

            for (int n = 0; lines.Count < count; n++)
            {
                MatchState match = RandomScore(rng);
                BackgammonRules.SetDice(board, rng.Next(1, 7), rng.Next(1, 7));
                board.DoublingCube = 1 << rng.Next(0, 3);
                int owner = rng.Next(3);
                board.CubeOwner = owner == 0 ? (PlayerColor?)null : owner == 1 ? PlayerColor.White : PlayerColor.Black;

                // Every position in between is played on, but only some are written down.
                if (n % 3 == 0) lines.Add(JsonSerializer.Serialize(Describe(board, match, analyst, opponents)));

                analyst.StartPlays(board, match, Effort.Glance);
                analyst.Finish();
                // Mostly good plays, with odd ones in between for variety.
                RankedPlay play = analyst.Plays[rng.Next(Math.Min(analyst.Plays.Count, rng.Next(4) == 0 ? 20 : 2))];
                foreach (Move move in play.Moves) BackgammonRules.ApplyMove(board, move);
                PlayerColor next = board.CurrentTurn.Opponent();
                if (board.CheckWin().HasValue) board.ResetStandard();
                board.CurrentTurn = next;
            }
            File.WriteAllText(file, "[\n" + string.Join(",\n", lines) + "\n]\n");
            Console.WriteLine($"{lines.Count} positions written.");
        }

        private static MatchState RandomScore(Random rng)
        {
            int length = new[] { 1, 3, 5, 7 }[rng.Next(4)];
            int white = rng.Next(length), black = rng.Next(length);
            bool isClose = length > 1 && (white == length - 1 || black == length - 1);
            bool isCrawford = isClose && rng.Next(2) == 0;
            return MatchState.FromSnapshot(length, white, black, 1, isCrawford, isClose && !isCrawford);
        }

        private static object Describe(BoardState board, MatchState match, IAnalyst analyst, ComputerPlayer[] opponents)
        {
            var plays = new List<object>();
            var positions = new List<object>();
            foreach (Effort effort in new[] { Effort.Glance, Effort.Quick, Effort.Full })
            {
                analyst.StartPlays(board, match, effort);
                analyst.Finish();
                plays.Add(analyst.Plays.Take(3).Select(play => new { moves = Moves(play.Moves), chances = Numbers(play.Chances), score = Round(play.Score) }).ToArray());
                analyst.StartPosition(board, match, effort);
                analyst.Finish();
                CubeAdvice advice = analyst.Advice;
                positions.Add(new { chances = Numbers(analyst.Position), advice = new[] { Round(advice.NoDouble), Round(advice.DoubleTake), Round(advice.DoubleDrop) } });
            }

            return new
            {
                state = new
                {
                    points = board.Points.Select(p => (int)p).ToArray(),
                    whiteBar = board.GetBarCount(PlayerColor.White), blackBar = board.GetBarCount(PlayerColor.Black),
                    whiteOff = board.GetOffCount(PlayerColor.White), blackOff = board.GetOffCount(PlayerColor.Black),
                    turn = Name(board.CurrentTurn), remainingDice = board.RemainingDice.ToArray(),
                    doublingCube = board.DoublingCube, cubeOwner = board.CubeOwner.HasValue ? Name(board.CubeOwner.Value) : "none"
                },
                match = new
                {
                    length = match.Length, whiteScore = match.WhiteScore, blackScore = match.BlackScore, gameNumber = 1,
                    isCrawfordGame = match.IsCrawfordGame, crawfordPlayed = match.CrawfordPlayed
                },
                plays,
                positions,
                levels = opponents.Select(opponent => Decide(opponent, board, match)).ToArray()
            };
        }

        private static object Decide(ComputerPlayer player, BoardState board, MatchState match)
        {
            void Finish() { while (player.Step()) { } }
            player.StartMoves(board, match);
            Finish();
            int[][] moves = Moves(player.Moves);
            player.StartCube(board, match);
            Finish();
            bool offers = player.OffersDouble, takes = player.TakesDouble;
            bool[] accepts = new[] { WinType.Normal, WinType.Gammon, WinType.Backgammon }.Select(type =>
            {
                player.StartResign(board, match, type, PlayerColor.Black);
                Finish();
                return player.AcceptsResign;
            }).ToArray();
            return new { moves, offers, takes, accepts };
        }

        private static string Name(PlayerColor color) => color == PlayerColor.White ? "white" : "black";

        private static int[][] Moves(IEnumerable<Move> moves) => moves.Select(move => new[] { move.From, move.To }).ToArray();

        private static double[] Numbers(Chances c) => new[] { Round(c.Win), Round(c.WinGammon), Round(c.WinBackgammon), Round(c.LoseGammon), Round(c.LoseBackgammon) };

        private static double Round(float value) => Math.Round(value, 5);
    }
}
