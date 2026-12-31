using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>Game review: the engine's verdict on the decisions of a finished game, shown on top of its replay.</summary>
    public partial class GameController
    {
        private const int MistakesShown = 3;

        // The last review is kept, so coming back to the same game doesn't mean waiting again.
        private GameReview _review;
        private GameRecord _reviewedRecord;
        private Coroutine _reviewCoroutine;

        /// <summary>What to say about the decision on screen.</summary>
        private string _reviewNotice;

        private GameReview ReadyReview => _session is ReplaySession replay && _reviewedRecord == replay.Record && _review != null && _review.IsDone
            ? _review
            : null;

        private void HandleReviewClicked()
        {
            if (!(_session is ReplaySession replay) || _reviewCoroutine != null) return;

            _audio.PlayUiClick();
            if (replay.IsPlaying) replay.TogglePlaying();
            if (ReadyReview != null)
            {
                ShowReviewSummary();
                return;
            }
            _reviewCoroutine = StartCoroutine(ReviewGame(replay));
            RefreshTurnState();
        }

        private void StopReviewing()
        {
            if (_reviewCoroutine != null) StopCoroutine(_reviewCoroutine);
            _reviewCoroutine = null;
            _reviewNotice = null;
        }

        private IEnumerator ReviewGame(ReplaySession replay)
        {
            _review = new GameReview(replay.Timeline, replay.Match, EngineHost.ForAdvice, ReviewedPlayers(replay));
            _reviewedRecord = replay.Record;
            do
            {
                _reviewNotice = $"Reviewing the game... {Mathf.FloorToInt(_review.Progress * 100f)}%";
                yield return null;
            }
            while (EngineHost.WorkForAFrame(_review.Step));

            _reviewCoroutine = null;
            _reviewNotice = null;
            if (replay.IsPlaying) replay.TogglePlaying();
            RefreshTurnState();
            ShowDecisionOnScreen();
            if (!_hud.IsAnyModalOpen()) ShowReviewSummary();
        }

        /// <summary>Only the person's own decisions, or both sides' when two people shared this device.</summary>
        private static List<PlayerColor> ReviewedPlayers(ReplaySession replay)
        {
            var players = new List<PlayerColor>();
            if (replay.NameOf(PlayerColor.White) == "You") players.Add(PlayerColor.White);
            if (replay.NameOf(PlayerColor.Black) == "You") players.Add(PlayerColor.Black);
            if (players.Count > 0) return players;
            return new List<PlayerColor> { PlayerColor.White, PlayerColor.Black };
        }

        private void ShowReviewSummary()
        {
            var rows = new List<ReviewRowModel>();
            // One thing to improve is enough for somebody's very first game.
            int mistakes = LocalGameStore.GameCount <= 1 ? 1 : MistakesShown;
            foreach (ReviewedDecision decision in _review.Costliest(mistakes)) rows.Add(DescribeRow(decision, VerdictName(decision.Verdict)));
            ReviewedDecision highlight = _review.Highlight();
            if (highlight != null) rows.Add(DescribeRow(highlight, "WELL PLAYED"));

            int fine = _review.Count(Verdict.Best) + _review.Count(Verdict.Fine);
            string summary = _review.Decisions.Count == 0
                ? "There were no real decisions in this game."
                : $"{fine} of {_review.Decisions.Count} decisions were good  ·  {Counted(_review.Count(Verdict.Mistake), "mistake")}, {Counted(_review.Count(Verdict.Blunder), "blunder")}";
            _hud.ShowReview(summary, rows);
        }

        private void HandleReviewRowClicked(int stop)
        {
            _audio.PlayUiClick();
            _hud.HideReview();
            if (!(_session is ReplaySession replay)) return;
            if (replay.Stop == stop) ShowDecisionOnScreen();
            else replay.JumpTo(stop);
        }

        /// <summary>Draws the reviewed decision that belongs to the position on screen, if there is one.</summary>
        private void ShowDecisionOnScreen()
        {
            if (_reviewCoroutine != null) return;
            _reviewNotice = null;
            if (ReadyReview == null) return;

            var replay = (ReplaySession)_session;
            if (replay.IsPlaying) return;
            ReviewedDecision shown = null;
            foreach (ReviewedDecision decision in _review.Decisions)
            {
                // Two decisions can share a position. The one that cost more is the one to talk about.
                if (decision.Stop == replay.Stop && (shown == null || decision.Loss > shown.Loss)) shown = decision;
            }
            if (shown == null) return;

            _reviewNotice = $"{VerdictName(shown.Verdict)}  ·  {DescribeDecision(shown)}";
            if (shown.Kind != DecisionKind.Play) return;
            _hintShown = true;
            _boardView.ShowComparison(shown.Best, shown.Verdict == Verdict.Best ? null : shown.Played, shown.Player);
        }

        private ReviewRowModel DescribeRow(ReviewedDecision decision, string label)
        {
            string when = decision.Kind == DecisionKind.Play ? $"Roll {decision.Board.Dice[0]}-{decision.Board.Dice[1]}" : "Doubling";
            return new ReviewRowModel
            {
                Title = $"{label}  ·  {when}",
                Details = DescribeDecision(decision),
                Verdict = decision.Verdict,
                Stop = decision.Stop
            };
        }

        private string DescribeDecision(ReviewedDecision decision)
        {
            string name = _session.NameOf(decision.Player);
            bool isRight = decision.Verdict == Verdict.Best;
            switch (decision.Kind)
            {
                case DecisionKind.Double:
                    string did = decision.SaidYes ? $"{name} doubled" : $"{name} didn't double";
                    return isRight ? $"{did}, rightly." : $"{did}. Better: {(decision.ShouldSayYes ? "double." : "wait.")}";

                case DecisionKind.Answer:
                    string answered = $"{name} {(decision.SaidYes ? "accepted" : "dropped")}";
                    return isRight ? $"{answered}, rightly." : $"{answered}. Better: {(decision.ShouldSayYes ? "accept." : "drop.")}";

                default:
                    string played = $"{name} played {PlayNotation.Describe(decision.Played, decision.Player)}";
                    return isRight ? $"{played}." : $"{played}. Best: {PlayNotation.Describe(decision.Best, decision.Player)}.";
            }
        }

        private static string VerdictName(Verdict verdict)
        {
            return verdict.ToString().ToUpperInvariant();
        }

        private static string Counted(int count, string thing)
        {
            return $"{count} {thing}{(count == 1 ? "" : "s")}";
        }
    }
}
