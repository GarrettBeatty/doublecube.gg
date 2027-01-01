using System;
using UnityEngine.InputSystem;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>The daily puzzle: opening it, answering it, and comparing the answer with the best play.</summary>
    public partial class GameController
    {
        private PuzzleProgress _puzzleProgress;

        // The day the title screen was last drawn for
        private int _puzzleShown;

        private PuzzleProgress PuzzleProgress => _puzzleProgress ?? (_puzzleProgress = PuzzleStore.Load());

        private static int PuzzleToday => DailyPuzzles.NumberOn(DateTime.Now);

        private void WirePuzzleEvents(bool subscribe)
        {
            if (_hud == null) return;
            if (subscribe)
            {
                _hud.OnPuzzleClicked += HandlePuzzleClicked;
                _hud.OnLessonPrimaryClicked += HandlePuzzlePrimary;
                _hud.OnLessonBackClicked += HandlePuzzleUndo;
                _hud.OnLessonSkipClicked += HandlePuzzleStartOver;
                _hud.OnLessonShowMeClicked += HandlePuzzleShare;
            }
            else
            {
                _hud.OnPuzzleClicked -= HandlePuzzleClicked;
                _hud.OnLessonPrimaryClicked -= HandlePuzzlePrimary;
                _hud.OnLessonBackClicked -= HandlePuzzleUndo;
                _hud.OnLessonSkipClicked -= HandlePuzzleStartOver;
                _hud.OnLessonShowMeClicked -= HandlePuzzleShare;
            }
        }

        private void ShowPuzzleEntry()
        {
            _puzzleShown = PuzzleToday;
            _hud.ShowPuzzleEntry(PuzzleProgress.StreakOn(_puzzleShown), isDone: PuzzleProgress.AnswerTo(_puzzleShown) != null);
        }

        /// <summary>Keeps the title screen right when it stays open past midnight.</summary>
        private void UpdatePuzzle()
        {
            if (_session == null && _puzzleShown != PuzzleToday) ShowPuzzleEntry();
        }

        private void HandlePuzzleClicked()
        {
            _audio.PlayUiClick();
            int number = PuzzleToday;
            var session = new PuzzleSession(PuzzleStore.Puzzles.Get(number), number, PuzzleProgress.AnswerTo(number));
            session.Answered += HandlePuzzleAnswered;
            OpenSession(session);
            session.Begin();
        }

        private void HandlePuzzlePrimary()
        {
            if (!(_session is PuzzleSession puzzle) || _hud.IsAnyModalOpen()) return;
            if (puzzle.Result != null)
            {
                HandleReturnToMenu();
                return;
            }
            if (!puzzle.CanCheck) return;
            _audio.PlayUiClick();
            puzzle.Check();
        }

        private void HandlePuzzleUndo()
        {
            if (!(_session is PuzzleSession puzzle) || !puzzle.CanUndo) return;
            _audio.PlayUiClick();
            puzzle.Undo();
        }

        private void HandlePuzzleStartOver()
        {
            (_session as PuzzleSession)?.StartOver();
        }

        private void HandlePuzzleAnswered(PuzzleAnswer answer)
        {
            PuzzleProgress.Add(answer);
            PuzzleStore.Save(PuzzleProgress);

            if (ReviewedDecision.VerdictOf(answer.Loss) == Verdict.Best)
            {
                _audio.PlayVictory();
                _celebration.Play();
            }
            else
            {
                _audio.PlayTurnChime();
            }
        }

        private void HandlePuzzleShare()
        {
            if (!(_session is PuzzleSession puzzle) || puzzle.Result == null) return;
            _audio.PlayUiClick();
            string text = PuzzleShare.Describe(puzzle.Number, puzzle.Result.Loss, PuzzleProgress.StreakOn(puzzle.Number));
            if (WebPage.CanShare)
            {
                WebPage.Share(text, DonationService.WebsiteUrl);
                return;
            }
            WebPage.Copy(text + DonationService.WebsiteUrl);
            _hud.ShowToast("Result copied. It doesn't give the answer away.", 3f);
        }

        private void HandlePuzzleKeys(Keyboard keyboard)
        {
            if (keyboard.spaceKey.wasPressedThisFrame || keyboard.enterKey.wasPressedThisFrame || keyboard.numpadEnterKey.wasPressedThisFrame) HandlePuzzlePrimary();
            else if (keyboard.zKey.wasPressedThisFrame) HandlePuzzleUndo();
        }

        /// <summary>What the instructions say during a puzzle, or null outside one.</summary>
        private LessonHudModel DescribePuzzle()
        {
            if (!(_session is PuzzleSession puzzle)) return null;

            var model = new LessonHudModel
            {
                Banner = $"DAILY PUZZLE #{puzzle.Number}",
                LeaveLabel = "LEAVE PUZZLE",
                Text = $"Find the best play for {State.Dice[0]}-{State.Dice[1]}.",
                Feedback = "Winning a gammon counts double. Your first answer is the one that counts.",
                IsFeedbackPositive = true,
                BackLabel = "UNDO",
                CanGoBack = puzzle.CanUndo,
                SkipLabel = "RESET",
                CanSkip = puzzle.CanUndo,
                ShowMeLabel = "SHARE",
                CanShowMe = puzzle.Result != null,
                PrimaryLabel = puzzle.IsChecking ? "CHECKING..." : puzzle.CanCheck ? "CHECK" : "YOUR MOVE",
                IsPrimaryReady = puzzle.CanCheck || puzzle.Result != null
            };
            if (puzzle.Result == null) return model;

            ReviewedDecision result = puzzle.Result;
            string best = PlayNotation.Describe(result.Best, result.Player);
            int streak = PuzzleProgress.StreakOn(puzzle.Number);
            string days = streak > 1 ? $"{streak} days in a row. " : "";
            model.PrimaryLabel = "DONE";
            model.IsFeedbackPositive = result.Verdict == Verdict.Best;
            if (result.Verdict == Verdict.Best)
            {
                model.Text = $"You found the best play: {best}";
                model.Feedback = $"{days}The next puzzle comes at midnight.";
                return model;
            }

            string verdict = result.Verdict == Verdict.Fine ? "Very close" : result.Verdict == Verdict.Mistake ? "Not quite" : "Not this time";
            string played = result.Played == null ? "" : $"You played {PlayNotation.Describe(result.Played, result.Player)}, ";
            model.Text = $"{verdict}. Best: {best}";
            model.Feedback = $"{played}{(played == "" ? "You scored" : "which scores")} {PuzzleShare.ScoreOf(result.Loss)} out of 100. {days}The next puzzle comes at midnight.";
            return model;
        }

        /// <summary>Draws the best play, and the player's own when it was another one.</summary>
        private void ShowPuzzleOnBoard()
        {
            ReviewedDecision result = (_session as PuzzleSession)?.Result;
            if (result == null) return;
            _hintShown = true;
            _boardView.ShowComparison(result.Best, result.Verdict == Verdict.Best ? null : result.Played, result.Player);
        }
    }
}
