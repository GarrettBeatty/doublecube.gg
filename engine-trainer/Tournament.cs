using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>Everything a computer player decides in a match.</summary>
    public interface IMatchPlayer
    {
        List<Move> ChooseMoves(BoardState board, MatchState match);
        bool OffersDouble(BoardState board, MatchState match);
        bool TakesDouble(BoardState board, MatchState match);
    }

    public sealed class ClassicMatchPlayer : IMatchPlayer
    {
        private readonly AIDifficulty _difficulty;
        private readonly Random _rng;

        public ClassicMatchPlayer(AIDifficulty difficulty, Random rng)
        {
            _difficulty = difficulty;
            _rng = rng;
        }

        public List<Move> ChooseMoves(BoardState board, MatchState match) => BackgammonAI.ChooseTurnMoves(board, _difficulty, _rng);
        public bool OffersDouble(BoardState board, MatchState match) => BackgammonAI.ShouldOfferDouble(board, board.CurrentTurn, _difficulty, match);
        public bool TakesDouble(BoardState board, MatchState match) => BackgammonAI.ShouldAcceptDouble(board, board.CurrentTurn.Opponent(), _difficulty, match);
    }

    /// <summary>One of the game's opponents.</summary>
    public sealed class OpponentPlayer : IMatchPlayer
    {
        private readonly ComputerPlayer _player;

        public OpponentPlayer(Brain brain, Opponent opponent, Random rng)
        {
            _player = new ComputerPlayer(new NeuralEngine(brain), opponent, rng);
        }

        public List<Move> ChooseMoves(BoardState board, MatchState match)
        {
            _player.StartMoves(board, match);
            while (_player.Step()) { }
            return _player.Moves;
        }

        public bool OffersDouble(BoardState board, MatchState match)
        {
            _player.StartCube(board, match);
            while (_player.Step()) { }
            return _player.OffersDouble;
        }

        public bool TakesDouble(BoardState board, MatchState match)
        {
            _player.StartCube(board, match);
            while (_player.Step()) { }
            return _player.TakesDouble;
        }
    }

    public static class Tournament
    {
        public static void Run(string nameA, string nameB, int matches, int length, int threads)
        {
            int next = 0, wins = 0, games = 0, doubles = 0, drops = 0;
            var tasks = new Task[threads];
            for (int t = 0; t < threads; t++)
            {
                tasks[t] = Task.Factory.StartNew(() =>
                {
                    int number;
                    while ((number = Interlocked.Increment(ref next)) <= matches)
                    {
                        // Each pair of matches shares its dice, with the seats swapped.
                        var dice = new Random(number / 2);
                        IMatchPlayer a = Create(nameA, new Random(number)), b = Create(nameB, new Random(-number));
                        bool isAWhite = number % 2 == 0;
                        PlayerColor winner = PlayMatch(isAWhite ? a : b, isAWhite ? b : a, length, dice, ref games, ref doubles, ref drops);
                        if (winner == PlayerColor.White == isAWhite) Interlocked.Increment(ref wins);
                    }
                }, TaskCreationOptions.LongRunning);
            }
            Task.WaitAll(tasks);

            double share = wins / (double)matches;
            double error = 1.96 * Math.Sqrt(share * (1 - share) / matches);
            Console.WriteLine($"{nameA} vs {nameB}, first to {length}: wins {share:P1} (±{error:P1}) of {matches:N0} matches, {games:N0} games, {doubles / (double)games:P0} doubled, {drops / (double)games:P0} dropped");
        }

        private static PlayerColor PlayMatch(IMatchPlayer white, IMatchPlayer black, int length, Random dice, ref int games, ref int doubles, ref int drops)
        {
            var match = new MatchState(length);
            while (true)
            {
                Interlocked.Increment(ref games);
                var game = new LocalGame(match.IsCubeInPlay);
                game.RollOpening(dice);
                while (!game.State.Winner.HasValue)
                {
                    bool isWhite = game.State.CurrentTurn == PlayerColor.White;
                    IMatchPlayer mover = isWhite ? white : black;
                    if (game.State.Phase == TurnPhase.WaitingForRoll)
                    {
                        if (BackgammonRules.CanOfferDouble(game.State, game.State.CurrentTurn) && mover.OffersDouble(game.State, match))
                        {
                            Interlocked.Increment(ref doubles);
                            game.OfferDouble();
                            bool takes = (isWhite ? black : white).TakesDouble(game.State, match);
                            game.RespondDouble(takes);
                            if (!takes)
                            {
                                Interlocked.Increment(ref drops);
                                break;
                            }
                        }
                        game.Roll(dice);
                    }
                    foreach (Move move in mover.ChooseMoves(game.State, match)) game.Play(move);
                    if (!game.State.Winner.HasValue) game.EndTurn();
                }

                match.RecordResult(game.State.Winner.Value);
                if (match.IsOver) return game.State.Winner.Value.Winner;
                match.StartNextGame();
            }
        }

        private static IMatchPlayer Create(string name, Random rng)
        {
            string[] parts = name.Split('@');
            // Numbers first, because the old AI's difficulties can be parsed from them too.
            if (!int.TryParse(parts[0], out int level)) return new ClassicMatchPlayer(Enum.Parse<AIDifficulty>(name, ignoreCase: true), rng);
            if (level < 1 || level > ComputerLevel.Count) throw new ArgumentException($"There is no level {level}.");
            Opponent opponent = Opponent.FromIndex(level - 1);
            string file = parts.Length > 1 ? parts[1] : Program.ShippedBrain;
            Brain brain;
            lock (Brains)
            {
                if (!Brains.TryGetValue(file, out brain)) Brains[file] = brain = Program.LoadBrain(file);
            }
            return new OpponentPlayer(brain, opponent, rng);
        }

        private static readonly Dictionary<string, Brain> Brains = new Dictionary<string, Brain>();
    }
}
