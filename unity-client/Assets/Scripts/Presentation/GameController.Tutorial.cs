using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>The tutorial: offering it, choosing lessons, and showing the instructions that go with the board.</summary>
    public partial class GameController
    {
        private TutorialProgress _tutorialProgress;

        // The step whose answer the player asked to see, or -1
        private int _answerShownFor = -1;

        private TutorialProgress TutorialProgress => _tutorialProgress ?? (_tutorialProgress = TutorialStore.Load());

        private void WireTutorialEvents(bool subscribe)
        {
            if (_hud == null) return;
            if (subscribe)
            {
                _hud.OnLearnClicked += HandleLearnClicked;
                _hud.OnWelcomeAnswered += HandleWelcomeAnswered;
                _hud.OnLessonClicked += HandleLessonClicked;
                _hud.OnLessonPrimaryClicked += HandleLessonPrimary;
                _hud.OnLessonAnswerClicked += HandleLessonAnswer;
                _hud.OnLessonBackClicked += HandleLessonBack;
                _hud.OnLessonSkipClicked += HandleLessonSkip;
                _hud.OnLessonShowMeClicked += HandleLessonShowMe;
                _hud.OnNextLessonClicked += HandleNextLesson;
                _hud.OnLessonAgainClicked += HandleLessonAgain;
                _hud.OnAllLessonsClicked += HandleReturnToMenu;
            }
            else
            {
                _hud.OnLearnClicked -= HandleLearnClicked;
                _hud.OnWelcomeAnswered -= HandleWelcomeAnswered;
                _hud.OnLessonClicked -= HandleLessonClicked;
                _hud.OnLessonPrimaryClicked -= HandleLessonPrimary;
                _hud.OnLessonAnswerClicked -= HandleLessonAnswer;
                _hud.OnLessonBackClicked -= HandleLessonBack;
                _hud.OnLessonSkipClicked -= HandleLessonSkip;
                _hud.OnLessonShowMeClicked -= HandleLessonShowMe;
                _hud.OnNextLessonClicked -= HandleNextLesson;
                _hud.OnLessonAgainClicked -= HandleLessonAgain;
                _hud.OnAllLessonsClicked -= HandleReturnToMenu;
            }
        }

        // ------------------------------------------------------------------
        // Menus
        // ------------------------------------------------------------------

        /// <param name="hasSavedMatch">Somebody with a match to resume clearly isn't new.</param>
        private void ShowTutorialEntry(bool hasSavedMatch)
        {
            bool isNew = !WebPage.HasHomePage && !TutorialStore.WasWelcomed && !TutorialProgress.HasStarted && !hasSavedMatch && LocalGameStore.GameCount == 0;
            _hud.ShowTutorialEntry(TutorialProgress.DoneCount, Lessons.All.Count, askIfNew: isNew);
        }

        private void HandleWelcomeAnswered(WelcomeAnswer answer)
        {
            _audio.PlayUiClick();
            TutorialStore.WasWelcomed = true;
            _hud.HideWelcome();
            if (answer == WelcomeAnswer.TeachMe) StartLesson(Lessons.All[0]);
            else if (answer == WelcomeAnswer.KnowsRules) StartFirstGame();
        }

        /// <summary>A single game against the easiest opponent.</summary>
        private void StartFirstGame()
        {
            ConfirmReplacingSavedMatch(() => StartLocalSession(new ComputerSession(this, new MatchState(1), 0)));
        }

        private void HandleLearnClicked()
        {
            _audio.PlayUiClick();
            ShowLessonList();
        }

        private void ShowLessonList()
        {
            var rows = new List<LessonRowModel>();
            Lesson suggested = TutorialProgress.NextAfter(null);
            foreach (Lesson lesson in Lessons.All)
            {
                int step = TutorialProgress.StepOf(lesson);
                bool isDone = TutorialProgress.IsDone(lesson);
                rows.Add(new LessonRowModel
                {
                    Title = $"{rows.Count + 1}.  {lesson.Title}",
                    Details = lesson.Summary,
                    Status = step > 0 ? $"STEP {step + 1} OF {lesson.Steps.Count}" : isDone ? "DONE" : lesson == suggested ? "START HERE" : "",
                    IsDone = isDone,
                    IsSuggested = lesson == suggested
                });
            }
            _hud.ShowLessonList(rows);
        }

        private void HandleLessonClicked(int index)
        {
            _audio.PlayUiClick();
            StartLesson(Lessons.All[index]);
        }

        private void StartLesson(Lesson lesson)
        {
            var session = new TutorialSession(lesson, TutorialProgress.StepOf(lesson));
            session.Won += HandleLessonGameWon;
            session.Finished += HandleLessonFinished;
            _answerShownFor = -1;
            OpenSession(session);
            session.Begin();
        }

        // ------------------------------------------------------------------
        // In a lesson
        // ------------------------------------------------------------------

        private void HandleLessonPrimary()
        {
            if (!(_session is TutorialSession lesson) || _hud.IsAnyModalOpen() || lesson.IsWatching) return;

            if (!lesson.Runner.IsStepDone)
            {
                switch (lesson.Runner.Step.Kind)
                {
                    case LessonStepKind.Roll: HandleRollClicked(); return;
                    case LessonStepKind.EndTurn: HandleEndTurnClicked(); return;
                    case LessonStepKind.Double: HandleDoubleClicked(); return;
                    case LessonStepKind.Read: break;
                    default: return;
                }
            }
            _audio.PlayUiClick();
            lesson.GoOn();
        }

        private void HandleLessonAnswer(int answer)
        {
            _audio.PlayUiClick();
            (_session as TutorialSession)?.Choose(answer);
        }

        private void HandleLessonBack()
        {
            if (!(_session is TutorialSession lesson) || !lesson.Runner.CanGoBack) return;
            _audio.PlayUiClick();
            _answerShownFor = -1;
            lesson.Back();
        }

        private void HandleLessonSkip()
        {
            if (!(_session is TutorialSession lesson)) return;
            _audio.PlayUiClick();
            lesson.GoOn();
        }

        private void HandleLessonShowMe()
        {
            if (!(_session is TutorialSession lesson)) return;
            _audio.PlayUiClick();
            _answerShownFor = lesson.Runner.StepIndex;
            _selectedFrom = null;
            RefreshTurnState();
        }

        /// <summary>In a lesson, says why the player's checker can't go there. Otherwise does nothing.</summary>
        /// <param name="from">The checker being moved, or null when the player only tapped one that can't move.</param>
        private void ExplainIllegalMove(int? from, int to)
        {
            if (!(_session is TutorialSession lesson) || !CanMoveCheckers()) return;
            if (!from.HasValue && State.CountAt(to, PlayerColor.White) == 0) return;
            lesson.ExplainIllegalMove(from ?? to, to);
        }

        private void HandleLessonGameWon()
        {
            _audio.PlayVictory();
            _celebration.Play();
        }

        private void HandleLessonFinished()
        {
            Lesson lesson = ((TutorialSession)_session).Runner.Lesson;
            TutorialProgress.Finish(lesson);
            TutorialStore.Save(TutorialProgress);

            _audio.PlayVictory();
            Lesson next = TutorialProgress.NextAfter(lesson);
            _hud.ShowLessonDone(lesson.Title, TutorialProgress.DoneCount, Lessons.All.Count, next?.Title);
        }

        private void HandleNextLesson()
        {
            if (!(_session is TutorialSession current)) return;
            _audio.PlayUiClick();
            Lesson next = TutorialProgress.NextAfter(current.Runner.Lesson);
            if (next != null) StartLesson(next);
            else StartFirstGame();
        }

        private void HandleLessonAgain()
        {
            if (!(_session is TutorialSession current)) return;
            _audio.PlayUiClick();
            StartLesson(current.Runner.Lesson);
        }

        /// <summary>What the HUD should say about the current step, or null outside the tutorial.</summary>
        private LessonHudModel DescribeLesson()
        {
            if (!(_session is TutorialSession lesson)) return null;

            LessonRunner runner = lesson.Runner;
            LessonStep step = runner.Step;
            bool isLast = runner.StepIndex == runner.Lesson.Steps.Count - 1;
            var model = new LessonHudModel
            {
                Title = runner.Lesson.Title,
                Step = runner.StepIndex + 1,
                StepCount = runner.Lesson.Steps.Count,
                Text = step.Text,
                Feedback = runner.Feedback,
                IsFeedbackPositive = runner.IsFeedbackPositive,
                CanGoBack = runner.CanGoBack,
                BackMeansRetry = runner.CanRetry,
                CanSkip = !runner.IsStepDone && step.Kind != LessonStepKind.Read,
                CanShowMe = runner.Step.Kind == LessonStepKind.Move && !runner.IsStepDone,
                PrimaryLabel = isLast ? "FINISH" : "CONTINUE",
                IsPrimaryReady = true
            };
            if (runner.IsStepDone) return model;

            switch (step.Kind)
            {
                case LessonStepKind.Roll: model.PrimaryLabel = "ROLL DICE"; break;
                case LessonStepKind.EndTurn: model.PrimaryLabel = "END TURN"; break;
                case LessonStepKind.Double: model.PrimaryLabel = "DOUBLE"; break;
                case LessonStepKind.Choice: model.Answers = step.Answers; break;
                case LessonStepKind.Move:
                    model.PrimaryLabel = "YOUR MOVE";
                    model.IsPrimaryReady = false;
                    break;
                case LessonStepKind.Watch:
                    model.PrimaryLabel = "WATCH...";
                    model.IsPrimaryReady = false;
                    break;
            }
            return model;
        }

        /// <summary>Remembers where the player is, and draws what the step wants to point out.</summary>
        private void ShowLessonOnBoard()
        {
            if (!(_session is TutorialSession lesson)) return;

            LessonRunner runner = lesson.Runner;
            if (!runner.IsFinished && TutorialProgress.StepOf(runner.Lesson) != runner.StepIndex || !TutorialProgress.HasStarted)
            {
                TutorialProgress.Reach(runner.Lesson, runner.StepIndex);
                TutorialStore.Save(TutorialProgress);
            }

            LessonStep step = runner.Step;
            if (step.Marks != null) _boardView.ShowMarks(System.Array.ConvertAll(step.Marks, LessonNotation.Printed));

            List<Move> path = null;
            if (step.Arrow != null) path = Route(step.Arrow);
            else if (runner.NeedsHelp || _answerShownFor == runner.StepIndex) path = runner.Solve();
            if (path == null) return;
            _hintShown = true;
            _boardView.ShowHint(path, PlayerColor.White);
        }

        /// <summary>Not real moves, only a line to draw.</summary>
        private static List<Move> Route(int[] printedPoints)
        {
            var moves = new List<Move>();
            for (int i = 1; i < printedPoints.Length; i++)
            {
                moves.Add(new Move(LessonNotation.Printed(printedPoints[i - 1]), LessonNotation.Printed(printedPoints[i]), 0, false, false, false));
            }
            return moves;
        }
    }
}
