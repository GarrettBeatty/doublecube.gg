using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;

namespace DoubleCube.Tests
{
    public class TutorialTests
    {
        private static IEnumerable<TestCaseData> Steps()
        {
            foreach (Lesson lesson in Lessons.All)
            {
                for (int i = 0; i < lesson.Steps.Count; i++)
                    yield return new TestCaseData(lesson, i).SetName($"{{m}}({lesson.Id} {i + 1})");
            }
        }

        private static Lesson Find(string id) => Lessons.All.First(l => l.Id == id);

        private static Move Legal(BoardState state, int from, int to)
        {
            return BackgammonRules.GetLegalMoves(state).First(m => m.From == 24 - from && m.To == 24 - to);
        }

        private static List<Move> Route(params Move[] moves) => moves.ToList();

        // ------------------------------------------------------------------
        // Lesson data
        // ------------------------------------------------------------------

        [Test]
        public void Lessons_HaveUniqueIdsThatCanBeSaved()
        {
            CollectionAssert.AllItemsAreUnique(Lessons.All.Select(l => l.Id));
            foreach (Lesson lesson in Lessons.All)
            {
                StringAssert.IsMatch("^[a-z-]+$", lesson.Id);
                Assert.IsTrue(lesson.Steps[0].HasPosition, "The first step has to set up the board.");
            }
        }

        [TestCaseSource(nameof(Steps))]
        public void Position_HasAllCheckers(Lesson lesson, int index)
        {
            BoardState state = LessonRunner.StateAtStart(lesson, index);
            foreach (PlayerColor color in new[] { PlayerColor.White, PlayerColor.Black })
            {
                int onPoints = Enumerable.Range(0, 24).Sum(p => state.CountAt(p, color));
                Assert.AreEqual(15, onPoints + state.GetBarCount(color) + state.GetOffCount(color), color.ToString());
            }
        }

        [TestCaseSource(nameof(Steps))]
        public void Step_CanBeDoneUnderTheRealRules(Lesson lesson, int index)
        {
            LessonStep step = lesson.Steps[index];
            BoardState state = LessonRunner.StateAtStart(lesson, index);
            switch (step.Kind)
            {
                case LessonStepKind.Roll:
                    Assert.AreEqual(TurnPhase.WaitingForRoll, state.Phase);
                    Assert.AreEqual(PlayerColor.White, state.CurrentTurn);
                    Assert.IsTrue(step.Dice.HasValue);
                    break;

                case LessonStepKind.Move:
                    Assert.AreEqual(PlayerColor.White, state.CurrentTurn);
                    Assert.IsTrue(step.HasPosition == step.Dice.HasValue, "Dice belong to a position.");
                    List<Move> play = new LessonRunner(lesson, index).Solve();
                    Assert.IsNotNull(play, "The play isn't legal.");
                    Assert.IsNotEmpty(play);
                    foreach (Move move in play)
                    {
                        CollectionAssert.Contains(BackgammonRules.GetLegalMoves(state), move);
                        BackgammonRules.ApplyMove(state, move);
                    }
                    if (step.Play != null)
                        Assert.AreEqual(LessonNotation.ReadPlay(step.Play, PlayerColor.White).Count, play.Count);
                    break;

                case LessonStepKind.EndTurn:
                    Assert.AreEqual(TurnPhase.Moving, state.Phase);
                    Assert.IsEmpty(BackgammonRules.GetLegalMoves(state));
                    break;

                case LessonStepKind.Double:
                    Assert.IsTrue(BackgammonRules.CanOfferDouble(state, PlayerColor.White));
                    break;

                case LessonStepKind.Choice:
                    Assert.AreEqual(2, step.Answers.Length);
                    Assert.That(step.RightAnswer, Is.InRange(0, 1));
                    Assert.IsNotEmpty(step.Nudge);
                    break;

                case LessonStepKind.Watch:
                    if (step.BlackAccepts)
                    {
                        Assert.AreEqual(TurnPhase.DoubleOffered, state.Phase);
                        Assert.AreEqual(PlayerColor.White, state.CurrentTurn);
                        break;
                    }
                    var runner = new LessonRunner(lesson, index);
                    runner.RollForBlack();
                    Assert.AreEqual(PlayerColor.Black, runner.State.CurrentTurn);
                    Assert.AreEqual(step.Play == null, BackgammonRules.GetLegalMoves(runner.State).Count == 0);
                    runner.FinishWatching();
                    Assert.IsEmpty(BackgammonRules.GetLegalMoves(runner.State));
                    break;
            }
        }

        /// <summary>What follows is worked out from the asked-for play, so it must be the only thing that can happen.</summary>
        [TestCaseSource(nameof(Steps))]
        public void Step_LeavesOneWayToGoOn(Lesson lesson, int index)
        {
            LessonStep step = lesson.Steps[index];
            bool nextCarriesOn = index + 1 < lesson.Steps.Count && !lesson.Steps[index + 1].HasPosition;
            if (step.Kind == LessonStepKind.Watch && step.Dice.HasValue) Assert.IsFalse(nextCarriesOn, "It's still Black's turn.");
            if (step.Kind != LessonStepKind.Move) return;
            if (step.Play == null)
            {
                Assert.IsFalse(nextCarriesOn, "Nobody knows what the player chose.");
                return;
            }

            var dice = new HashSet<string>();
            foreach (List<Move> way in WaysToDo(lesson, index))
            {
                BoardState state = LessonRunner.StateAtStart(lesson, index);
                foreach (Move move in way) BackgammonRules.ApplyMove(state, move);
                dice.Add(string.Join(",", state.RemainingDice.OrderBy(d => d)));
            }
            Assert.AreEqual(1, dice.Count, "The dice left over depend on how it was played.");
        }

        [TestCaseSource(nameof(Steps))]
        public void Step_ExplainsItselfWhenAnotherPlayIsPossible(Lesson lesson, int index)
        {
            if (lesson.Steps[index].Kind != LessonStepKind.Move || lesson.Steps[index].Nudge != null) return;
            foreach (Move move in BackgammonRules.GetLegalMoves(LessonRunner.StateAtStart(lesson, index)))
            {
                Assert.IsTrue(new LessonRunner(lesson, index).Play(Route(move)), $"{move} is refused without a word.");
            }
        }

        [TestCaseSource(nameof(Steps))]
        public void Text_IsShortAndFitsTheFont(Lesson lesson, int index)
        {
            LessonStep step = lesson.Steps[index];
            Assert.IsNotEmpty(step.Text);
            foreach (string text in new[] { step.Text, step.Praise, step.Nudge, lesson.Title, lesson.Summary }.Where(t => t != null))
            {
                Assert.LessOrEqual(text.Length, 140, text);
                Assert.IsTrue(text.All(c => c < 128), $"The browser font may lack a character in: {text}");
            }
            foreach (int point in (step.Marks ?? new int[0]).Concat(step.Arrow ?? new int[0])) Assert.That(point, Is.InRange(1, 24));
        }

        [Test]
        public void Gammons_AreWorthWhatTheLessonSays()
        {
            Lesson lesson = Find("gammons");
            Assert.AreEqual(WinType.Normal, WinAfter(lesson, 0));
            Assert.AreEqual(WinType.Gammon, WinAfter(lesson, 1));
            Assert.AreEqual(3, LessonRunner.StateAtStart(lesson, 2).CheckWin().Value.Points);
        }

        [Test]
        public void Cube_AnswersAgreeWithTheEngine()
        {
            var engine = new NeuralEngine(Brain.FromBytes(Resources.Load<TextAsset>("Engine/brain").bytes));
            Lesson lesson = Find("cube");
            for (int i = 0; i < lesson.Steps.Count; i++)
            {
                LessonStep step = lesson.Steps[i];
                if (step.Kind != LessonStepKind.Choice && step.Kind != LessonStepKind.Double) continue;

                IAnalyst analyst = engine.CreateAnalyst();
                analyst.StartPosition(LessonRunner.StateAtStart(lesson, i), new MatchState(7), Effort.Full);
                while (analyst.Step()) { }
                bool shouldTake = step.Kind == LessonStepKind.Double || step.RightAnswer == 0;
                Assert.AreEqual(shouldTake, analyst.Advice.ShouldTake, $"{step.Text} ({analyst.Position.Win:P0} for the doubler)");
                if (step.Kind == LessonStepKind.Double) Assert.IsTrue(analyst.Advice.ShouldDouble, step.Text);
            }
        }

        private static WinType WinAfter(Lesson lesson, int index)
        {
            var runner = new LessonRunner(lesson, index);
            Assert.IsTrue(runner.Play(runner.Solve()));
            return runner.State.Winner.Value.Type;
        }

        private static List<List<Move>> WaysToDo(Lesson lesson, int index)
        {
            var ways = new List<List<Move>>();
            Explore(new List<Move>());
            return ways;

            void Explore(List<Move> made)
            {
                var runner = new LessonRunner(lesson, index);
                if (made.Count > 0 && !runner.Play(made)) return;
                if (runner.IsStepDone)
                {
                    ways.Add(new List<Move>(made));
                    return;
                }
                foreach (Move move in BackgammonRules.GetLegalMoves(runner.State))
                {
                    made.Add(move);
                    Explore(made);
                    made.RemoveAt(made.Count - 1);
                }
            }
        }

        // ------------------------------------------------------------------
        // Runner
        // ------------------------------------------------------------------

        [Test]
        public void EveryLesson_CanBePlayedToTheEnd()
        {
            foreach (Lesson lesson in Lessons.All)
            {
                var runner = new LessonRunner(lesson);
                while (!runner.IsFinished)
                {
                    int index = runner.StepIndex;
                    DoStep(runner);
                    Assert.AreEqual(runner.Step.Kind != LessonStepKind.Read, runner.IsStepDone, $"{lesson.Id} {index + 1}");
                    BoardState played = runner.State;
                    runner.Continue();
                    if (!runner.IsFinished && !runner.Step.HasPosition)
                        Assert.AreEqual(Describe(played), Describe(runner.State), $"{lesson.Id} {index + 2} doesn't follow from what was played.");
                }
            }
        }

        private static void DoStep(LessonRunner runner)
        {
            switch (runner.Step.Kind)
            {
                case LessonStepKind.Roll: runner.Roll(); break;
                case LessonStepKind.Move: runner.Play(runner.Solve()); break;
                case LessonStepKind.EndTurn: runner.EndTurn(); break;
                case LessonStepKind.Double: runner.OfferDouble(); break;
                case LessonStepKind.Choice: runner.Choose(runner.Step.RightAnswer); break;
                case LessonStepKind.Watch:
                    runner.RollForBlack();
                    runner.FinishWatching();
                    break;
            }
        }

        private static string Describe(BoardState s)
        {
            return $"{string.Join(",", s.Points)} bar {s.WhiteBar}/{s.BlackBar} off {s.WhiteOff}/{s.BlackOff} {s.CurrentTurn} {s.Phase} " +
                   $"dice {string.Join(",", s.RemainingDice.OrderBy(d => d))} cube {s.DoublingCube} {s.CubeOwner} {s.CubeEnabled}";
        }

        [Test]
        public void SkippingEveryStep_AlsoReachesTheEnd()
        {
            foreach (Lesson lesson in Lessons.All)
            {
                var runner = new LessonRunner(lesson);
                foreach (LessonStep _ in lesson.Steps) runner.Continue();
                Assert.IsTrue(runner.IsFinished, lesson.Id);
            }
        }

        [Test]
        public void WrongMove_LeavesTheBoardAloneAndOffersHelp()
        {
            var runner = new LessonRunner(Find("moving"), 4);
            string before = Describe(runner.State);
            Move wrong = Legal(runner.State, 13, 9);

            Assert.IsFalse(runner.Play(Route(wrong)));
            Assert.AreEqual(before, Describe(runner.State));
            Assert.AreEqual(runner.Step.Nudge, runner.Feedback);
            Assert.IsFalse(runner.IsFeedbackPositive);
            Assert.IsFalse(runner.NeedsHelp);

            Assert.IsFalse(runner.Play(Route(wrong)));
            Assert.IsTrue(runner.NeedsHelp);

            Assert.IsTrue(runner.Play(runner.Solve()));
            Assert.IsTrue(runner.IsStepDone);
            Assert.IsTrue(runner.IsFeedbackPositive);
            Assert.IsFalse(runner.NeedsHelp);
        }

        [Test]
        public void Play_AcceptsTheMovesInAnyOrderAndOneByOne()
        {
            var runner = new LessonRunner(Find("hitting"), 1);
            Assert.IsTrue(runner.Play(Route(Legal(runner.State, 6, 4))));
            Assert.IsFalse(runner.IsStepDone);
            Assert.IsFalse(runner.Play(Route(Legal(runner.State, 24, 20))), "This isn't on the way to what was asked.");
            Assert.IsTrue(runner.Play(Route(Legal(runner.State, 8, 4))));
            Assert.IsTrue(runner.IsStepDone);
            Assert.AreEqual(1, runner.State.BlackBar);
        }

        [Test]
        public void Play_RefusesMovesThatAreNotLegal()
        {
            var runner = new LessonRunner(Find("moving"), 8);
            var invented = new Move(0, 9, 9, false, false, false);
            Assert.IsFalse(runner.Play(Route(invented)));
            Assert.AreEqual(2, runner.State.Points[0]);
        }

        [Test]
        public void Back_StartsTheStepOverFirst()
        {
            var runner = new LessonRunner(Find("hitting"), 1);
            string start = Describe(runner.State);
            runner.Play(Route(Legal(runner.State, 6, 4)));
            Assert.IsTrue(runner.CanRetry);

            runner.Back();
            Assert.AreEqual(1, runner.StepIndex);
            Assert.AreEqual(start, Describe(runner.State));
            Assert.IsFalse(runner.CanRetry);

            runner.Back();
            Assert.AreEqual(0, runner.StepIndex);
            Assert.IsFalse(runner.CanGoBack);
        }

        [Test]
        public void Praise_StaysWhenTheNextStepFollowsDirectly()
        {
            var runner = new LessonRunner(Find("moving"), 4);
            string praise = runner.Step.Praise;
            runner.Play(runner.Solve());
            Assert.IsTrue(runner.FlowsIntoNext);
            runner.Continue();
            Assert.AreEqual(praise, runner.Feedback);

            runner.Play(runner.Solve());
            runner.Continue();
            runner.EndTurn();
            Assert.IsFalse(runner.FlowsIntoNext);
            runner.Continue();
            Assert.IsNull(runner.Feedback);
        }

        [Test]
        public void RollingBeforeDoubling_IsRefused()
        {
            var runner = new LessonRunner(Find("cube"), 1);
            Assert.IsFalse(runner.Roll());
            Assert.AreEqual(runner.Step.Nudge, runner.Feedback);
            Assert.AreEqual(TurnPhase.WaitingForRoll, runner.State.Phase);
        }

        [Test]
        public void WrongAnswer_CanBeTriedAgain()
        {
            var runner = new LessonRunner(Find("cube"), 3);
            Assert.IsFalse(runner.Choose(1));
            Assert.AreEqual(TurnPhase.DoubleOffered, runner.State.Phase);
            Assert.IsTrue(runner.Choose(0));
            Assert.AreEqual(2, runner.State.DoublingCube);
            Assert.AreEqual(PlayerColor.White, runner.State.CubeOwner);
        }

        [Test]
        public void Runner_StartsOverWhenTheSavedStepIsGone()
        {
            Assert.AreEqual(0, new LessonRunner(Find("moving"), 99).StepIndex);
        }

        // ------------------------------------------------------------------
        // Explaining illegal moves
        // ------------------------------------------------------------------

        [Test]
        public void Explainer_NamesTheReason()
        {
            BoardState start = LessonRunner.StateAtStart(Find("blocking"), 1); // 5-3 from the starting position
            StringAssert.Contains("blocked", Why(start, 24, 19));
            StringAssert.Contains("backwards", Why(start, 6, 8));
            StringAssert.Contains("a 5 and a 3", Why(start, 13, 11));
            StringAssert.Contains("home", MoveExplainer.WhyNot(start, 24 - 6, Move.WhiteOff));

            BoardState onBar = LessonRunner.StateAtStart(Find("hitting"), 3);
            StringAssert.Contains("bar", Why(onBar, 13, 7));

            // 5-5 from the back would stop on a blocked point
            BackgammonRules.SetDice(start, 5, 5);
            StringAssert.Contains("5", Why(start, 13, 9));
            StringAssert.Contains("on the way", Why(start, 24, 14));
        }

        private static string Why(BoardState state, int from, int to) => MoveExplainer.WhyNot(state, 24 - from, 24 - to);

        // ------------------------------------------------------------------
        // Progress
        // ------------------------------------------------------------------

        [Test]
        public void Progress_SurvivesSaving()
        {
            var progress = new TutorialProgress(Lessons.All);
            Assert.IsFalse(progress.HasStarted);
            progress.Finish(Lessons.All[0]);
            progress.Reach(Lessons.All[1], 3);

            TutorialProgress loaded = TutorialProgress.FromText(progress.ToText(), Lessons.All);
            Assert.IsTrue(loaded.HasStarted);
            Assert.IsTrue(loaded.IsDone(Lessons.All[0]));
            Assert.AreEqual(0, loaded.StepOf(Lessons.All[0]));
            Assert.IsFalse(loaded.IsDone(Lessons.All[1]));
            Assert.AreEqual(3, loaded.StepOf(Lessons.All[1]));
            Assert.AreEqual(1, loaded.DoneCount);
        }

        [Test]
        public void Progress_KeepsALessonDoneWhileItIsReplayed()
        {
            var progress = new TutorialProgress(Lessons.All);
            progress.Finish(Lessons.All[0]);
            progress.Reach(Lessons.All[0], 2);
            Assert.IsTrue(progress.IsDone(Lessons.All[0]));
            Assert.AreEqual(2, progress.StepOf(Lessons.All[0]));
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("nonsense")]
        [TestCase("moving:x:1;:::;gone:1:4")]
        [TestCase("moving:0:-3")]
        [TestCase("moving:0:500")]
        public void Progress_IgnoresWhatItCannotRead(string text)
        {
            TutorialProgress progress = TutorialProgress.FromText(text, Lessons.All);
            Assert.AreEqual(0, progress.DoneCount);
            Assert.AreEqual(0, progress.StepOf(Lessons.All[0]));
        }

        [Test]
        public void Progress_SuggestsTheFirstLessonUntilItIsDone()
        {
            var progress = new TutorialProgress(Lessons.All);
            Assert.AreSame(Lessons.All[0], progress.NextAfter(null));
            progress.Reach(Lessons.All[0], 3);
            Assert.AreSame(Lessons.All[0], progress.NextAfter(null));
            progress.Finish(Lessons.All[0]);
            Assert.AreSame(Lessons.All[1], progress.NextAfter(null));
        }

        [Test]
        public void Progress_SuggestsLaterLessonsBeforeSkippedOnes()
        {
            var progress = new TutorialProgress(Lessons.All);
            progress.Finish(Lessons.All[1]);
            Assert.AreSame(Lessons.All[2], progress.NextAfter(Lessons.All[1]));
            for (int i = 2; i < Lessons.All.Count; i++) progress.Finish(Lessons.All[i]);
            Assert.AreSame(Lessons.All[0], progress.NextAfter(Lessons.All[Lessons.All.Count - 1]));
            progress.Finish(Lessons.All[0]);
            Assert.IsNull(progress.NextAfter(Lessons.All[0]));
            Assert.IsTrue(progress.IsAllDone);
        }
    }
}
