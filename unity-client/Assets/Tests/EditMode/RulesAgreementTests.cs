using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using NUnit.Framework;
using DoubleCube.Core;
using UnityEngine;

namespace DoubleCube.Tests
{
    /// <summary>
    /// The server has rules of its own, and both must judge every case in shared/rules-cases.json the same way.
    /// The server's tests read the same file. server/tests/rules-cases.ts explains what is in it.
    /// </summary>
    public class RulesAgreementTests
    {
        // Filled by JsonUtility
        [Serializable]
        private class Cases
        {
            public PositionCase[] positions;
            public GameCase[] games;
            public WinCase[] wins;
            public MatchCase[] matches;
            public RecordCase[] records;
        }

        [Serializable]
        private class PositionCase
        {
            public string position;
            public string turn;
            public string dice;
            public string moves;
            public int waysToPlay;
        }

        [Serializable]
        private class GameCase
        {
            public string[] steps;
            public string end;
            public string winner;
            public string winType;
        }

        [Serializable]
        private class WinCase
        {
            public string position;
            public string turn;
            public string dice;
            public string move;
            public int cube;
            public string winType;
            public int points;
        }

        [Serializable]
        private class MatchCase
        {
            public int length;
            public string[] steps;
        }

        [Serializable]
        private class RecordCase
        {
            public GameRecord record;
            public string end;
        }

        private static Cases _cases;

        [OneTimeSetUp]
        public void Load()
        {
            string file = Path.Combine(Application.dataPath, "../../shared/rules-cases.json");
            _cases = JsonUtility.FromJson<Cases>(File.ReadAllText(file));
            Assert.IsNotEmpty(_cases.positions);
            Assert.IsNotEmpty(_cases.games);
            Assert.IsNotEmpty(_cases.wins);
            Assert.IsNotEmpty(_cases.matches);
            Assert.IsNotEmpty(_cases.records);
        }

        [Test]
        public void FindsTheSameLegalMoves()
        {
            var problems = new List<string>();
            foreach (PositionCase c in _cases.positions)
            {
                BoardState state = FromText(c.position, c.turn, c.dice);
                string moves = LegalMoves(state);
                if (moves != c.moves)
                    problems.Add($"{c.turn} {c.dice} at {c.position}: expected {c.moves} but got {moves}");
                else if (c.waysToPlay > 0 && CountWays(state) != c.waysToPlay)
                    problems.Add($"{c.turn} {c.dice} at {c.position}: expected {c.waysToPlay} ways but got {CountWays(state)}");
            }
            Assert.IsEmpty(problems, $"{problems.Count} differ:\n{string.Join("\n", problems.Take(10))}\n");
        }

        [Test]
        public void PlaysTheSameGames()
        {
            foreach (GameCase c in _cases.games)
            {
                var state = new BoardState();
                state.ResetStandard();
                state.CurrentTurn = ColorOf(c.steps[0].Split(' ')[0]);
                foreach (string step in c.steps)
                {
                    Match parts = Regex.Match(step, @"^(\w+) (\d),(\d): (?:(.+) > (.+))?$");
                    if (state.Phase == TurnPhase.Moving && BackgammonRules.GetLegalMoves(state).Count == 0) BackgammonRules.EndTurn(state);
                    Assert.AreEqual(ColorOf(parts.Groups[1].Value), state.CurrentTurn, step);
                    if (state.Phase == TurnPhase.WaitingForRoll)
                        BackgammonRules.SetDice(state, int.Parse(parts.Groups[2].Value), int.Parse(parts.Groups[3].Value));
                    Assert.AreEqual(parts.Groups[4].Value, LegalMoves(state), step);
                    if (parts.Groups[5].Success) Play(state, parts.Groups[5].Value);
                }
                Assert.AreEqual(c.end, ToText(state));
                Assert.AreEqual(ColorOf(c.winner), state.Winner.Value.Winner);
                Assert.AreEqual(c.winType, state.Winner.Value.Type.ToString().ToLowerInvariant());
            }
        }

        [Test]
        public void GivesTheSamePointsForAWin()
        {
            foreach (WinCase c in _cases.wins)
            {
                BoardState state = FromText(c.position, c.turn, c.dice);
                state.DoublingCube = c.cube;
                Play(state, c.move);
                Assert.AreEqual(ColorOf(c.turn), state.Winner.Value.Winner, c.position);
                Assert.AreEqual(c.winType, state.Winner.Value.Type.ToString().ToLowerInvariant(), c.position);
                Assert.AreEqual(c.points, state.Winner.Value.Points, c.position);
            }
        }

        [Test]
        public void KeepsTheSameMatchScore()
        {
            foreach (MatchCase c in _cases.matches)
            {
                var match = new MatchState(c.length);
                foreach (string step in c.steps)
                {
                    Match parts = Regex.Match(step, @"^(\w+) (\d+): (.+)$");
                    match.RecordResult(new WinInfo(ColorOf(parts.Groups[1].Value), WinType.Normal, int.Parse(parts.Groups[2].Value)));
                    if (!match.IsOver) match.StartNextGame();
                    string score = $"{match.WhiteScore},{match.BlackScore},{match.IsOver},{match.IsCrawfordGame},{match.IsCubeInPlay}";
                    Assert.AreEqual(parts.Groups[3].Value, score.ToLowerInvariant(), step);
                }
            }
        }

        [Test]
        public void ReplaysOnlineGames()
        {
            foreach (RecordCase c in _cases.records)
            {
                GameRecord record = GameRecord.FromJson(c.record.ToJson());
                string name = $"Game {c.record.gameNumber} of a match to {c.record.matchLength}";
                GameTimeline timeline = GameTimeline.Create(record);
                Assert.IsNotNull(timeline, name);
                BoardState end = timeline.StateAt(timeline.StopCount - 1);
                Assert.AreEqual(c.end, ToText(end), name);
                Assert.AreEqual(new WinInfo(record.winner, record.winType, record.points), end.Winner, name);
                Assert.AreEqual(record.cubeEnabled, record.ToMatchState().IsCubeInPlay, name);
            }
        }

        private static PlayerColor ColorOf(string color)
        {
            return color == "white" ? PlayerColor.White : PlayerColor.Black;
        }

        private static BoardState FromText(string position, string turn, string dice)
        {
            int[] n = position.Split(',').Select(int.Parse).ToArray();
            int[] rolled = dice.Split(',').Select(int.Parse).ToArray();
            var state = new BoardState
            {
                Points = n.Take(24).ToArray(),
                WhiteBar = n[24],
                BlackBar = n[25],
                WhiteOff = n[26],
                BlackOff = n[27],
                CurrentTurn = ColorOf(turn)
            };
            BackgammonRules.SetDice(state, rolled[0], rolled[1]);
            return state;
        }

        private static string ToText(BoardState state)
        {
            return string.Join(",", state.Points.Concat(new[] { state.WhiteBar, state.BlackBar, state.WhiteOff, state.BlackOff }));
        }

        private static string LegalMoves(BoardState state)
        {
            return string.Join(" ", BackgammonRules.GetLegalMoves(state).OrderBy(m => m.From).ThenBy(m => m.To).Select(NameOf).Distinct());
        }

        private static string NameOf(Move move)
        {
            return $"{move.From}-{move.To}";
        }

        /// <summary>When either die would do, the server uses the exact one, or else the smaller.</summary>
        private static void Play(BoardState state, string name)
        {
            Move move = BackgammonRules.GetLegalMoves(state)
                .Where(m => NameOf(m) == name)
                .OrderBy(m => m.DieUsed == Math.Abs(m.To - m.From) ? 0 : m.DieUsed)
                .First();
            BackgammonRules.ApplyMove(state, move);
        }

        private static int CountWays(BoardState state)
        {
            string[] moves = LegalMoves(state).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (moves.Length == 0) return 1;
            return moves.Sum(move =>
            {
                BoardState next = state.Clone();
                Play(next, move);
                return CountWays(next);
            });
        }
    }
}
