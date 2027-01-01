using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>Writes down a few games with what the review says about them, so that the one in TypeScript can be held to it.</summary>
    public static class ReviewWriter
    {
        public static void Run(string file, Brain brain)
        {
            var engine = new NeuralEngine(brain);
            var games = new List<object>();
            // Weak players, strong ones, and scores where gammons and the cube count differently.
            foreach ((int white, int black, int length, int whiteScore, int blackScore) in new[] { (1, 2, 5, 0, 0), (3, 2, 3, 1, 0), (3, 5, 7, 4, 2), (2, 4, 1, 0, 0) })
            {
                MatchState match = MatchState.FromSnapshot(length, whiteScore, blackScore, 1, false, false);
                GameRecord record = Play(engine, match, white, black, new Random(100 + games.Count));
                var review = new GameReview(GameTimeline.Create(record), record.ToMatchState(), engine, new[] { PlayerColor.White, PlayerColor.Black });
                while (review.Step()) { }
                games.Add(new
                {
                    record,
                    decisions = review.Decisions.Select(d => new
                    {
                        kind = d.Kind.ToString().ToLowerInvariant(), player = d.Player == PlayerColor.White ? "white" : "black",
                        saidYes = d.SaidYes, shouldSayYes = d.ShouldSayYes, loss = Math.Round(d.Loss, 5), unit = Math.Round(d.Unit, 5)
                    }).ToArray(),
                    luck = review.Rolls.Select(r => Math.Round(r.Luck, 5)).ToArray(),
                    scores = new[] { review.SkillOf(PlayerColor.White).Score, review.SkillOf(PlayerColor.Black).Score }
                });
            }
            var options = new JsonSerializerOptions { IncludeFields = true };
            File.WriteAllText(file, "[\n" + string.Join(",\n", games.Select(game => JsonSerializer.Serialize(game, options))) + "\n]\n");
            Console.WriteLine($"{games.Count} games written.");
        }

        private static GameRecord Play(IEngine engine, MatchState match, int white, int black, Random rng)
        {
            var game = new LocalGame(match.Length > 1);
            var players = new[] { white, black }.Select(level => new ComputerPlayer(engine, Opponent.All[level - 1], rng)).ToArray();
            ComputerPlayer Of(PlayerColor color) => players[color == PlayerColor.White ? 0 : 1];
            void Finish(ComputerPlayer player) { while (player.Step()) { } }

            game.RollOpening(rng);
            while (true)
            {
                ComputerPlayer player = Of(game.State.CurrentTurn);
                if (game.State.Phase == TurnPhase.Moving)
                {
                    player.StartMoves(game.State, match);
                    Finish(player);
                    foreach (Move move in player.Moves) game.Play(move);
                    if (game.State.Phase == TurnPhase.GameOver) break;
                    game.EndTurn();
                }
                player = Of(game.State.CurrentTurn);
                if (BackgammonRules.CanOfferDouble(game.State, game.State.CurrentTurn))
                {
                    player.StartCube(game.State, match);
                    Finish(player);
                    if (player.OffersDouble)
                    {
                        ComputerPlayer other = Of(game.State.CurrentTurn.Opponent());
                        other.StartCube(game.State, match);
                        Finish(other);
                        game.OfferDouble();
                        game.RespondDouble(other.TakesDouble);
                        if (game.State.Phase == TurnPhase.GameOver) break;
                    }
                }
                game.Roll(rng);
            }
            return GameRecord.Create(game, match, "White", "Black", 0);
        }
    }
}
