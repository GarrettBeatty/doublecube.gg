using System;
using System.Collections.Generic;
using NUnit.Framework;
using DoubleCube.Core;

namespace DoubleCube.Tests
{
    public class CoreRulesTests
    {
        [Test]
        public void StandardSetup_Has15CheckersEach_And167PipsEach()
        {
            var state = new BoardState();
            state.ResetStandard();

            int whiteCount = state.WhiteBar + state.WhiteOff;
            int blackCount = state.BlackBar + state.BlackOff;
            for (int i = 0; i < 24; i++)
            {
                whiteCount += state.CountAt(i, PlayerColor.White);
                blackCount += state.CountAt(i, PlayerColor.Black);
            }

            Assert.AreEqual(15, whiteCount);
            Assert.AreEqual(15, blackCount);
            Assert.AreEqual(167, state.GetPipCount(PlayerColor.White));
            Assert.AreEqual(167, state.GetPipCount(PlayerColor.Black));
            Assert.AreEqual(1, state.DoublingCube);
            Assert.IsNull(state.CubeOwner);
            Assert.AreEqual(TurnPhase.WaitingForRoll, state.Phase);
        }

        [Test]
        public void Doubles_GrantFourDiceMoves()
        {
            var state = new BoardState();
            state.ResetStandard();
            BackgammonRules.SetDice(state, 3, 3);

            Assert.AreEqual(4, state.RemainingDice.Count);
            Assert.AreEqual(TurnPhase.Moving, state.Phase);

            var sequences = BackgammonRules.GetAllLegalTurnSequences(state);
            Assert.IsNotEmpty(sequences);
            foreach (var seq in sequences)
            {
                Assert.AreEqual(4, seq.Count);
            }
        }

        [Test]
        public void BarReentry_IsMandatoryBeforeAnyBoardMove()
        {
            var state = new BoardState();
            state.CurrentTurn = PlayerColor.White;
            state.WhiteBar = 1;
            state.Points[18] = 14;
            state.Points[2] = -2; // Blocks die 3 (index 2)
            BackgammonRules.SetDice(state, 2, 3);

            var legalMoves = BackgammonRules.GetLegalMoves(state);
            Assert.AreEqual(1, legalMoves.Count);
            Assert.IsTrue(legalMoves[0].IsBarEntry);
            Assert.AreEqual(Move.WhiteBar, legalMoves[0].From);
            Assert.AreEqual(1, legalMoves[0].To); // die 2 enters on point 1
            Assert.AreEqual(2, legalMoves[0].DieUsed);
        }

        [Test]
        public void HittingBlot_SendsOpponentToBar()
        {
            var state = new BoardState();
            state.CurrentTurn = PlayerColor.White;
            state.Points[5] = 2;
            state.Points[8] = -1; // Single Black blot
            BackgammonRules.SetDice(state, 3, 4);

            var legalMoves = BackgammonRules.GetLegalMoves(state);
            Move hitMove = default;
            bool foundHit = false;
            foreach (var m in legalMoves)
            {
                if (m.From == 5 && m.To == 8 && m.DieUsed == 3)
                {
                    hitMove = m;
                    foundHit = true;
                    break;
                }
            }

            Assert.IsTrue(foundHit, "Expected hitting move 5->8 to be legal.");
            Assert.IsTrue(hitMove.IsHit);

            BackgammonRules.ApplyMove(state, hitMove);
            Assert.AreEqual(1, state.BlackBar);
            Assert.AreEqual(1, state.CountAt(8, PlayerColor.White));
            Assert.AreEqual(0, state.CountAt(8, PlayerColor.Black));
        }

        [Test]
        public void BearingOff_ExactAndOvershootOnlyFromFurthestPoint()
        {
            var state = new BoardState();
            state.CurrentTurn = PlayerColor.White;
            state.WhiteOff = 13;
            // White home board is 18..23. Put checkers on 20 (dist 4) and 22 (dist 2).
            state.Points[20] = 1;
            state.Points[22] = 1;
            BackgammonRules.SetDice(state, 5, 2);

            // Die 5 overshoots from point 20 (furthest occupied point) -> legal bear-off.
            // Die 5 CANNOT overshoot from point 22 while point 20 is still occupied.
            // Die 2 is exact bear-off from point 22 -> legal.
            var legalMoves = BackgammonRules.GetLegalMoves(state);

            bool canBearOff20With5 = false;
            bool canBearOff22With5 = false;
            bool canBearOff22With2 = false;

            foreach (var m in legalMoves)
            {
                if (m.From == 20 && m.IsBearOff && m.DieUsed == 5) canBearOff20With5 = true;
                if (m.From == 22 && m.IsBearOff && m.DieUsed == 5) canBearOff22With5 = true;
                if (m.From == 22 && m.IsBearOff && m.DieUsed == 2) canBearOff22With2 = true;
            }

            Assert.IsTrue(canBearOff20With5, "Overshoot from furthest occupied home point must be legal.");
            Assert.IsFalse(canBearOff22With5, "Overshoot from closer point when further point is occupied must be illegal.");
            Assert.IsTrue(canBearOff22With2, "Exact bear-off from point 22 with die 2 must be legal.");
        }

        [Test]
        public void MustUseBothDice_FiltersOutDeadEndFirstMove()
        {
            // White has 1 checker on point 0. Dice are [2, 3].
            // Point 2 is open, point 3 is blocked by Black (-2), point 5 is open.
            // Playing 2 -> point 2, then 3 -> point 5 uses BOTH dice (2 moves).
            // Playing 3 -> blocked anyway; let's instead put another checker on point 10
            // where 10->13 (die 3) leaves 13->15 blocked AND 0->2 open, OR simpler:
            // White has 1 checker at 0, 1 checker at 10.
            // Points 2, 12, 13 are open; points 3, 5, 15 are blocked by Black (-2), except point 5 is open!
            // Actually simplest classic case:
            // Single White checker at 0, dice [2, 3].
            // Point 2 is open, point 3 is open, point 5 is open? Both work.
            // Instead: White has 1 checker at 0, 1 checker at 10.
            // Block points 2, 5, 12, 15, 16 EXCEPT point 5 is open -> wait:
            // White has 1 checker at 0. Point 2 is open, point 3 is open.
            // Point 5 is open -> both 0->2->5 and 0->3->5 use 2 dice.
            // To make ONLY ONE first move use 2 dice:
            // White has 1 checker at 0 and 1 checker at 10.
            // Dice = [2, 4].
            // Point 2 = open, Point 4 = blocked (-2), Point 6 = blocked (-2).
            // Point 12 = blocked (-2), Point 14 = open, Point 16 = open.
            // If White plays 0->2 (die 2), then 10->14 (die 4) -> 2 dice used!
            // If White plays 10->14 (die 4), then 0->2 (die 2) -> 2 dice used!
            // Better: Single White checker at 0. Dice = [2, 5].
            // Point 2 = open, Point 7 = open. Point 5 = open, Point 7 = open... both reach 7.
            // Use TWO checkers where one blocks nothing, or one checker that can only continue from one branch:
            // White has 1 checker at 0, 1 checker at 10.
            // Dice = [2, 3].
            // Point 2 = open, Point 5 = blocked (-2).
            // Point 3 = blocked (-2).
            // Point 12 = blocked (-2), Point 13 = open, Point 15 = blocked (-2).
            // Wait: 0->2 (d2) then 10->13 (d3) uses 2 dice.
            // What if White has 1 checker at 0, 1 checker at 20 (home board, NOT all in home board).
            // Point 22 = open, Point 23 = open. Point 2 = blocked (-2), Point 3 = open, Point 5 = blocked (-2).
            // Wait: 20->22 (d2) then 0->3 (d3) -> 2 dice.
            // 20->23 (d3) then 23+2 = 25 (cannot bear off, checker at 0!), and 0->2 is blocked -> ONLY 1 die!
            var state = new BoardState();
            state.CurrentTurn = PlayerColor.White;
            state.Points[0] = 1;
            state.Points[20] = 1;
            state.Points[2] = -2; // Blocks 0->2
            state.Points[5] = -2; // Blocks 3->5
            BackgammonRules.SetDice(state, 2, 3);

            // Legal 2-dice sequences:
            //   0->3 (d3), 20->22 (d2)  [2 dice]
            //   20->22 (d2), 0->3 (d3)  [2 dice]
            // Dead-end 1-die move:
            //   20->23 (d3) -> no die 2 move exists (0->2 blocked, 23+2 off-board and not all in home).
            var legalMoves = BackgammonRules.GetLegalMoves(state);
            foreach (var m in legalMoves)
            {
                Assert.IsFalse(m.From == 20 && m.To == 23, "Dead-end 1-die move 20->23 must be excluded when 2-dice sequences exist.");
            }
            Assert.AreEqual(2, legalMoves.Count);
        }

        [Test]
        public void HigherDieRule_ForcesLargerDieWhenOnlyOneCanBePlayed()
        {
            var state = new BoardState();
            state.CurrentTurn = PlayerColor.White;
            state.Points[0] = 1;
            // Dice = [2, 5].
            // Point 2 = open, Point 5 = open, Point 7 = blocked (-2).
            // Neither 0->2 nor 0->5 allows a second move (both need point 7 which is blocked).
            // Higher-die rule: MUST play die 5 (0->5), cannot play die 2 (0->2).
            state.Points[7] = -2;
            BackgammonRules.SetDice(state, 2, 5);

            var legalMoves = BackgammonRules.GetLegalMoves(state);
            Assert.AreEqual(1, legalMoves.Count);
            Assert.AreEqual(5, legalMoves[0].DieUsed);
            Assert.AreEqual(0, legalMoves[0].From);
            Assert.AreEqual(5, legalMoves[0].To);
        }

        [Test]
        public void DoublingCube_AcceptDoublesValueAndTransfersOwnership()
        {
            var state = new BoardState();
            state.ResetStandard();
            state.CurrentTurn = PlayerColor.White;

            Assert.IsTrue(BackgammonRules.CanOfferDouble(state, PlayerColor.White));
            Assert.IsTrue(BackgammonRules.OfferDouble(state));
            Assert.AreEqual(TurnPhase.DoubleOffered, state.Phase);

            BackgammonRules.RespondDouble(state, accept: true);
            Assert.AreEqual(2, state.DoublingCube);
            Assert.AreEqual(PlayerColor.Black, state.CubeOwner);
            Assert.AreEqual(TurnPhase.WaitingForRoll, state.Phase);
            Assert.IsFalse(BackgammonRules.CanOfferDouble(state, PlayerColor.White));
        }

        [Test]
        public void DoublingCube_DropEndsGameWithPreDoublePoints()
        {
            var state = new BoardState();
            state.ResetStandard();
            state.DoublingCube = 2;
            state.CubeOwner = PlayerColor.White;
            state.CurrentTurn = PlayerColor.White;

            Assert.IsTrue(BackgammonRules.OfferDouble(state));
            BackgammonRules.RespondDouble(state, accept: false);

            Assert.AreEqual(TurnPhase.GameOver, state.Phase);
            Assert.IsTrue(state.Winner.HasValue);
            Assert.AreEqual(PlayerColor.White, state.Winner.Value.Winner);
            Assert.AreEqual(WinType.Normal, state.Winner.Value.Type);
            Assert.AreEqual(2, state.Winner.Value.Points);
        }

        [Test]
        public void WinDetection_NormalGammonAndBackgammon()
        {
            // Normal win
            var normal = new BoardState { WhiteOff = 15, BlackOff = 3, DoublingCube = 2 };
            normal.Points[0] = -12;
            var wNormal = normal.CheckWin();
            Assert.IsTrue(wNormal.HasValue);
            Assert.AreEqual(WinType.Normal, wNormal.Value.Type);
            Assert.AreEqual(2, wNormal.Value.Points);

            // Gammon win (Black has 0 off, none on bar, none in White's home 18..23)
            var gammon = new BoardState { WhiteOff = 15, BlackOff = 0, DoublingCube = 2 };
            gammon.Points[10] = -15;
            var wGammon = gammon.CheckWin();
            Assert.IsTrue(wGammon.HasValue);
            Assert.AreEqual(WinType.Gammon, wGammon.Value.Type);
            Assert.AreEqual(4, wGammon.Value.Points);

            // Backgammon win (Black has 0 off, checker in White's home board 18..23)
            var backgammon = new BoardState { WhiteOff = 15, BlackOff = 0, DoublingCube = 2 };
            backgammon.Points[20] = -1;
            backgammon.Points[5] = -14;
            var wBg = backgammon.CheckWin();
            Assert.IsTrue(wBg.HasValue);
            Assert.AreEqual(WinType.Backgammon, wBg.Value.Type);
            Assert.AreEqual(6, wBg.Value.Points);
        }

        [Test]
        public void Match_PlaysExactlyOneCrawfordGame()
        {
            var match = new MatchState(5);
            Assert.IsTrue(match.IsCubeInPlay);

            match.RecordResult(new WinInfo(PlayerColor.White, WinType.Gammon, 4));
            match.StartNextGame();
            Assert.IsTrue(match.IsCrawfordGame);
            Assert.IsFalse(match.IsCubeInPlay);

            match.RecordResult(new WinInfo(PlayerColor.Black, WinType.Normal, 1));
            match.StartNextGame();
            Assert.IsFalse(match.IsCrawfordGame);
            Assert.IsTrue(match.IsCubeInPlay);

            // Black reaching match point later does not trigger a second Crawford game.
            match.RecordResult(new WinInfo(PlayerColor.Black, WinType.Backgammon, 3));
            match.StartNextGame();
            Assert.IsFalse(match.IsCrawfordGame);
            Assert.AreEqual(4, match.GameNumber);
        }

        [Test]
        public void Match_CapsScoreAndEnds()
        {
            var match = new MatchState(3);
            match.RecordResult(new WinInfo(PlayerColor.Black, WinType.Gammon, 8));
            Assert.AreEqual(3, match.BlackScore);
            Assert.IsTrue(match.IsOver);
            Assert.Throws<InvalidOperationException>(() => match.StartNextGame());
        }

        [Test]
        public void CubeDisabled_BlocksDoubling()
        {
            var state = new BoardState();
            state.ResetStandard();
            Assert.IsTrue(BackgammonRules.CanOfferDouble(state, PlayerColor.White));

            state.CubeEnabled = false;
            Assert.IsFalse(BackgammonRules.CanOfferDouble(state, PlayerColor.White));
            Assert.IsFalse(BackgammonRules.CanOfferDouble(state.Clone(), PlayerColor.White));
        }

        [Test]
        public void CheckerRoutes_CombineDiceAndAvoidNeedlessHits()
        {
            var state = new BoardState();
            state.Points[0] = 2;
            state.Points[2] = -1; // blot on the 2-pip stop
            state.Points[20] = -14;
            BackgammonRules.SetDice(state, 2, 3);

            var routes = BackgammonRules.GetCheckerRoutes(state, 0);
            CollectionAssert.AreEquivalent(new[] { 2, 3, 5 }, routes.ConvertAll(r => r[r.Count - 1].To));

            var combined = routes.Find(r => r[r.Count - 1].To == 5);
            Assert.AreEqual(2, combined.Count);
            Assert.AreEqual(3, combined[0].To, "Should travel via the empty point rather than hitting.");

            // Every step must be legal when played in order.
            foreach (Move move in combined)
            {
                Assert.IsTrue(BackgammonRules.GetLegalMoves(state).Contains(move));
                BackgammonRules.ApplyMove(state, move);
            }
        }

        [Test]
        public void CheckerRoutes_StopAtBlockedPointsAndUseAllDoubles()
        {
            var state = new BoardState();
            state.Points[0] = 1;
            state.Points[16] = 1;
            state.Points[12] = -2;
            state.Points[20] = -13;
            BackgammonRules.SetDice(state, 4, 4);

            var routes = BackgammonRules.GetCheckerRoutes(state, 0);
            CollectionAssert.AreEquivalent(new[] { 4, 8 }, routes.ConvertAll(r => r[r.Count - 1].To));
        }

        [Test]
        public void Resign_GivesOpponentTheCubeValue()
        {
            var state = new BoardState();
            state.ResetStandard();
            state.DoublingCube = 4;
            BackgammonRules.Resign(state, PlayerColor.White);

            Assert.AreEqual(TurnPhase.GameOver, state.Phase);
            Assert.AreEqual(new WinInfo(PlayerColor.Black, WinType.Normal, 4), state.Winner.Value);
        }

        [Test]
        public void Resignation_OffersOnlyWhatTheOpponentCouldRefuse()
        {
            var state = new BoardState();
            state.ResetStandard();
            CollectionAssert.AreEqual(new[] { WinType.Normal, WinType.Gammon, WinType.Backgammon }, Resignation.Choices(state, PlayerColor.White, 7));
            CollectionAssert.AreEqual(new[] { WinType.Normal, WinType.Gammon }, Resignation.Choices(state, PlayerColor.White, 2));
            CollectionAssert.AreEqual(new[] { WinType.Normal }, Resignation.Choices(state, PlayerColor.White, 1));
            state.DoublingCube = 4;
            CollectionAssert.AreEqual(new[] { WinType.Normal }, Resignation.Choices(state, PlayerColor.White, 3));

            // With a checker borne off, there's no gammon to lose.
            state.DoublingCube = 1;
            state.Points[18]--;
            state.WhiteOff = 1;
            CollectionAssert.AreEqual(new[] { WinType.Normal }, Resignation.Choices(state, PlayerColor.White, 7));
            Assert.AreEqual(3, Resignation.Choices(state, PlayerColor.Black, 7).Count);
        }
    }
}
